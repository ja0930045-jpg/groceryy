import os
import re
import secrets
import json
import sys
from pathlib import Path
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from functools import wraps

import mysql.connector
from flask import (
    Flask,
    abort,
    flash,
    g,
    jsonify,
    redirect,
    render_template,
    request,
    session,
    send_from_directory,
    url_for,
)
from mysql.connector import IntegrityError, Error as MySQLError
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.utils import secure_filename


SECRET_KEY_MIN_LENGTH = 32
DEV_SECRET_KEY_FILE = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), ".secret_key"
)


def resolve_secret_key():
    configured = os.getenv("SECRET_KEY", "").strip()
    if configured:
        if len(configured) < SECRET_KEY_MIN_LENGTH:
            raise RuntimeError(
                "SECRET_KEY must be a randomly generated value of at least "
                f"{SECRET_KEY_MIN_LENGTH} characters. Generate one with: "
                'python -c "import secrets; print(secrets.token_urlsafe(48))"'
            )
        return configured

    try:
        with open(DEV_SECRET_KEY_FILE, "r", encoding="utf-8") as key_file:
            stored = key_file.read().strip()
    except FileNotFoundError:
        stored = ""
    if len(stored) < SECRET_KEY_MIN_LENGTH:
        stored = secrets.token_urlsafe(48)
        with open(DEV_SECRET_KEY_FILE, "w", encoding="utf-8") as key_file:
            key_file.write(stored)
    print(
        "SECRET_KEY is not set. Using the generated development key in "
        f"{DEV_SECRET_KEY_FILE}. Set SECRET_KEY to your own value before "
        "deploying or sharing this app.",
        file=sys.stderr,
    )
    return stored


secret_key = resolve_secret_key()

app = Flask(__name__)
app.config.update(
    SECRET_KEY=secret_key,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.getenv("SESSION_COOKIE_SECURE", "0") == "1",
)

UPLOAD_ROOT = Path(os.getenv("SHELFWISE_UPLOAD_ROOT", os.path.join(os.path.dirname(os.path.abspath(__file__)), "uploads")))
MAX_IMAGE_BYTES = 4 * 1024 * 1024
IMAGE_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}
IMAGE_SIGNATURES = {
    ".png": b"\x89PNG\r\n\x1a\n",
    ".jpg": b"\xff\xd8\xff",
    ".jpeg": b"\xff\xd8\xff",
}

DB_CONFIG = {
    "host": os.getenv("DB_HOST", "127.0.0.1"),
    "port": int(os.getenv("DB_PORT", "3306")),
    "user": os.getenv("DB_USER", "root"),
    "password": os.getenv("DB_PASSWORD", ""),
    "database": os.getenv("DB_NAME", "grocery_inventory"),
}
PRODUCT_UNITS = (
    "Pieces",
    "Packs",
    "Boxes",
    "Bottles",
    "Cans",
    "Kilograms (kg)",
    "Grams (g)",
    "Liters (L)",
    "Milliliters (mL)",
)
CATEGORY_NEW_VALUE = "__create_new_category__"
DEFAULT_CATEGORIES = (
    ("Food & Snacks", "🍪"),
    ("Beverages", "🥤"),
    ("Fruits & Vegetables", "🥕"),
    ("Meat & Seafood", "🍗"),
    ("Dairy & Eggs", "🥛"),
    ("Pantry & Staples", "🥫"),
    ("Personal Care", "🧴"),
    ("Household", "🧹"),
    ("Frozen Foods", "❄️"),
    ("Others", "📦"),
    ("Uncategorized", "🏷️"),
)
CATEGORY_ICONS = (
    ("📦", "Box"),
    ("🍪", "Food"),
    ("🥤", "Beverage"),
    ("🥕", "Produce"),
    ("🍗", "Meat"),
    ("🥛", "Dairy"),
    ("🥫", "Pantry"),
    ("🧴", "Personal care"),
    ("🧹", "Household"),
    ("❄️", "Frozen"),
    ("🏷️", "Tag"),
)


def get_db():
    if "db" not in g:
        g.db = mysql.connector.connect(**DB_CONFIG)
    return g.db


@app.teardown_appcontext
def close_db(_error=None):
    db = g.pop("db", None)
    if db is not None and db.is_connected():
        db.close()


def login_required(view):
    @wraps(view)
    def wrapped_view(**kwargs):
        user = load_current_user()
        if not user:
            if request.is_json or request.path.startswith("/api/"):
                return jsonify({"error": "Please sign in again."}), 401
            return redirect(url_for("login", next=request.path))
        return view(**kwargs)

    return wrapped_view


def load_current_user():
    user_id = session.get("user_id")
    if not user_id:
        return None
    cursor = get_db().cursor(dictionary=True)
    cursor.execute(
        """
        SELECT u.id, u.username, u.email, u.full_name, u.profile_image_path,
               u.role, u.is_active, u.store_id,
               s.owner_user_id, owner.role AS owner_role, owner.is_active AS owner_is_active
        FROM users u
        JOIN stores s ON s.id = u.store_id
        JOIN users owner ON owner.id = s.owner_user_id AND owner.store_id = s.id
        WHERE u.id = %s
        """,
        (user_id,),
    )
    user = cursor.fetchone()
    cursor.close()
    get_db().commit()
    if (
        not user
        or not user["is_active"]
        or not user["store_id"]
        or user["owner_role"] != "Owner"
        or not user["owner_is_active"]
        or (user["role"] == "Owner" and user["owner_user_id"] != user["id"])
        or user["role"] not in ("Owner", "Staff", "Cashier")
    ):
        session.clear()
        return None
    g.current_user = user
    session["username"] = user["username"]
    session["role"] = user["role"]
    return user


def current_store_id():
    return g.current_user["store_id"]


def save_uploaded_image(upload, kind, owner_id):
    """Validate and save an image inside an owner-specific directory."""
    if not upload or not upload.filename:
        return None
    original_name = secure_filename(upload.filename)
    extension = Path(original_name).suffix.lower()
    if extension not in IMAGE_TYPES or upload.mimetype not in IMAGE_TYPES.values():
        raise ValueError("Upload a PNG, JPG, or JPEG image.")
    upload.stream.seek(0, os.SEEK_END)
    size = upload.stream.tell()
    upload.stream.seek(0)
    signature = upload.stream.read(16)
    upload.stream.seek(0)
    if not signature.startswith(IMAGE_SIGNATURES[extension]):
        raise ValueError("The image file content does not match its file type.")
    if size > MAX_IMAGE_BYTES:
        raise ValueError("Images must be 4 MB or smaller.")
    if size == 0:
        raise ValueError("The uploaded image is empty.")
    directory = UPLOAD_ROOT / kind / str(owner_id)
    directory.mkdir(parents=True, exist_ok=True)
    filename = f"{secrets.token_urlsafe(18)}{extension}"
    destination = directory / filename
    upload.save(destination)
    return f"{kind}/{owner_id}/{filename}"


def remove_uploaded_image(relative_path):
    if not relative_path:
        return
    candidate = (UPLOAD_ROOT / relative_path).resolve()
    if UPLOAD_ROOT.resolve() not in candidate.parents:
        return
    try:
        candidate.unlink()
    except (FileNotFoundError, PermissionError):
        # The database reference is still removed even if a browser is briefly
        # holding the old image open on Windows.
        pass


@app.route("/media/<kind>/<int:owner_id>/<filename>")
@login_required
def user_media(kind, owner_id, filename):
    if kind == "shop":
        cursor = get_db().cursor()
        cursor.execute("SELECT owner_user_id FROM stores WHERE id = %s", (current_store_id(),))
        owner = cursor.fetchone()
        cursor.close()
        allowed = owner and owner[0] == owner_id
    elif kind == "profile":
        allowed = owner_id == g.current_user["id"]
    else:
        allowed = False
    if not allowed or Path(filename).name != filename:
        abort(404)
    return send_from_directory(str(UPLOAD_ROOT / kind / str(owner_id)), filename)


def roles_required(*roles):
    def decorate(view):
        @wraps(view)
        def wrapped_view(**kwargs):
            user = getattr(g, "current_user", None) or load_current_user()
            if not user:
                if request.is_json:
                    return jsonify({"error": "Please sign in again."}), 401
                return redirect(url_for("login", next=request.path))
            if user["role"] not in roles:
                if request.is_json:
                    return jsonify({"error": "Your account is not permitted to do that."}), 403
                flash("Your account is not permitted to do that.", "error")
                return redirect(url_for("dashboard"))
            return view(**kwargs)

        return wrapped_view
    return decorate


@app.before_request
def protect_post_requests():
    if request.method == "POST":
        supplied = request.headers.get("X-CSRFToken") or request.form.get("csrf_token", "")
        expected = session.get("csrf_token", "")
        if not expected or not secrets.compare_digest(supplied, expected):
            if request.is_json:
                return jsonify({"error": "Your session expired. Refresh the page and try again."}), 400
            flash("Your session expired. Please try again.", "error")
            return redirect(url_for("login"))


@app.context_processor
def inject_template_values():
    if "csrf_token" not in session:
        session["csrf_token"] = secrets.token_urlsafe(32)
    branding = None
    profile = getattr(g, "current_user", None)
    if profile and profile.get("store_id"):
        cursor = get_db().cursor(dictionary=True)
        cursor.execute("SELECT d.*, s.owner_user_id FROM store_settings d JOIN stores s ON s.id = d.store_id WHERE d.store_id = %s", (profile["store_id"],))
        branding = cursor.fetchone()
        cursor.close()
    return {
        "csrf_token": session["csrf_token"],
        "current_role": getattr(g, "current_user", {}).get("role", session.get("role", "Owner")),
        "shop_branding": branding,
        "profile_user": profile,
    }


def decimal_value(value, label, minimum=Decimal("0"), scale=None):
    try:
        parsed = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        raise ValueError(f"{label} must be a valid number greater than or equal to {minimum}.")
    if not parsed.is_finite() or parsed < minimum:
        raise ValueError(f"{label} must be a valid number greater than or equal to {minimum}.")
    if scale is not None:
        try:
            rounded = parsed.quantize(Decimal(1).scaleb(-scale))
        except InvalidOperation:
            raise ValueError(f"{label} is outside the supported range.")
        if parsed != rounded:
            raise ValueError(f"{label} can have at most {scale} decimal places.")
    return parsed


def product_form_values(form):
    name = form.get("name", "").strip()
    barcode = form.get("barcode", "").strip()
    unit = form.get("unit", "Pieces").strip()
    if not name:
        raise ValueError("Product name is required.")
    if len(name) > 160 or len(barcode) > 64:
        raise ValueError("One or more product fields are too long.")
    if unit not in PRODUCT_UNITS:
        raise ValueError("Choose a valid product unit.")

    return {
        "name": name,
        "barcode": barcode or None,
        "price": decimal_value(form.get("price", ""), "Selling price", scale=2),
        "cost": decimal_value(form.get("cost", "0"), "Unit cost", scale=2),
        "stock": decimal_value(form.get("stock", "0"), "Stock", scale=3),
        "reorder_level": decimal_value(form.get("reorder_level", "0"), "Reorder level", scale=3),
        "unit": unit,
    }


def ensure_default_categories(cursor, store_id):
    cursor.executemany(
        "INSERT IGNORE INTO product_categories (store_id, name, icon) VALUES (%s, %s, %s)",
        [(store_id, name, icon) for name, icon in DEFAULT_CATEGORIES],
    )


def product_categories():
    cursor = get_db().cursor(dictionary=True)
    cursor.execute(
        """
        SELECT c.id, c.name, c.icon, COUNT(p.id) AS product_count,
               COALESCE(SUM(p.is_active = 1), 0) AS active_product_count
        FROM product_categories AS c
        LEFT JOIN products AS p
            ON p.category_id = c.id AND p.store_id = c.store_id
        WHERE c.store_id = %s
        GROUP BY c.id, c.name, c.icon
        ORDER BY
            CASE c.name
                WHEN 'Food & Snacks' THEN 1
                WHEN 'Beverages' THEN 2
                WHEN 'Fruits & Vegetables' THEN 3
                WHEN 'Meat & Seafood' THEN 4
                WHEN 'Dairy & Eggs' THEN 5
                WHEN 'Pantry & Staples' THEN 6
                WHEN 'Personal Care' THEN 7
                WHEN 'Household' THEN 8
                WHEN 'Frozen Foods' THEN 9
                WHEN 'Others' THEN 10
                WHEN 'Uncategorized' THEN 12
                ELSE 11
            END,
            c.name
        """,
        (current_store_id(),),
    )
    categories = cursor.fetchall()
    cursor.close()
    return categories


def resolve_product_category(cursor, value, new_name="", new_icon="📦"):
    store_id = current_store_id()
    value = str(value or "").strip()
    if value == CATEGORY_NEW_VALUE:
        if g.current_user["role"] != "Owner":
            raise ValueError("Only the store owner can create categories.")
        name = str(new_name or "").strip()
        if not name or len(name) > 100:
            raise ValueError("Enter a category name between 1 and 100 characters.")
        if name.casefold() == "all products":
            raise ValueError("All Products is reserved for the complete catalog.")
        if new_icon not in {icon for icon, _label in CATEGORY_ICONS}:
            raise ValueError("Choose a valid category icon.")
        cursor.execute(
            "SELECT id FROM product_categories WHERE store_id = %s AND name = %s",
            (store_id, name),
        )
        if cursor.fetchone():
            raise ValueError("That category already exists. Choose it from the category list.")
        cursor.execute(
            "INSERT INTO product_categories (store_id, name, icon) VALUES (%s, %s, %s)",
            (store_id, name, new_icon),
        )
        return cursor.lastrowid, name

    if not value:
        cursor.execute(
            "SELECT id, name FROM product_categories "
            "WHERE store_id = %s AND name = 'Uncategorized'",
            (store_id,),
        )
    else:
        try:
            category_id = int(value)
        except ValueError:
            raise ValueError("Choose a valid category.")
        if category_id < 1 or category_id > 18446744073709551615:
            raise ValueError("Choose a valid category.")
        cursor.execute(
            "SELECT id, name FROM product_categories WHERE id = %s AND store_id = %s",
            (category_id, store_id),
        )
    category = cursor.fetchone()
    if not category:
        raise ValueError("Choose a category belonging to your store.")
    return category[0], category[1]


@app.route("/")
def home():
    if "user_id" in session:
        return redirect(url_for("dashboard"))
    return redirect(url_for("login"))


@app.route("/register", methods=["GET", "POST"])
def register():
    if "user_id" in session:
        return redirect(url_for("dashboard"))

    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "")
        if not re.fullmatch(r"[A-Za-z0-9_.-]{3,32}", username):
            flash("Username must be 3–32 characters: letters, numbers, dots, dashes, or underscores.", "error")
        elif len(password) < 8:
            flash("Password must be at least 8 characters.", "error")
        else:
            cursor = None
            try:
                db = get_db()
                cursor = db.cursor()
                db.start_transaction()
                cursor.execute(
                    "INSERT INTO stores (owner_user_id) VALUES (NULL)",
                )
                store_id = cursor.lastrowid
                cursor.execute(
                    """
                    INSERT INTO users (store_id, username, password_hash, role)
                    VALUES (%s, %s, %s, 'Owner')
                    """,
                    (store_id, username, generate_password_hash(password)),
                )
                user_id = cursor.lastrowid
                cursor.execute(
                    "UPDATE stores SET owner_user_id = %s WHERE id = %s AND owner_user_id IS NULL",
                    (user_id, store_id),
                )
                if cursor.rowcount != 1:
                    raise MySQLError("Could not assign the store owner.")
                cursor.execute(
                    "INSERT INTO store_settings (store_id) VALUES (%s)",
                    (store_id,),
                )
                ensure_default_categories(cursor, store_id)
                db.commit()
                cursor.close()
                session.clear()
                session["user_id"] = user_id
                session["username"] = username
                session["role"] = "Owner"
                session["csrf_token"] = secrets.token_urlsafe(32)
                flash("Your private store is ready. Add your first products to get started.", "success")
                return redirect(url_for("dashboard"))
            except IntegrityError:
                get_db().rollback()
                if cursor:
                    cursor.close()
                flash("That username is already registered.", "error")
            except MySQLError:
                get_db().rollback()
                if cursor:
                    cursor.close()
                app.logger.exception("Database error during registration")
                flash("Could not create your account. Check that the database is set up and running.", "error")

    return render_template("register.html")


@app.route("/login", methods=["GET", "POST"])
def login():
    if "user_id" in session:
        return redirect(url_for("dashboard"))

    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "")
        cursor = None
        database_error = False
        try:
            cursor = get_db().cursor(dictionary=True)
            cursor.execute(
                """
                SELECT u.id, u.username, u.password_hash, u.role, u.is_active,
                       u.store_id, s.owner_user_id, owner.role AS owner_role,
                       owner.is_active AS owner_is_active
                FROM users u
                JOIN stores s ON s.id = u.store_id
                JOIN users owner ON owner.id = s.owner_user_id AND owner.store_id = s.id
                WHERE u.username = %s
                """,
                (username,),
            )
            user = cursor.fetchone()
        except MySQLError:
            app.logger.exception("Database error during login")
            flash("Could not connect to the database. Check your XAMPP and database settings.", "error")
            user = None
            database_error = True
        finally:
            if cursor:
                cursor.close()

        valid_store = (
            user
            and user["store_id"]
            and user["owner_role"] == "Owner"
            and user["owner_is_active"]
            and user["role"] in ("Owner", "Staff", "Cashier")
        )
        if valid_store and user["role"] == "Owner":
            valid_store = user["owner_user_id"] == user["id"]
        if (
            user and user["is_active"] and valid_store
            and check_password_hash(user["password_hash"], password)
        ):
            session.clear()
            session["user_id"] = user["id"]
            session["username"] = user["username"]
            session["role"] = user["role"]
            session["csrf_token"] = secrets.token_urlsafe(32)
            return redirect(url_for("dashboard"))
        if not database_error:
            flash("Username or password is incorrect.", "error")

    return render_template("login.html")


@app.route("/logout", methods=["POST"])
@login_required
def logout():
    session.clear()
    return redirect(url_for("login"))


@app.route("/dashboard")
@login_required
def dashboard():
    db = get_db()
    cursor = db.cursor(dictionary=True)
    cursor.execute(
        """
        SELECT COUNT(*) AS product_count,
               COALESCE(SUM(stock * cost), 0) AS stock_value,
               SUM(CASE WHEN stock <= reorder_level THEN 1 ELSE 0 END) AS low_stock_count
        FROM products WHERE store_id = %s AND is_active = 1
        """,
        (current_store_id(),),
    )
    inventory = cursor.fetchone()
    cursor.execute(
        "SELECT COALESCE(SUM(total), 0) AS today_sales, COUNT(*) AS transaction_count "
        "FROM sales WHERE store_id = %s AND DATE(created_at) = %s",
        (current_store_id(), date.today()),
    )
    today = cursor.fetchone()
    cursor.execute(
        """
        SELECT product_name, unit, SUM(quantity) AS units_sold, SUM(quantity * unit_price) AS revenue
        FROM sale_items si JOIN sales s ON s.id = si.sale_id
        WHERE s.store_id = %s AND si.store_id = s.store_id AND s.created_at >= %s
        GROUP BY product_name, unit ORDER BY units_sold DESC LIMIT 5
        """,
        (current_store_id(), datetime.now() - timedelta(days=30)),
    )
    best_sellers = cursor.fetchall()
    cursor.execute(
        """
        SELECT p.id, p.name, p.barcode, p.stock, p.unit,
               COALESCE(SUM(CASE WHEN s.created_at >= %s THEN si.quantity ELSE 0 END), 0) AS units_sold
        FROM products p
        LEFT JOIN sale_items si ON si.product_id = p.id AND si.store_id = p.store_id
        LEFT JOIN sales s ON s.id = si.sale_id AND s.store_id = %s
        WHERE p.store_id = %s AND p.is_active = 1
        GROUP BY p.id, p.name, p.barcode, p.stock, p.unit
        ORDER BY units_sold ASC, p.name ASC LIMIT 5
        """,
        (datetime.now() - timedelta(days=30), current_store_id(), current_store_id()),
    )
    slow_movers = cursor.fetchall()
    cursor.execute(
        "SELECT id, name, barcode, stock, reorder_level, unit FROM products "
        "WHERE store_id = %s AND is_active = 1 AND stock <= reorder_level "
        "ORDER BY stock ASC LIMIT 6",
        (current_store_id(),),
    )
    low_stock = cursor.fetchall()
    cursor.close()
    return render_template(
        "dashboard.html",
        inventory=inventory,
        today=today,
        best_sellers=best_sellers,
        slow_movers=slow_movers,
        low_stock=low_stock,
    )


@app.route("/products")
@login_required
def products():
    search = request.args.get("q", "").strip()[:200]
    low_stock_only = request.args.get("low_stock") == "1"
    sort_options = {
        "name_asc": "p.name ASC",
        "name_desc": "p.name DESC",
        "price_asc": "p.price ASC, p.name ASC",
        "price_desc": "p.price DESC, p.name ASC",
        "stock_asc": "p.stock ASC, p.name ASC",
        "stock_desc": "p.stock DESC, p.name ASC",
        "recent": "p.created_at DESC, p.id DESC",
    }
    sort = request.args.get("sort", "name_asc")
    if sort not in sort_options:
        sort = "name_asc"
    try:
        per_page = int(request.args.get("per_page", "20"))
    except ValueError:
        per_page = 20
    if per_page not in (10, 20, 50, 100):
        per_page = 20
    raw_category_id = request.args.get("category_id", "").strip()
    category_id = None
    if raw_category_id:
        try:
            category_id = int(raw_category_id)
        except ValueError:
            abort(404)
        if category_id < 1 or category_id > 18446744073709551615:
            abort(404)
        category_cursor = get_db().cursor()
        category_cursor.execute(
            "SELECT id FROM product_categories WHERE id = %s AND store_id = %s",
            (category_id, current_store_id()),
        )
        if not category_cursor.fetchone():
            category_cursor.close()
            abort(404)
        category_cursor.close()
    try:
        page = max(1, int(request.args.get("page", "1")))
    except ValueError:
        page = 1
    cursor = get_db().cursor(dictionary=True)
    where = "WHERE p.store_id = %s AND p.is_active = 1"
    params = [current_store_id()]
    if low_stock_only:
        where += " AND p.stock <= p.reorder_level"
    if category_id is not None:
        where += " AND p.category_id = %s"
        params.append(category_id)
    if search:
        where += " AND (p.name LIKE %s OR p.barcode LIKE %s OR c.name LIKE %s)"
        term = f"%{search}%"
        params.extend([term, term, term])
    from_clause = (
        "FROM products AS p "
        "JOIN product_categories AS c ON c.id = p.category_id AND c.store_id = p.store_id"
    )
    cursor.execute(
        f"SELECT COUNT(*) AS total {from_clause} {where}",
        tuple(params),
    )
    total = cursor.fetchone()["total"]
    pages = max(1, (total + per_page - 1) // per_page)
    page = min(page, pages)
    offset = (page - 1) * per_page
    cursor.execute(
        f"SELECT p.id, p.name, p.barcode, c.name AS category, p.price, p.cost, "
        f"p.stock, p.reorder_level, p.unit {from_clause} {where} "
        f"ORDER BY {sort_options[sort]} LIMIT %s OFFSET %s",
        tuple(params + [per_page, offset]),
    )
    items = cursor.fetchall()
    cursor.close()
    categories = product_categories()
    selected_category = next(
        (category for category in categories if category["id"] == category_id),
        None,
    )
    catalog_context = {
        "products": items,
        "search": search,
        "page": page,
        "pages": pages,
        "total": total,
        "low_stock_only": low_stock_only,
        "categories": categories,
        "selected_category": selected_category,
        "category_id": category_id,
        "all_products_count": sum(category["active_product_count"] for category in categories),
        "sort": sort,
        "per_page": per_page,
        "per_page_options": (10, 20, 50, 100),
        "page_numbers": list(range(max(1, page - 2), min(pages, page + 2) + 1)),
    }
    if request.headers.get("X-Requested-With") == "XMLHttpRequest":
        return render_template("product_catalog.html", **catalog_context)
    return render_template("products.html", **catalog_context)


@app.route("/products/new", methods=["GET", "POST"])
@login_required
@roles_required("Owner", "Staff")
def product_new():
    if request.method == "POST":
        db = get_db()
        cursor = None
        try:
            item = product_form_values(request.form)
            db.start_transaction()
            cursor = db.cursor()
            category_id, category_name = resolve_product_category(
                cursor,
                request.form.get("category_id"),
                request.form.get("new_category", ""),
                request.form.get("new_category_icon", "📦"),
            )
            cursor.execute(
                """
                INSERT INTO products
                    (store_id, category_id, name, barcode, category, price, cost, stock, reorder_level, unit)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    current_store_id(),
                    category_id,
                    item["name"],
                    item["barcode"],
                    category_name,
                    item["price"],
                    item["cost"],
                    item["stock"],
                    item["reorder_level"],
                    item["unit"],
                ),
            )
            db.commit()
            flash("Product added.", "success")
            return redirect(url_for("products"))
        except ValueError as error:
            db.rollback()
            flash(str(error), "error")
        except IntegrityError:
            db.rollback()
            flash("That barcode is already assigned to another product. Use a different barcode or leave it blank.", "error")
        except MySQLError:
            db.rollback()
            app.logger.exception("Database error creating product")
            flash("Could not save the product.", "error")
        finally:
            if cursor:
                cursor.close()
    form_item = request.form if request.method == "POST" else None
    initial_barcode = request.args.get("barcode", "").strip()
    categories = product_categories()
    uncategorized = next(
        (category["id"] for category in categories if category["name"] == "Uncategorized"),
        "",
    )
    return render_template(
        "product_form.html",
        item=form_item,
        initial_barcode=initial_barcode,
        categories=categories,
        product_units=PRODUCT_UNITS,
        unit_locked=False,
        category_new_value=CATEGORY_NEW_VALUE,
        category_icons=CATEGORY_ICONS,
        selected_category_id=(
            request.form.get("category_id", uncategorized)
            if request.method == "POST"
            else uncategorized
        ),
        selected_unit=request.form.get("unit", "Pieces") if request.method == "POST" else "Pieces",
        new_category=request.form.get("new_category", ""),
        new_category_icon=request.form.get("new_category_icon", "📦"),
        product_id="",
        page_title="Add product",
    )


@app.route("/products/<int:product_id>/edit", methods=["GET", "POST"])
@login_required
@roles_required("Owner", "Staff")
def product_edit(product_id):
    db = get_db()
    cursor = db.cursor(dictionary=True)
    cursor.execute(
        "SELECT * FROM products WHERE id = %s AND store_id = %s AND is_active = 1",
        (product_id, current_store_id()),
    )
    item = cursor.fetchone()
    cursor.execute(
        "SELECT COUNT(*) AS sale_count FROM sale_items si "
        "JOIN sales s ON s.id = si.sale_id "
        "WHERE si.product_id = %s AND s.store_id = %s",
        (product_id, current_store_id()),
    )
    unit_locked = cursor.fetchone()["sale_count"] > 0
    cursor.close()
    db.commit()
    if not item:
        flash("Product not found.", "error")
        return redirect(url_for("products"))
    if request.method == "POST":
        cursor = None
        try:
            updated = product_form_values(request.form)
            if unit_locked and updated["unit"] != item["unit"]:
                raise ValueError("This product already has sales. Create a new product to use a different unit.")
            db.start_transaction()
            cursor = db.cursor()
            category_id, category_name = resolve_product_category(
                cursor,
                request.form.get("category_id"),
                request.form.get("new_category", ""),
                request.form.get("new_category_icon", "📦"),
            )
            cursor.execute(
                """
                UPDATE products SET category_id=%s, name=%s, barcode=%s, category=%s,
                    price=%s, cost=%s, stock=%s, reorder_level=%s, unit=%s,
                    updated_at=CURRENT_TIMESTAMP
                WHERE id=%s AND store_id=%s
                """,
                (
                    category_id,
                    updated["name"],
                    updated["barcode"],
                    category_name,
                    updated["price"],
                    updated["cost"],
                    updated["stock"],
                    updated["reorder_level"],
                    updated["unit"],
                )
                + (product_id, current_store_id()),
            )
            db.commit()
            flash("Product updated.", "success")
            return redirect(url_for("products"))
        except ValueError as error:
            db.rollback()
            flash(str(error), "error")
        except IntegrityError:
            db.rollback()
            flash("That barcode is already assigned to another product. Use a different barcode or leave it blank.", "error")
        except MySQLError:
            db.rollback()
            app.logger.exception("Database error updating product")
            flash("Could not update the product.", "error")
        finally:
            if cursor:
                cursor.close()
    form_item = request.form if request.method == "POST" else item
    categories = product_categories()
    return render_template(
        "product_form.html",
        item=form_item,
        categories=categories,
        product_units=PRODUCT_UNITS,
        unit_locked=unit_locked,
        category_new_value=CATEGORY_NEW_VALUE,
        category_icons=CATEGORY_ICONS,
        selected_category_id=(
            request.form.get("category_id", item["category_id"])
            if request.method == "POST"
            else item["category_id"]
        ),
        selected_unit=(
            item["unit"]
            if unit_locked
            else request.form.get("unit", item["unit"]) if request.method == "POST"
            else item["unit"]
        ),
        new_category=request.form.get("new_category", ""),
        new_category_icon=request.form.get("new_category_icon", "📦"),
        product_id=product_id,
        page_title="Edit product",
    )


@app.route("/products/<int:product_id>/archive", methods=["POST"])
@login_required
@roles_required("Owner", "Staff")
def product_archive(product_id):
    cursor = get_db().cursor()
    cursor.execute(
        "UPDATE products SET is_active = 0 "
        "WHERE id = %s AND store_id = %s AND is_active = 1",
        (product_id, current_store_id()),
    )
    get_db().commit()
    changed = cursor.rowcount
    cursor.close()
    flash("Product archived." if changed else "Product not found.", "success" if changed else "error")
    return redirect(url_for("products"))


@app.route("/products/categories", methods=["GET", "POST"])
@login_required
@roles_required("Owner")
def manage_categories():
    if request.method == "POST":
        name = request.form.get("name", "").strip()
        icon = request.form.get("icon", "📦")
        if not name or len(name) > 100:
            flash("Category name must be between 1 and 100 characters.", "error")
        elif name.casefold() == "all products":
            flash("All Products is reserved for the complete catalog.", "error")
        elif icon not in {value for value, _label in CATEGORY_ICONS}:
            flash("Choose a valid category icon.", "error")
        else:
            cursor = get_db().cursor()
            try:
                cursor.execute(
                    "INSERT INTO product_categories (store_id, name, icon) VALUES (%s, %s, %s)",
                    (current_store_id(), name, icon),
                )
                get_db().commit()
                flash("Category created.", "success")
            except IntegrityError:
                get_db().rollback()
                flash("A category with that name already exists in your store.", "error")
            except MySQLError:
                get_db().rollback()
                app.logger.exception("Database error creating product category")
                flash("Could not create the category.", "error")
            finally:
                cursor.close()
        return redirect(url_for("manage_categories"))
    return render_template(
        "product_categories.html",
        categories=product_categories(),
        category_icons=CATEGORY_ICONS,
    )


@app.route("/products/categories/<int:category_id>/update", methods=["POST"])
@login_required
@roles_required("Owner")
def update_category(category_id):
    name = request.form.get("name", "").strip()
    icon = request.form.get("icon", "📦")
    if not name or len(name) > 100:
        flash("Category name must be between 1 and 100 characters.", "error")
        return redirect(url_for("manage_categories"))
    if name.casefold() == "all products":
        flash("All Products is reserved for the complete catalog.", "error")
        return redirect(url_for("manage_categories"))
    if icon not in {value for value, _label in CATEGORY_ICONS}:
        flash("Choose a valid category icon.", "error")
        return redirect(url_for("manage_categories"))

    db = get_db()
    cursor = db.cursor()
    try:
        cursor.execute(
            "SELECT name FROM product_categories WHERE id = %s AND store_id = %s",
            (category_id, current_store_id()),
        )
        category = cursor.fetchone()
        if not category:
            flash("Category not found.", "error")
        elif category[0].casefold() == "uncategorized" and name != category[0]:
            flash("The Uncategorized category must keep its name.", "error")
        else:
            cursor.execute(
                "UPDATE product_categories SET name = %s, icon = %s "
                "WHERE id = %s AND store_id = %s",
                (name, icon, category_id, current_store_id()),
            )
            cursor.execute(
                "UPDATE products SET category = %s WHERE category_id = %s AND store_id = %s",
                (name, category_id, current_store_id()),
            )
            db.commit()
            flash("Category updated.", "success")
    except IntegrityError:
        db.rollback()
        flash("A category with that name already exists in your store.", "error")
    except MySQLError:
        db.rollback()
        app.logger.exception("Database error updating product category")
        flash("Could not update the category.", "error")
    finally:
        cursor.close()
    return redirect(url_for("manage_categories"))


@app.route("/products/categories/<int:category_id>/delete", methods=["POST"])
@login_required
@roles_required("Owner")
def delete_category(category_id):
    db = get_db()
    cursor = db.cursor()
    try:
        db.start_transaction()
        cursor.execute(
            "SELECT name FROM product_categories "
            "WHERE id = %s AND store_id = %s FOR UPDATE",
            (category_id, current_store_id()),
        )
        category = cursor.fetchone()
        if not category:
            raise ValueError("Category not found.")
        if category[0].casefold() == "uncategorized":
            raise ValueError("The Uncategorized category cannot be deleted.")

        cursor.execute(
            "SELECT COUNT(*) FROM products WHERE category_id = %s AND store_id = %s",
            (category_id, current_store_id()),
        )
        product_count = cursor.fetchone()[0]
        if product_count:
            try:
                target_id = int(request.form.get("target_category_id", ""))
            except ValueError:
                raise ValueError("Choose where to move this category's products first.")
            if target_id == category_id:
                raise ValueError("Choose a different category for the products.")
            cursor.execute(
                "SELECT name FROM product_categories WHERE id = %s AND store_id = %s",
                (target_id, current_store_id()),
            )
            target = cursor.fetchone()
            if not target:
                raise ValueError("Choose a destination category belonging to your store.")
            cursor.execute(
                "UPDATE products SET category_id = %s, category = %s "
                "WHERE category_id = %s AND store_id = %s",
                (target_id, target[0], category_id, current_store_id()),
            )
        cursor.execute(
            "DELETE FROM product_categories WHERE id = %s AND store_id = %s",
            (category_id, current_store_id()),
        )
        db.commit()
        flash(
            f"Category deleted. {product_count} product(s) moved."
            if product_count
            else "Category deleted.",
            "success",
        )
    except ValueError as error:
        db.rollback()
        flash(str(error), "error")
    except MySQLError:
        db.rollback()
        app.logger.exception("Database error deleting product category")
        flash("Could not delete the category.", "error")
    finally:
        cursor.close()
    return redirect(url_for("manage_categories"))


@app.route("/api/products/barcode/<path:barcode>")
@login_required
def product_by_barcode(barcode):
    cursor = get_db().cursor(dictionary=True)
    cursor.execute(
        "SELECT id, name, barcode, category, description, price, cost, stock, unit "
        "FROM products WHERE store_id = %s AND barcode = %s AND is_active = 1",
        (current_store_id(), barcode.strip()),
    )
    product = cursor.fetchone()
    cursor.close()
    if not product:
        return jsonify({"error": "No active product matches that barcode."}), 404
    return jsonify(product)


@app.route("/api/products/barcode-check")
@login_required
def product_barcode_check():
    barcode = request.args.get("barcode", "").strip()
    if not barcode:
        return jsonify({"available": True})
    try:
        exclude_id = int(request.args.get("exclude_id", "0"))
    except ValueError:
        return jsonify({"error": "Invalid product id."}), 400
    cursor = get_db().cursor(dictionary=True)
    cursor.execute(
        "SELECT id, name FROM products "
        "WHERE store_id = %s AND barcode = %s AND id <> %s LIMIT 1",
        (current_store_id(), barcode, exclude_id),
    )
    existing = cursor.fetchone()
    cursor.close()
    return jsonify({
        "available": existing is None,
        "existing_name": existing["name"] if existing else None,
    })


@app.route("/api/products/search")
@login_required
def product_search():
    term = request.args.get("q", "").strip()
    if len(term) < 2:
        return jsonify([])
    cursor = get_db().cursor(dictionary=True)
    cursor.execute(
        """
        SELECT id, name, barcode, category, description, price, cost, stock, unit
        FROM products
        WHERE store_id = %s AND is_active = 1 AND (name LIKE %s OR category LIKE %s)
        ORDER BY name LIMIT 10
        """,
        (current_store_id(), f"%{term}%", f"%{term}%"),
    )
    products_found = cursor.fetchall()
    cursor.close()
    return jsonify(products_found)


@app.route("/pos")
@login_required
def pos():
    cursor = get_db().cursor(dictionary=True)
    cursor.execute(
        "SELECT id, opened_by, opening_cash, opened_at FROM cash_drawer_sessions "
        "WHERE store_id = %s AND status = 'open' AND open_guard = 1 LIMIT 1",
        (current_store_id(),),
    )
    drawer = cursor.fetchone()
    cursor.close()
    return render_template("pos.html", drawer=drawer, categories=product_categories())


def round_money(value):
    return Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def discount_for_amount(amount, spec, label):
    if not spec:
        return Decimal("0.00")
    if not isinstance(spec, dict):
        raise ValueError(f"{label} is invalid.")
    discount_type = spec.get("type")
    if discount_type not in ("percent", "fixed"):
        raise ValueError(f"{label} type must be percentage or fixed amount.")
    value = decimal_value(spec.get("value", ""), label, scale=2)
    if value <= 0:
        raise ValueError(f"{label} must be greater than zero.")
    if discount_type == "percent" and value > 100:
        raise ValueError(f"{label} percentage cannot exceed 100%.")
    discount = amount * value / Decimal("100") if discount_type == "percent" else value
    return min(round_money(discount), amount)


def coupon_status(cursor, code, base_amount, store_id, lock=False):
    code = str(code or "").strip().upper()
    if not code:
        return None, Decimal("0.00")
    cursor.execute(
        "SELECT * FROM coupons WHERE store_id = %s AND code = %s"
        + (" FOR UPDATE" if lock else ""),
        (store_id, code),
    )
    coupon = cursor.fetchone()
    if not coupon or not coupon["is_active"]:
        raise ValueError("That coupon code is not active or does not exist.")
    if coupon["expires_at"] and coupon["expires_at"] <= datetime.now():
        raise ValueError("That coupon has expired.")
    if coupon["used_count"] >= coupon["max_uses"]:
        raise ValueError("That coupon has reached its maximum number of uses.")
    if base_amount < coupon["min_purchase"]:
        raise ValueError(
            f"This coupon requires a purchase of at least ₱{coupon['min_purchase']:.2f}."
        )
    discount = discount_for_amount(
        base_amount,
        {"type": coupon["discount_type"], "value": coupon["discount_value"]},
        "Coupon discount",
    )
    if coupon["max_discount"] is not None:
        discount = min(discount, coupon["max_discount"])
    return coupon, round_money(discount)


@app.route("/api/sales", methods=["POST"])
@login_required
def create_sale():
    payload = request.get_json(silent=True) or {}
    lines = payload.get("items")
    if not isinstance(lines, list) or not lines:
        return jsonify({"error": "Add at least one product to the sale."}), 400
    privileged_discounts = g.current_user["role"] == "Owner"
    if not privileged_discounts and (
        payload.get("transaction_discount")
        or any(
            isinstance(line, dict) and line.get("item_discount")
            for line in lines
        )
    ):
        return jsonify({"error": "Your role cannot apply manual discounts."}), 403

    request_token = payload.get("request_token")
    if not isinstance(request_token, str) or not re.fullmatch(r"[A-Za-z0-9-]{16,64}", request_token):
        return jsonify({"error": "Refresh the checkout and try again."}), 400

    normalized_lines = []
    product_ids = set()
    try:
        for line in lines:
            if not isinstance(line, dict):
                raise ValueError("A sale item is invalid.")
            quantity = decimal_value(line.get("quantity", ""), "Quantity", Decimal("0.001"), scale=3)
            if quantity <= 0:
                raise ValueError("Quantity must be greater than zero.")
            if line.get("product_id") is not None:
                try:
                    product_id = int(line["product_id"])
                    if product_id < 1:
                        raise ValueError
                except (TypeError, ValueError):
                    raise ValueError("A sale item has an invalid product.")
                product_ids.add(product_id)
                normalized_lines.append({
                    "product_id": product_id,
                    "quantity": quantity,
                    "unit_price": line.get("unit_price"),
                    "item_discount": line.get("item_discount"),
                })
            else:
                manual = line.get("manual")
                if not isinstance(manual, dict):
                    raise ValueError("Each sale item must identify a registered product or a manual item.")
                name = str(manual.get("name", "")).strip()
                unit = str(manual.get("unit", "")).strip()
                category = str(manual.get("category", "")).strip()
                description = str(manual.get("description", "")).strip()
                if (
                    not name or len(name) > 160 or len(category) > 100
                    or len(description) > 255
                ):
                    raise ValueError("Enter a valid manual item name and description.")
                if unit not in PRODUCT_UNITS:
                    raise ValueError("Choose a valid unit for the manual item.")
                price = decimal_value(manual.get("unit_price", ""), "Unit price", scale=2)
                normalized_lines.append({
                    "manual": {
                        "name": name,
                        "unit": unit,
                        "category": category or None,
                        "description": description or None,
                        "unit_price": price,
                    },
                    "quantity": quantity,
                    "item_discount": line.get("item_discount"),
                })
    except (ValueError, AttributeError) as error:
        return jsonify({"error": str(error)}), 400

    db = get_db()
    cursor = db.cursor(dictionary=True)
    try:
        db.start_transaction()
        cursor.execute(
            "SELECT id, total FROM sales WHERE store_id = %s AND request_token = %s FOR UPDATE",
            (current_store_id(), request_token),
        )
        previous = cursor.fetchone()
        if previous:
            db.commit()
            return jsonify({
                "sale_id": previous["id"],
                "total": str(previous["total"]),
                "receipt_url": url_for("sale_receipt", sale_id=previous["id"]),
                "duplicate": True,
            })

        cursor.execute(
            "SELECT id FROM users WHERE id = %s AND store_id = %s AND is_active = 1",
            (session["user_id"], current_store_id()),
        )
        current_user = cursor.fetchone()
        if not current_user:
            db.rollback()
            return jsonify({"error": "Your account is no longer active. Sign in again."}), 401
        cursor.execute(
            "SELECT id FROM cash_drawer_sessions WHERE store_id = %s "
            "AND status = 'open' AND open_guard = 1 "
            "ORDER BY id LIMIT 1 FOR UPDATE",
            (current_store_id(),),
        )
        drawer = cursor.fetchone()
        if not drawer:
            raise ValueError("Open the cash drawer session before completing a sale.")

        product_cache = {}
        product_quantities = {}
        for product_id in sorted(product_ids):
            cursor.execute(
                "SELECT id, name, barcode, price, cost, stock, unit FROM products "
                "WHERE id = %s AND store_id = %s AND is_active = 1 FOR UPDATE",
                (product_id, current_store_id()),
            )
            product = cursor.fetchone()
            if not product:
                raise ValueError("A registered product in this sale is no longer active.")
            product_cache[product_id] = product
        for line in normalized_lines:
            if line.get("product_id") is not None:
                product_id = line["product_id"]
                product_quantities[product_id] = (
                    product_quantities.get(product_id, Decimal("0")) + line["quantity"]
                )
        for product_id, quantity in product_quantities.items():
            product = product_cache[product_id]
            if product["stock"] < quantity:
                raise ValueError(
                    f"Not enough stock for {product['name']} "
                    f"(available: {product['stock']} {product['unit']})."
                )

        sale_items = []
        subtotal = Decimal("0.00")
        line_discount_total = Decimal("0.00")
        for line in normalized_lines:
            quantity = line["quantity"]
            if line.get("product_id") is not None:
                product = product_cache[line["product_id"]]
                unit_price = product["price"]
                price_override = False
                if line.get("unit_price") not in (None, ""):
                    requested_price = decimal_value(line["unit_price"], "Selling price", scale=2)
                    if requested_price != product["price"]:
                        if not privileged_discounts:
                            raise PermissionError(
                                "Your role cannot change a registered product's price."
                            )
                        unit_price = requested_price
                        price_override = True
                item_data = {
                    "product_id": product["id"],
                    "name": product["name"],
                    "barcode": product["barcode"],
                    "unit": product["unit"],
                    "unit_cost": product["cost"],
                    "category": None,
                    "description": None,
                    "is_inventory_item": True,
                    "price_override": price_override,
                }
            else:
                manual = line["manual"]
                unit_price = manual["unit_price"]
                item_data = {
                    "product_id": None,
                    "name": manual["name"],
                    "barcode": None,
                    "unit": manual["unit"],
                    "unit_cost": Decimal("0.00"),
                    "category": manual["category"],
                    "description": manual["description"],
                    "is_inventory_item": False,
                    "price_override": False,
                }
            if unit_price > Decimal("9999999999.99"):
                raise ValueError("Selling price is outside the supported range.")
            gross = round_money(unit_price * quantity)
            item_discount = discount_for_amount(
                gross, line.get("item_discount"), f"Discount for {item_data['name']}"
            )
            line_total = gross - item_discount
            subtotal += gross
            line_discount_total += item_discount
            sale_items.append({
                **item_data,
                "quantity": quantity,
                "unit_price": unit_price,
                "discount": item_discount,
                "line_total": line_total,
            })

        transaction_discount = discount_for_amount(
            subtotal - line_discount_total,
            payload.get("transaction_discount"),
            "Transaction discount",
        )
        coupon_code = str(payload.get("coupon_code", "") or "").strip().upper()
        coupon = None
        coupon_discount = Decimal("0.00")
        if coupon_code:
            coupon, coupon_discount = coupon_status(
                cursor,
                coupon_code,
                subtotal - line_discount_total - transaction_discount,
                current_store_id(),
                lock=True,
            )
        total_discount = line_discount_total + transaction_discount
        total = round_money(subtotal - total_discount - coupon_discount)
        if total < 0:
            raise ValueError("Discounts cannot reduce the sale below zero.")

        cash_received = decimal_value(payload.get("cash_received", ""), "Cash received", scale=2)
        if cash_received < total:
            raise ValueError(f"Insufficient cash. The amount due is ₱{total:.2f}.")
        change_due = round_money(cash_received - total)
        discount_details = {
            "items": [
                {"name": item["name"], "amount": str(item["discount"])}
                for item in sale_items if item["discount"] > 0
            ],
            "transaction": str(transaction_discount),
            "coupon": str(coupon_discount),
        }

        cursor.execute(
            """
            INSERT INTO sales
                (store_id, user_id, total, subtotal, discount_amount, coupon_discount, coupon_id,
                 coupon_code, cash_received, change_due, payment_method, drawer_session_id,
                 request_token, discount_details)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'Cash', %s, %s, %s)
            """,
            (
                current_store_id(), session["user_id"], total, subtotal,
                total_discount, coupon_discount,
                coupon["id"] if coupon else None, coupon["code"] if coupon else None,
                cash_received, change_due, drawer["id"], request_token,
                json.dumps(discount_details),
            ),
        )
        sale_id = cursor.lastrowid
        for item in sale_items:
            cursor.execute(
                """
                INSERT INTO sale_items
                    (store_id, sale_id, product_id, product_name, barcode, quantity, unit, unit_price,
                     unit_cost, category, description, is_inventory_item, price_override,
                     discount_amount, line_total)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    current_store_id(), sale_id, item["product_id"], item["name"], item["barcode"],
                    item["quantity"], item["unit"], item["unit_price"], item["unit_cost"],
                    item["category"], item["description"], item["is_inventory_item"],
                    item["price_override"], item["discount"], item["line_total"],
                ),
            )
            if item["is_inventory_item"]:
                cursor.execute(
                    "UPDATE products SET stock = stock - %s, updated_at = CURRENT_TIMESTAMP "
                    "WHERE id = %s AND store_id = %s AND stock >= %s",
                    (
                        item["quantity"], item["product_id"],
                        current_store_id(), item["quantity"],
                    ),
                )
                if cursor.rowcount != 1:
                    raise ValueError(f"Stock changed while selling {item['name']}. Refresh and try again.")
        if coupon:
            cursor.execute(
                "UPDATE coupons SET used_count = used_count + 1 "
                "WHERE id = %s AND store_id = %s AND used_count < max_uses",
                (coupon["id"], current_store_id()),
            )
            if cursor.rowcount != 1:
                raise ValueError("That coupon was used in another sale. Please validate it again.")
        db.commit()
        return jsonify({
            "sale_id": sale_id,
            "subtotal": str(subtotal),
            "discount": str(total_discount),
            "coupon_discount": str(coupon_discount),
            "total": str(total),
            "cash_received": str(cash_received),
            "change_due": str(change_due),
            "receipt_url": url_for("sale_receipt", sale_id=sale_id),
        })
    except PermissionError as error:
        db.rollback()
        return jsonify({"error": str(error)}), 403
    except ValueError as error:
        db.rollback()
        return jsonify({"error": str(error)}), 400
    except IntegrityError:
        db.rollback()
        cursor.execute(
            "SELECT id, total FROM sales WHERE store_id = %s AND request_token = %s",
            (current_store_id(), request_token),
        )
        previous = cursor.fetchone()
        if previous:
            return jsonify({
                "sale_id": previous["id"],
                "total": str(previous["total"]),
                "receipt_url": url_for("sale_receipt", sale_id=previous["id"]),
                "duplicate": True,
            })
        app.logger.exception("Integrity error recording sale")
        return jsonify({"error": "The sale conflicted with existing data. Review and retry."}), 409
    except MySQLError:
        db.rollback()
        app.logger.exception("Database error recording sale")
        return jsonify({"error": "The sale could not be saved. Please try again."}), 500
    finally:
        cursor.close()


@app.route("/sales")
@login_required
def sales():
    search = request.args.get("q", "").strip()
    start_date = request.args.get("start", "").strip()
    end_date = request.args.get("end", "").strip()
    conditions = ["s.store_id = %s"]
    params = [current_store_id()]
    for value, operator, label in (
        (start_date, ">=", "Start date"),
        (end_date, "<=", "End date"),
    ):
        if value:
            try:
                date.fromisoformat(value)
            except ValueError:
                flash(f"{label} is invalid.", "error")
                if operator == ">=":
                    start_date = ""
                else:
                    end_date = ""
            else:
                conditions.append(f"DATE(s.created_at) {operator} %s")
                params.append(value)
    if search:
        conditions.append(
            "(CAST(s.id AS CHAR) LIKE %s OR u.username LIKE %s OR "
            "EXISTS (SELECT 1 FROM sale_items si2 WHERE si2.sale_id = s.id "
            "AND si2.store_id = s.store_id "
            "AND si2.product_name LIKE %s))"
        )
        term = f"%{search}%"
        params.extend((term, term, term))
    where = "WHERE " + " AND ".join(conditions) if conditions else ""
    cursor = get_db().cursor(dictionary=True)
    cursor.execute(
        f"""
        SELECT s.id, s.created_at, s.total, s.subtotal, s.discount_amount,
               s.coupon_discount, s.cash_received, s.change_due, u.username,
               COUNT(si.id) AS line_count,
               GROUP_CONCAT(
                   CONCAT(si.product_name, ' × ', si.quantity, ' ', si.unit)
                   ORDER BY si.id SEPARATOR ', '
               ) AS items_summary
        FROM sales s JOIN users u ON u.id = s.user_id AND u.store_id = s.store_id
        LEFT JOIN sale_items si ON si.sale_id = s.id AND si.store_id = s.store_id
        {where}
        GROUP BY s.id, s.created_at, s.total, s.subtotal, s.discount_amount,
                 s.coupon_discount, s.cash_received, s.change_due, u.username
        ORDER BY s.created_at DESC LIMIT 200
        """,
        tuple(params),
    )
    rows = cursor.fetchall()
    cursor.close()
    return render_template(
        "sales.html", sales=rows, search=search, start_date=start_date, end_date=end_date
    )


@app.route("/sales/<int:sale_id>/receipt")
@login_required
def sale_receipt(sale_id):
    cursor = get_db().cursor(dictionary=True)
    cursor.execute(
        """
        SELECT s.*, u.username, d.store_name, d.store_address
        FROM sales s JOIN users u ON u.id = s.user_id AND u.store_id = s.store_id
        JOIN store_settings d ON d.store_id = s.store_id
        WHERE s.id = %s AND s.store_id = %s
        """,
        (sale_id, current_store_id()),
    )
    sale = cursor.fetchone()
    if not sale:
        cursor.close()
        return "Receipt not found.", 404
    cursor.execute(
        "SELECT product_name, barcode, quantity, unit, unit_price, discount_amount, "
        "line_total, category, description FROM sale_items "
        "WHERE sale_id = %s AND store_id = %s ORDER BY id",
        (sale_id, current_store_id()),
    )
    items = cursor.fetchall()
    cursor.close()
    return render_template("receipt.html", sale=sale, items=items)


@app.route("/api/coupons/validate", methods=["POST"])
@login_required
def validate_coupon():
    payload = request.get_json(silent=True) or {}
    cursor = None
    try:
        amount = decimal_value(payload.get("eligible_amount", ""), "Eligible amount", scale=2)
        cursor = get_db().cursor(dictionary=True)
        coupon, discount = coupon_status(
            cursor, payload.get("code", ""), amount, current_store_id()
        )
        if not coupon:
            raise ValueError("Enter a coupon code.")
        return jsonify({
            "code": coupon["code"],
            "discount": str(discount),
            "discount_type": coupon["discount_type"],
            "discount_value": str(coupon["discount_value"]),
            "min_purchase": str(coupon["min_purchase"]),
            "max_discount": str(coupon["max_discount"]) if coupon["max_discount"] is not None else None,
            "message": f"Coupon applied: ₱{discount:.2f} off.",
        })
    except ValueError as error:
        return jsonify({"error": str(error)}), 400
    except MySQLError:
        app.logger.exception("Database error validating coupon")
        return jsonify({"error": "Could not validate this coupon right now."}), 500
    finally:
        if cursor:
            cursor.close()


@app.route("/api/products/manual", methods=["POST"])
@login_required
@roles_required("Owner", "Staff")
def create_manual_product():
    payload = request.get_json(silent=True) or {}
    try:
        name = str(payload.get("name", "")).strip()
        category = str(payload.get("category", "")).strip()
        description = str(payload.get("description", "")).strip()
        unit = str(payload.get("unit", "Pieces")).strip()
        if not name or len(name) > 160 or len(category) > 100 or len(description) > 255:
            raise ValueError("Enter a valid product name, category, and description.")
        if unit not in PRODUCT_UNITS:
            raise ValueError("Choose a valid product unit.")
        price = decimal_value(payload.get("price", ""), "Selling price", scale=2)
        cost = decimal_value(payload.get("cost", "0"), "Unit cost", scale=2)
        stock = decimal_value(payload.get("stock", "0"), "Starting stock", scale=3)
        reorder = decimal_value(payload.get("reorder_level", "0"), "Reorder level", scale=3)
        barcode = str(payload.get("barcode", "") or "").strip() or None
        if barcode and len(barcode) > 64:
            raise ValueError("Barcode must be 64 characters or fewer.")
    except ValueError as error:
        return jsonify({"error": str(error)}), 400

    cursor = get_db().cursor()
    try:
        category_name = category or "Uncategorized"
        cursor.execute(
            "SELECT id, name FROM product_categories "
            "WHERE store_id = %s AND name = %s",
            (current_store_id(), category_name),
        )
        category_row = cursor.fetchone()
        if not category_row:
            return jsonify({"error": "Choose a category belonging to your store."}), 400
        category_id, category_name = category_row
        cursor.execute(
            """
            INSERT INTO products
                (store_id, category_id, name, barcode, category, description,
                 price, cost, stock, reorder_level, unit)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                current_store_id(), category_id, name, barcode, category_name, description or None,
                price, cost, stock, reorder, unit,
            ),
        )
        get_db().commit()
        product_id = cursor.lastrowid
        return jsonify({
            "id": product_id,
            "name": name,
            "barcode": barcode,
            "category": category_name,
            "description": description,
            "price": str(price),
            "cost": str(cost),
            "stock": str(stock),
            "unit": unit,
        }), 201
    except IntegrityError:
        get_db().rollback()
        return jsonify({"error": "That barcode is already assigned to another product."}), 409
    except MySQLError:
        get_db().rollback()
        app.logger.exception("Database error creating manual product")
        return jsonify({"error": "Could not save this product."}), 500
    finally:
        cursor.close()


def drawer_totals(cursor, drawer_id, opening_cash, store_id):
    cursor.execute(
        "SELECT COALESCE(SUM(total), 0) AS cash_sales FROM sales "
        "WHERE store_id = %s AND drawer_session_id = %s AND payment_method = 'Cash'",
        (store_id, drawer_id),
    )
    cash_sales = Decimal(cursor.fetchone()["cash_sales"])
    cursor.execute(
        """
        SELECT
            COALESCE(SUM(CASE WHEN adjustment_type = 'refund' THEN amount ELSE 0 END), 0) AS refunds,
            COALESCE(SUM(CASE WHEN adjustment_type = 'adjustment' THEN amount ELSE 0 END), 0) AS adjustments
        FROM cash_drawer_adjustments WHERE store_id = %s AND drawer_session_id = %s
        """,
        (store_id, drawer_id),
    )
    values = cursor.fetchone()
    refunds = Decimal(values["refunds"])
    adjustments = Decimal(values["adjustments"])
    expected = round_money(Decimal(opening_cash) + cash_sales - refunds + adjustments)
    return {
        "cash_sales": cash_sales,
        "refunds": refunds,
        "adjustments": adjustments,
        "expected_cash": expected,
    }


@app.route("/cash-management")
@login_required
def cash_management():
    cursor = get_db().cursor(dictionary=True)
    cursor.execute(
        """
        SELECT d.*, u.username AS opener
        FROM cash_drawer_sessions d JOIN users u ON u.id = d.opened_by
        WHERE d.store_id = %s AND u.store_id = d.store_id
          AND d.status = 'open' AND d.open_guard = 1 LIMIT 1
        """,
        (current_store_id(),),
    )
    drawer = cursor.fetchone()
    totals = (
        drawer_totals(cursor, drawer["id"], drawer["opening_cash"], current_store_id())
        if drawer else None
    )
    if drawer:
        cursor.execute(
            """
            SELECT a.*, u.username
            FROM cash_drawer_adjustments a
            JOIN users u ON u.id = a.user_id AND u.store_id = a.store_id
            WHERE a.store_id = %s AND a.drawer_session_id = %s
            ORDER BY a.created_at DESC LIMIT 20
            """,
            (current_store_id(), drawer["id"]),
        )
        adjustments = cursor.fetchall()
    else:
        adjustments = []
    cursor.execute(
        """
        SELECT d.*, opener.username AS opener, closer.username AS closer
        FROM cash_drawer_sessions d
        JOIN users opener ON opener.id = d.opened_by AND opener.store_id = d.store_id
        LEFT JOIN users closer ON closer.id = d.closed_by AND closer.store_id = d.store_id
        WHERE d.store_id = %s AND d.status = 'closed'
        ORDER BY d.closed_at DESC LIMIT 10
        """,
        (current_store_id(),),
    )
    recent_sessions = cursor.fetchall()
    cursor.close()
    return render_template(
        "cash_management.html",
        drawer=drawer,
        totals=totals,
        adjustments=adjustments,
        recent_sessions=recent_sessions,
    )


@app.route("/cash-management/open", methods=["POST"])
@login_required
def open_cash_drawer():
    try:
        opening_cash = decimal_value(
            request.form.get("opening_cash", ""), "Opening cash", scale=2
        )
        cursor = get_db().cursor()
        get_db().start_transaction()
        cursor.execute(
            """
            INSERT INTO cash_drawer_sessions
                (store_id, opened_by, opening_cash, status, open_guard)
            VALUES (%s, %s, %s, 'open', 1)
            """,
            (current_store_id(), g.current_user["id"], opening_cash),
        )
        get_db().commit()
        cursor.close()
        flash("Cash drawer session opened.", "success")
    except IntegrityError:
        get_db().rollback()
        flash("A cash drawer session is already open.", "error")
    except ValueError as error:
        flash(str(error), "error")
    except MySQLError:
        get_db().rollback()
        app.logger.exception("Database error opening cash drawer")
        flash("Could not open the cash drawer session.", "error")
    return redirect(url_for("cash_management"))


@app.route("/cash-management/close", methods=["POST"])
@login_required
def close_cash_drawer():
    try:
        actual_cash = decimal_value(
            request.form.get("actual_cash", ""), "Actual cash counted", scale=2
        )
        db = get_db()
        cursor = db.cursor(dictionary=True)
        db.start_transaction()
        cursor.execute(
            "SELECT id, opened_by, opening_cash FROM cash_drawer_sessions "
            "WHERE store_id = %s AND status = 'open' AND open_guard = 1 FOR UPDATE",
            (current_store_id(),),
        )
        drawer = cursor.fetchone()
        if not drawer:
            raise ValueError("There is no open cash drawer session to close.")
        totals = drawer_totals(
            cursor, drawer["id"], drawer["opening_cash"], current_store_id()
        )
        difference = round_money(actual_cash - totals["expected_cash"])
        cursor.execute(
            """
            UPDATE cash_drawer_sessions
            SET status = 'closed', open_guard = NULL, closed_by = %s,
                expected_cash = %s, actual_cash = %s, cash_difference = %s,
                closed_at = CURRENT_TIMESTAMP
            WHERE id = %s AND store_id = %s AND status = 'open'
            """,
            (
                g.current_user["id"], totals["expected_cash"], actual_cash,
                difference, drawer["id"], current_store_id(),
            ),
        )
        db.commit()
        cursor.close()
        flash(
            f"Drawer closed. Expected ₱{totals['expected_cash']:.2f}; "
            f"counted ₱{actual_cash:.2f}; difference ₱{difference:.2f}.",
            "success",
        )
    except ValueError as error:
        get_db().rollback()
        flash(str(error), "error")
    except MySQLError:
        get_db().rollback()
        app.logger.exception("Database error closing cash drawer")
        flash("Could not close the cash drawer session.", "error")
    return redirect(url_for("cash_management"))


@app.route("/cash-management/adjustment", methods=["POST"])
@login_required
@roles_required("Owner")
def create_cash_adjustment():
    try:
        adjustment_type = request.form.get("adjustment_type", "")
        amount = decimal_value(request.form.get("amount", ""), "Amount", scale=2)
        direction = request.form.get("direction", "in")
        note = request.form.get("note", "").strip()
        sale_id_value = request.form.get("sale_id", "").strip()
        if adjustment_type not in ("refund", "adjustment"):
            raise ValueError("Choose a valid cash operation.")
        if amount <= 0 or len(note) < 3 or len(note) > 255:
            raise ValueError("Enter an amount above zero and a short explanation.")
        sale_id = int(sale_id_value) if sale_id_value else None
        if adjustment_type == "refund" and direction != "out":
            raise ValueError("Refunds must reduce the cash drawer balance.")
        if adjustment_type == "adjustment" and direction not in ("in", "out"):
            raise ValueError("Choose whether the adjustment adds or removes cash.")
        stored_amount = -amount if adjustment_type == "adjustment" and direction == "out" else amount

        db = get_db()
        cursor = db.cursor(dictionary=True)
        db.start_transaction()
        cursor.execute(
            "SELECT id FROM cash_drawer_sessions WHERE store_id = %s "
            "AND status = 'open' AND open_guard = 1 FOR UPDATE",
            (current_store_id(),),
        )
        drawer = cursor.fetchone()
        if not drawer:
            raise ValueError("Open a cash drawer session before recording cash activity.")
        if sale_id is not None:
            cursor.execute(
                "SELECT id, total, drawer_session_id FROM sales "
                "WHERE id = %s AND store_id = %s FOR UPDATE",
                (sale_id, current_store_id()),
            )
            sale = cursor.fetchone()
            if not sale:
                raise ValueError("That transaction was not found.")
            if adjustment_type == "refund":
                cursor.execute(
                    "SELECT COALESCE(SUM(amount), 0) AS refunded FROM cash_drawer_adjustments "
                    "WHERE store_id = %s AND sale_id = %s AND adjustment_type = 'refund'",
                    (current_store_id(), sale_id),
                )
                already_refunded = Decimal(cursor.fetchone()["refunded"])
                if amount > Decimal(sale["total"]) - already_refunded:
                    raise ValueError("Refund amount exceeds the remaining amount on that transaction.")
        cursor.execute(
            """
            INSERT INTO cash_drawer_adjustments
                (store_id, drawer_session_id, user_id, sale_id, adjustment_type, amount, note)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (
                current_store_id(), drawer["id"], g.current_user["id"], sale_id,
                adjustment_type, stored_amount, note,
            ),
        )
        db.commit()
        cursor.close()
        flash("Cash activity recorded. Inventory was not changed.", "success")
    except (ValueError, TypeError) as error:
        get_db().rollback()
        flash(str(error), "error")
    except MySQLError:
        get_db().rollback()
        app.logger.exception("Database error recording cash activity")
        flash("Could not record this cash activity.", "error")
    return redirect(url_for("cash_management"))


@app.route("/coupons", methods=["GET", "POST"])
@login_required
@roles_required("Owner")
def coupons():
    if request.method == "POST":
        try:
            code = request.form.get("code", "").strip().upper()
            discount_type = request.form.get("discount_type", "")
            value = decimal_value(request.form.get("discount_value", ""), "Discount value", scale=2)
            min_purchase = decimal_value(request.form.get("min_purchase", "0"), "Minimum purchase", scale=2)
            max_discount_value = request.form.get("max_discount", "").strip()
            max_discount = (
                decimal_value(max_discount_value, "Maximum discount", scale=2)
                if max_discount_value else None
            )
            max_uses = int(request.form.get("max_uses", "1"))
            expires_value = request.form.get("expires_at", "").strip()
            expires_at = datetime.strptime(expires_value, "%Y-%m-%dT%H:%M") if expires_value else None
            if not re.fullmatch(r"[A-Z0-9_-]{3,64}", code):
                raise ValueError("Coupon codes must be 3–64 letters, numbers, dashes, or underscores.")
            if discount_type not in ("percent", "fixed") or value <= 0:
                raise ValueError("Choose a valid coupon discount.")
            if discount_type == "percent" and value > 100:
                raise ValueError("Percentage discounts cannot exceed 100%.")
            if max_uses < 1:
                raise ValueError("Maximum uses must be at least one.")
            cursor = get_db().cursor()
            cursor.execute(
                """
                INSERT INTO coupons
                    (store_id, code, discount_type, discount_value, min_purchase, max_discount,
                     max_uses, expires_at, created_by)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    current_store_id(), code, discount_type, value, min_purchase, max_discount,
                    max_uses, expires_at, g.current_user["id"],
                ),
            )
            get_db().commit()
            cursor.close()
            flash(f"Coupon {code} created.", "success")
            return redirect(url_for("coupons"))
        except IntegrityError:
            get_db().rollback()
            flash("That coupon code already exists.", "error")
        except (ValueError, TypeError) as error:
            flash(str(error), "error")
        except MySQLError:
            get_db().rollback()
            app.logger.exception("Database error creating coupon")
            flash("Could not create the coupon.", "error")
    cursor = get_db().cursor(dictionary=True)
    cursor.execute(
        "SELECT c.*, u.username AS creator FROM coupons c "
        "JOIN users u ON u.id = c.created_by AND u.store_id = c.store_id "
        "WHERE c.store_id = %s ORDER BY c.created_at DESC",
        (current_store_id(),),
    )
    coupon_rows = cursor.fetchall()
    cursor.close()
    return render_template("coupons.html", coupons=coupon_rows)


@app.route("/coupons/<int:coupon_id>/toggle", methods=["POST"])
@login_required
@roles_required("Owner")
def toggle_coupon(coupon_id):
    cursor = get_db().cursor()
    cursor.execute(
        "UPDATE coupons SET is_active = 1 - is_active "
        "WHERE id = %s AND store_id = %s",
        (coupon_id, current_store_id()),
    )
    changed = cursor.rowcount
    get_db().commit()
    cursor.close()
    flash("Coupon status updated." if changed else "Coupon not found.", "success" if changed else "error")
    return redirect(url_for("coupons"))


@app.route("/settings", methods=["GET", "POST"])
@login_required
@roles_required("Owner")
def settings():
    db = get_db()
    if request.method == "POST":
        action = request.form.get("action", "branding")
        cursor = db.cursor(dictionary=True)
        try:
            if action == "branding":
                store_name = request.form.get("store_name", "").strip()
                address = request.form.get("store_address", "").strip()
                tagline = request.form.get("store_tagline", "").strip()
                if not store_name or len(store_name) > 120 or len(address) > 255 or len(tagline) > 255:
                    raise ValueError("Enter a shop name and keep the address and tagline within their limits.")
                cursor.execute("SELECT logo_path FROM store_settings WHERE store_id = %s", (current_store_id(),))
                existing = cursor.fetchone()
                logo_path = existing["logo_path"] if existing else None
                if request.form.get("remove_logo") == "1":
                    logo_path = None
                new_logo = save_uploaded_image(request.files.get("shop_logo"), "shop", g.current_user["owner_user_id"])
                if new_logo:
                    logo_path = new_logo
                cursor.execute(
                    """
                    UPDATE store_settings
                    SET store_name = %s, store_address = %s, store_tagline = %s, logo_path = %s
                    WHERE store_id = %s
                    """,
                    (store_name, address, tagline, logo_path, current_store_id()),
                )
                db.commit()
                if existing and existing["logo_path"] and existing["logo_path"] != logo_path:
                    remove_uploaded_image(existing["logo_path"])
                flash("Shop branding saved.", "success")
            elif action == "profile":
                full_name = request.form.get("full_name", "").strip()
                username = request.form.get("username", "").strip()
                email = request.form.get("email", "").strip().lower()
                if not re.fullmatch(r"[A-Za-z0-9_.-]{3,32}", username):
                    raise ValueError("Username must be 3–32 letters, numbers, dots, dashes, or underscores.")
                if len(full_name) > 120 or len(email) > 160 or (email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email)):
                    raise ValueError("Enter a valid name and email address.")
                cursor.execute("SELECT profile_image_path FROM users WHERE id = %s", (g.current_user["id"],))
                existing = cursor.fetchone()
                profile_path = existing["profile_image_path"] if existing else None
                if request.form.get("remove_profile") == "1":
                    profile_path = None
                new_profile = save_uploaded_image(request.files.get("profile_picture"), "profile", g.current_user["id"])
                if new_profile:
                    profile_path = new_profile
                cursor.execute(
                    """
                    UPDATE users
                    SET username = %s, email = %s, full_name = %s, profile_image_path = %s
                    WHERE id = %s AND store_id = %s
                    """,
                    (username, email or None, full_name, profile_path, g.current_user["id"], current_store_id()),
                )
                db.commit()
                session["username"] = username
                if existing and existing["profile_image_path"] and existing["profile_image_path"] != profile_path:
                    remove_uploaded_image(existing["profile_image_path"])
                flash("Profile saved.", "success")
            elif action == "security":
                current_password = request.form.get("current_password", "")
                new_password = request.form.get("new_password", "")
                confirm_password = request.form.get("confirm_password", "")
                cursor.execute("SELECT password_hash FROM users WHERE id = %s AND store_id = %s", (g.current_user["id"], current_store_id()))
                account = cursor.fetchone()
                if not account or not check_password_hash(account["password_hash"], current_password):
                    raise ValueError("Your current password is incorrect.")
                if len(new_password) < 8 or new_password != confirm_password:
                    raise ValueError("New passwords must match and contain at least 8 characters.")
                cursor.execute("UPDATE users SET password_hash = %s WHERE id = %s AND store_id = %s", (generate_password_hash(new_password), g.current_user["id"], current_store_id()))
                db.commit()
                flash("Password updated securely.", "success")
            else:
                raise ValueError("That settings section is not available.")
        except IntegrityError:
            db.rollback()
            flash("That username or email is already in use.", "error")
        except (ValueError, MySQLError) as error:
            db.rollback()
            if isinstance(error, MySQLError):
                app.logger.exception("Database error saving account settings")
                flash("Could not save your settings. Please try again.", "error")
            else:
                flash(str(error), "error")
        finally:
            cursor.close()
        return redirect(url_for("settings"))
    cursor = db.cursor(dictionary=True)
    cursor.execute("SELECT d.*, s.owner_user_id FROM store_settings d JOIN stores s ON s.id = d.store_id WHERE d.store_id = %s", (current_store_id(),))
    store = cursor.fetchone()
    cursor.execute("SELECT id, username, email, full_name, profile_image_path FROM users WHERE id = %s AND store_id = %s", (g.current_user["id"], current_store_id()))
    profile = cursor.fetchone()
    cursor.close()
    return render_template("settings.html", store=store, profile=profile)


@app.route("/users", methods=["GET", "POST"])
@login_required
@roles_required("Owner")
def users():
    db = get_db()
    if request.method == "POST":
        username = request.form.get("username", "").strip()
        password = request.form.get("password", "")
        role = request.form.get("role", "")
        if not re.fullmatch(r"[A-Za-z0-9_.-]{3,32}", username):
            flash("Username must be 3–32 letters, numbers, dots, dashes, or underscores.", "error")
        elif len(password) < 8:
            flash("Password must be at least 8 characters.", "error")
        elif role not in ("Staff", "Cashier"):
            flash("Choose an allowed staff role.", "error")
        else:
            cursor = db.cursor()
            try:
                cursor.execute(
                    """
                    INSERT INTO users (store_id, username, password_hash, role)
                    VALUES (%s, %s, %s, %s)
                    """,
                    (
                        current_store_id(),
                        username,
                        generate_password_hash(password),
                        role,
                    ),
                )
                db.commit()
                flash(f"{role} account created.", "success")
                return redirect(url_for("users"))
            except IntegrityError:
                db.rollback()
                flash("That username is already registered.", "error")
            except MySQLError:
                db.rollback()
                app.logger.exception("Database error creating staff account")
                flash("Could not create the staff account.", "error")
            finally:
                cursor.close()

    cursor = db.cursor(dictionary=True)
    cursor.execute(
        """
        SELECT id, username, role, is_active, created_at
        FROM users WHERE store_id = %s ORDER BY role, username
        """,
        (current_store_id(),),
    )
    rows = cursor.fetchall()
    cursor.close()
    return render_template("users.html", users=rows)


@app.route("/users/<int:user_id>/role", methods=["POST"])
@login_required
@roles_required("Owner")
def update_user_role(user_id):
    role = request.form.get("role", "")
    if role not in ("Staff", "Cashier"):
        flash("Choose an allowed staff role.", "error")
        return redirect(url_for("users"))
    if user_id == g.current_user["id"]:
        flash("You cannot change your own owner role.", "error")
        return redirect(url_for("users"))
    cursor = get_db().cursor()
    cursor.execute(
        "UPDATE users SET role = %s WHERE id = %s AND store_id = %s AND role <> 'Owner'",
        (role, user_id, current_store_id()),
    )
    changed = cursor.rowcount
    get_db().commit()
    cursor.close()
    flash("Staff role updated." if changed else "Staff account not found.", "success" if changed else "error")
    return redirect(url_for("users"))


@app.route("/users/<int:user_id>/toggle", methods=["POST"])
@login_required
@roles_required("Owner")
def toggle_user(user_id):
    if user_id == g.current_user["id"]:
        flash("You cannot deactivate your own owner account.", "error")
        return redirect(url_for("users"))
    cursor = get_db().cursor()
    cursor.execute(
        "UPDATE users SET is_active = 1 - is_active "
        "WHERE id = %s AND store_id = %s AND role <> 'Owner'",
        (user_id, current_store_id()),
    )
    changed = cursor.rowcount
    get_db().commit()
    cursor.close()
    flash("Staff account status updated." if changed else "Staff account not found.", "success" if changed else "error")
    return redirect(url_for("users"))


@app.route("/inventory")
@login_required
def inventory():
    return redirect(url_for("products", low_stock="1"))


@app.route("/reports")
@login_required
@roles_required("Owner")
def reports():
    start_date = request.args.get("start", "").strip()
    end_date = request.args.get("end", "").strip()
    conditions = ["store_id = %s"]
    params = [current_store_id()]
    for value, operator, label in (
        (start_date, ">=", "Start date"),
        (end_date, "<=", "End date"),
    ):
        if value:
            try:
                date.fromisoformat(value)
            except ValueError:
                flash(f"{label} is invalid.", "error")
                if operator == ">=":
                    start_date = ""
                else:
                    end_date = ""
            else:
                conditions.append(f"DATE(created_at) {operator} %s")
                params.append(value)
    where = "WHERE " + " AND ".join(conditions) if conditions else ""
    cursor = get_db().cursor(dictionary=True)
    cursor.execute(
        f"""
        SELECT COUNT(*) AS transaction_count,
               COALESCE(SUM(total), 0) AS cash_sales,
               COALESCE(SUM(subtotal), 0) AS subtotal,
               COALESCE(SUM(discount_amount + coupon_discount), 0) AS discounts
        FROM sales {where}
        """,
        tuple(params),
    )
    summary = cursor.fetchone()
    item_conditions = [
        condition.replace("created_at", "s.created_at").replace("store_id", "s.store_id")
        for condition in conditions
    ]
    item_where = "WHERE " + " AND ".join(item_conditions) if item_conditions else ""
    cursor.execute(
        f"""
        SELECT si.product_name, si.unit, SUM(si.quantity) AS quantity_sold,
               SUM(si.line_total) AS revenue, COUNT(DISTINCT si.sale_id) AS transactions
        FROM sale_items si JOIN sales s ON s.id = si.sale_id AND s.store_id = si.store_id
        {item_where}
        GROUP BY si.product_name, si.unit ORDER BY quantity_sold DESC LIMIT 10
        """,
        tuple(params),
    )
    top_items = cursor.fetchall()
    cursor.close()
    return render_template(
        "reports.html",
        summary=summary,
        top_items=top_items,
        start_date=start_date,
        end_date=end_date,
    )


if __name__ == "__main__":
    app.run(
        debug=os.getenv("FLASK_DEBUG", "0") == "1",
        host=os.getenv("HOST", "127.0.0.1"),
        port=int(os.getenv("PORT", "5001")),
    )

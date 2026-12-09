import os
import re
import unittest
import uuid

import mysql.connector

os.environ.setdefault("SECRET_KEY", "shelfwise-integration-test-key-000000000000")

import app as shelfwise


class StoreIsolationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        test_database = os.getenv("SHELFWISE_TEST_DB_NAME", "")
        if not re.fullmatch(r"grocery_inventory_test_[a-zA-Z0-9_]+", test_database):
            raise RuntimeError(
                "Set SHELFWISE_TEST_DB_NAME to a disposable grocery_inventory_test_* database."
            )
        shelfwise.DB_CONFIG = dict(shelfwise.DB_CONFIG, database=test_database)
        shelfwise.app.config.update(TESTING=True)
        cls.test_database = test_database

    def setUp(self):
        self.marker = uuid.uuid4().hex[:12]
        self.owner_a = shelfwise.app.test_client()
        self.owner_b = shelfwise.app.test_client()
        self.register(self.owner_a, "owner_a")
        self.register(self.owner_b, "owner_b", submitted_role="Cashier")
        self.owner_a_id, self.store_a = self.account_and_store(self.owner_a_name)
        self.owner_b_id, self.store_b = self.account_and_store(self.owner_b_name)
        self.product_a = self.add_product(self.owner_a, self.store_a, "Owner A product", "ISO-100")
        self.product_b = self.add_product(self.owner_b, self.store_b, "Owner B product", "ISO-100")

    @property
    def owner_a_name(self):
        return "owner_a_" + self.marker

    @property
    def owner_b_name(self):
        return "owner_b_" + self.marker

    def connect_db(self):
        return mysql.connector.connect(**shelfwise.DB_CONFIG)

    def csrf(self, client, path):
        client.get(path)
        with client.session_transaction() as state:
            return state["csrf_token"]

    def register(self, client, label, submitted_role="Owner"):
        username = getattr(self, label + "_name")
        token = self.csrf(client, "/register")
        response = client.post(
            "/register",
            data={
                "csrf_token": token,
                "username": username,
                "password": "test-password-123",
                "role": submitted_role,
                "store_id": "1",
            },
        )
        self.assertEqual(response.status_code, 302)

    def account_and_store(self, username, expected_role="Owner"):
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute(
            "SELECT id, store_id, role FROM users WHERE username = %s",
            (username,),
        )
        user_id, store_id, role = cursor.fetchone()
        cursor.close()
        connection.close()
        self.assertEqual(role, expected_role)
        return user_id, store_id

    def add_product(self, client, store_id, name, barcode, category_id=""):
        response = client.post(
            "/products/new",
            data={
                "csrf_token": self.csrf(client, "/products/new"),
                "name": name + " " + self.marker,
                "barcode": barcode,
                "category_id": str(category_id),
                "price": "20.00",
                "cost": "12.00",
                "stock": "10",
                "reorder_level": "2",
                "unit": "Pieces",
            },
        )
        self.assertEqual(response.status_code, 302)
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute(
            "SELECT id FROM products WHERE store_id = %s AND name = %s",
            (store_id, name + " " + self.marker),
        )
        product_id = cursor.fetchone()[0]
        cursor.close()
        connection.close()
        return product_id

    def create_category(self, client, store_id, name, icon="📦"):
        response = client.post(
            "/products/categories",
            data={
                "csrf_token": self.csrf(client, "/products/categories"),
                "name": name,
                "icon": icon,
            },
        )
        self.assertEqual(response.status_code, 302)
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute(
            "SELECT id FROM product_categories WHERE store_id = %s AND name = %s",
            (store_id, name),
        )
        row = cursor.fetchone()
        cursor.close()
        connection.close()
        self.assertIsNotNone(row)
        return row[0]

    def open_drawer(self, client):
        return client.post(
            "/cash-management/open",
            data={
                "csrf_token": self.csrf(client, "/cash-management"),
                "opening_cash": "100.00",
            },
        )

    def create_sale(self, client, product_id, *, coupon_code="", extra=None):
        payload = {
            "items": [{"product_id": product_id, "quantity": "1"}],
            "cash_received": "100.00",
            "request_token": str(uuid.uuid4()),
        }
        if coupon_code:
            payload["coupon_code"] = coupon_code
        if extra:
            payload.update(extra)
        token = self.csrf(client, "/pos")
        return client.post(
            "/api/sales",
            json=payload,
            headers={"X-CSRFToken": token},
        )

    def test_owner_store_reads_writes_and_direct_ids_are_isolated(self):
        owner_a_products = self.owner_a.get("/products").get_data(as_text=True)
        owner_b_products = self.owner_b.get("/products").get_data(as_text=True)
        self.assertIn("Owner A product " + self.marker, owner_a_products)
        self.assertNotIn("Owner B product " + self.marker, owner_a_products)
        self.assertIn("Owner B product " + self.marker, owner_b_products)
        self.assertNotIn("Owner A product " + self.marker, owner_b_products)

        barcode_result = self.owner_b.get("/api/products/barcode/ISO-100")
        self.assertEqual(barcode_result.status_code, 200)
        self.assertEqual(barcode_result.json["name"], "Owner B product " + self.marker)
        self.assertEqual(
            self.owner_b.get(f"/products/{self.product_a}/edit").status_code,
            302,
        )
        self.owner_b.post(
            f"/products/{self.product_a}/archive",
            data={"csrf_token": self.csrf(self.owner_b, "/products")},
        )
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute(
            "SELECT is_active FROM products WHERE id = %s AND store_id = %s",
            (self.product_a, self.store_a),
        )
        self.assertEqual(cursor.fetchone()[0], 1)
        cursor.close()
        connection.close()

    def test_categories_and_catalog_filters_are_store_scoped(self):
        category_name = "Catalog " + self.marker
        category_a = self.create_category(self.owner_a, self.store_a, category_name, "🍪")
        category_b = self.create_category(self.owner_b, self.store_b, category_name, "🥤")
        self.assertNotEqual(category_a, category_b)
        empty_category = self.owner_a.get(
            f"/products?category_id={category_a}"
        ).get_data(as_text=True)
        self.assertIn("No products in this category yet.", empty_category)
        self.assertEqual(
            self.owner_b.get(f"/products?category_id={category_a}").status_code,
            404,
        )
        self.assertEqual(
            self.owner_b.get("/products/categories").status_code,
            200,
        )
        self.assertEqual(
            self.owner_b.post(
                f"/products/categories/{category_a}/update",
                data={
                    "csrf_token": self.csrf(self.owner_b, "/products/categories"),
                    "name": "Cross-store edit " + self.marker,
                    "icon": "📦",
                },
            ).status_code,
            302,
        )
        connection = self.connect_db()
        cursor = connection.cursor()
        with self.assertRaises(mysql.connector.IntegrityError):
            try:
                cursor.execute(
                    """
                    INSERT INTO products
                        (store_id, category_id, name, category, price, cost, stock, reorder_level, unit)
                    VALUES (%s, %s, 'Cross-store category', 'Cross-store category', 1, 0, 1, 0, 'Pieces')
                    """,
                    (self.store_b, category_a),
                )
                connection.commit()
            finally:
                connection.rollback()
                cursor.close()
                connection.close()

        for index in range(21):
            self.add_product(
                self.owner_a,
                self.store_a,
                f"Catalog item {index:02d}",
                f"CAT-{self.marker}-{index}",
                category_id=category_a,
            )
        connection = self.connect_db()
        cursor = connection.cursor()
        for index, price, stock in ((0, "5.00", "2"), (1, "6.00", "1")):
            cursor.execute(
                "UPDATE products SET price = %s, stock = %s "
                "WHERE store_id = %s AND name = %s",
                (
                    price,
                    stock,
                    self.store_a,
                    f"Catalog item {index:02d} {self.marker}",
                ),
            )
        connection.commit()
        cursor.close()
        connection.close()
        url = (
            f"/products?category_id={category_a}&q=Catalog%20item"
            "&sort=name_desc&per_page=10"
        )
        first_page = self.owner_a.get(url).get_data(as_text=True)
        self.assertIn("21 results", first_page)
        self.assertIn("Page 1 of 3", first_page)
        self.assertLess(first_page.index("Catalog item 20"), first_page.index("Catalog item 19"))
        self.assertIn(f"category_id={category_a}", first_page)
        ajax_page = self.owner_a.get(
            url,
            headers={"X-Requested-With": "XMLHttpRequest"},
        ).get_data(as_text=True)
        self.assertIn('class="category-dashboard"', ajax_page)
        self.assertNotIn('class="app-shell"', ajax_page)
        second_page = self.owner_a.get(
            url + "&page=2"
        ).get_data(as_text=True)
        self.assertIn("Page 2 of 3", second_page)
        self.assertIn("Catalog item 10", second_page)
        self.assertNotIn("Catalog item 20", second_page)
        price_sorted = self.owner_a.get(
            url.replace("name_desc", "price_asc")
        ).get_data(as_text=True)
        stock_sorted = self.owner_a.get(
            url.replace("name_desc", "stock_asc")
        ).get_data(as_text=True)
        self.assertLess(price_sorted.index("Catalog item 00"), price_sorted.index("Catalog item 01"))
        self.assertLess(stock_sorted.index("Catalog item 01"), stock_sorted.index("Catalog item 00"))

        invalid_assignment = self.owner_b.post(
            "/products/new",
            data={
                "csrf_token": self.csrf(self.owner_b, "/products/new"),
                "name": "Wrong category " + self.marker,
                "category_id": str(category_a),
                "price": "1.00",
                "cost": "0.00",
                "stock": "1",
                "reorder_level": "0",
                "unit": "Pieces",
            },
        )
        self.assertEqual(invalid_assignment.status_code, 200)
        self.assertIn("Choose a category belonging to your store.", invalid_assignment.get_data(as_text=True))

    def test_category_duplicates_and_delete_reassign_products(self):
        category_name = "Move Me " + self.marker
        category_id = self.create_category(self.owner_a, self.store_a, category_name)
        duplicate_response = self.owner_a.post(
            "/products/categories",
            data={
                "csrf_token": self.csrf(self.owner_a, "/products/categories"),
                "name": category_name.lower(),
                "icon": "📦",
            },
        )
        self.assertEqual(duplicate_response.status_code, 302)
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute(
            "SELECT COUNT(*) FROM product_categories WHERE store_id = %s AND name = %s",
            (self.store_a, category_name),
        )
        self.assertEqual(cursor.fetchone()[0], 1)
        cursor.close()
        connection.close()

        product_id = self.add_product(
            self.owner_a,
            self.store_a,
            "Move category product",
            "MOVE-" + self.marker,
            category_id=category_id,
        )
        renamed_category = "Renamed " + self.marker
        self.owner_a.post(
            f"/products/categories/{category_id}/update",
            data={
                "csrf_token": self.csrf(self.owner_a, "/products/categories"),
                "name": renamed_category,
                "icon": "🥫",
            },
        )
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute(
            "SELECT category FROM products WHERE id = %s AND store_id = %s",
            (product_id, self.store_a),
        )
        self.assertEqual(cursor.fetchone()[0], renamed_category)
        cursor.execute(
            "SELECT name, icon FROM product_categories WHERE id = %s AND store_id = %s",
            (category_id, self.store_a),
        )
        self.assertEqual(cursor.fetchone(), (renamed_category, "🥫"))
        cursor.close()
        connection.close()
        self.owner_a.post(
            f"/products/{product_id}/archive",
            data={"csrf_token": self.csrf(self.owner_a, "/products")},
        )
        target_category = self.create_category(
            self.owner_a, self.store_a, "Destination " + self.marker
        )
        delete_response = self.owner_a.post(
            f"/products/categories/{category_id}/delete",
            data={
                "csrf_token": self.csrf(self.owner_a, "/products/categories"),
                "target_category_id": str(target_category),
            },
        )
        self.assertEqual(delete_response.status_code, 302)
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute(
            "SELECT category_id, category, is_active FROM products "
            "WHERE id = %s AND store_id = %s",
            (product_id, self.store_a),
        )
        moved_product = cursor.fetchone()
        cursor.execute(
            "SELECT COUNT(*) FROM product_categories WHERE id = %s AND store_id = %s",
            (category_id, self.store_a),
        )
        self.assertEqual(cursor.fetchone()[0], 0)
        cursor.close()
        connection.close()
        self.assertEqual(moved_product, (target_category, "Destination " + self.marker, 0))

    def test_sales_coupons_and_drawers_are_store_scoped(self):
        self.open_drawer(self.owner_a)
        self.open_drawer(self.owner_b)

        coupon_code = "A" + self.marker.upper()
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute(
            """
            INSERT INTO coupons (store_id, code, discount_type, discount_value, created_by)
            VALUES (%s, %s, 'percent', 10, %s)
            """,
            (self.store_a, coupon_code, self.owner_a_id),
        )
        connection.commit()
        cursor.close()
        connection.close()

        token_b = self.csrf(self.owner_b, "/pos")
        coupon_check = self.owner_b.post(
            "/api/coupons/validate",
            json={"code": coupon_code, "eligible_amount": "20.00"},
            headers={"X-CSRFToken": token_b},
        )
        self.assertEqual(coupon_check.status_code, 400)

        sale_a_response = self.create_sale(
            self.owner_a, self.product_a, coupon_code=coupon_code
        )
        sale_b_response = self.create_sale(
            self.owner_b,
            self.product_b,
            extra={"store_id": self.store_a},
        )
        self.assertEqual(sale_a_response.status_code, 200, sale_a_response.get_data(as_text=True))
        self.assertEqual(sale_b_response.status_code, 200, sale_b_response.get_data(as_text=True))
        sale_a_id = sale_a_response.json["sale_id"]
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute(
            "SELECT store_id FROM sales WHERE id = %s",
            (sale_b_response.json["sale_id"],),
        )
        self.assertEqual(cursor.fetchone()[0], self.store_b)

        owner_b_sales = self.owner_b.get("/sales").get_data(as_text=True)
        self.assertNotIn("Owner A product " + self.marker, owner_b_sales)
        self.assertEqual(
            self.owner_b.get(f"/sales/{sale_a_id}/receipt").status_code,
            404,
        )
        self.assertNotIn(
            f"Session #{self.drawer_id(self.store_a)}",
            self.owner_b.get("/cash-management").get_data(as_text=True),
        )

        with self.assertRaises(mysql.connector.IntegrityError):
            try:
                cursor.execute(
                    "INSERT INTO sales (store_id, user_id) VALUES (%s, %s)",
                    (self.store_b, self.owner_a_id),
                )
                connection.commit()
            finally:
                connection.rollback()
                cursor.close()
                connection.close()

        with self.assertRaises(mysql.connector.IntegrityError):
            connection = self.connect_db()
            cursor = connection.cursor()
            try:
                cursor.execute(
                    """
                    INSERT INTO sale_items
                        (store_id, sale_id, product_id, product_name, quantity, unit, unit_price)
                    VALUES (%s, %s, %s, 'Cross-store item', 1, 'Pieces', 1.00)
                    """,
                    (self.store_a, sale_a_id, self.product_b),
                )
                connection.commit()
            finally:
                connection.rollback()
                cursor.close()
                connection.close()

    def test_staff_and_cashier_permissions_are_server_enforced(self):
        staff_name = "staff_a_" + self.marker
        cashier_name = "cashier_a_" + self.marker
        cashier_b_name = "cashier_b_" + self.marker
        owner_token = self.csrf(self.owner_a, "/users")
        for username, role in ((staff_name, "Staff"), (cashier_name, "Cashier")):
            response = self.owner_a.post(
                "/users",
                data={
                    "csrf_token": owner_token,
                    "username": username,
                    "password": "test-password-123",
                    "role": role,
                    "store_id": self.store_b,
                },
            )
            self.assertEqual(response.status_code, 302)
        owner_b_token = self.csrf(self.owner_b, "/users")
        response = self.owner_b.post(
            "/users",
            data={
                "csrf_token": owner_b_token,
                "username": cashier_b_name,
                "password": "test-password-123",
                "role": "Cashier",
                "store_id": self.store_a,
            },
        )
        self.assertEqual(response.status_code, 302)

        staff_client = self.login(staff_name)
        cashier_client = self.login(cashier_name)
        cashier_b_client = self.login(cashier_b_name)
        self.assertEqual(self.account_and_store(staff_name, expected_role="Staff")[1], self.store_a)
        self.assertIn(
            "Owner A product " + self.marker,
            staff_client.get("/products").get_data(as_text=True),
        )
        self.assertIn(
            'href="/products/new"',
            staff_client.get("/products").get_data(as_text=True),
        )
        self.assertNotIn(
            "Owner B product " + self.marker,
            cashier_client.get("/products").get_data(as_text=True),
        )
        self.assertNotIn(
            'href="/products/new"',
            cashier_client.get("/products").get_data(as_text=True),
        )
        self.assertEqual(staff_client.get("/products/new").status_code, 200)
        self.assertIn("Uncategorized", staff_client.get("/products/new").get_data(as_text=True))
        self.assertEqual(staff_client.get("/products/categories").status_code, 302)
        cashier_pos = cashier_client.get("/pos")
        self.assertEqual(cashier_pos.status_code, 200)
        self.assertIn('data-can-discount="0"', cashier_pos.get_data(as_text=True))
        self.assertIn('data-can-change-price="0"', cashier_pos.get_data(as_text=True))
        self.assertNotIn('id="toggle-save-product"', cashier_pos.get_data(as_text=True))
        cashier_b_products = cashier_b_client.get("/products").get_data(as_text=True)
        self.assertIn("Owner B product " + self.marker, cashier_b_products)
        self.assertNotIn("Owner A product " + self.marker, cashier_b_products)
        self.assertEqual(cashier_b_client.get("/pos").status_code, 200)
        self.assertEqual(cashier_client.get("/settings").status_code, 302)
        self.assertEqual(cashier_client.get("/users").status_code, 302)

        denied_product = cashier_client.post(
            "/api/products/manual",
            json={
                "name": "Unauthorized " + self.marker,
                "price": "1.00",
                "stock": "1",
            },
            headers={"X-CSRFToken": self.csrf(cashier_client, "/pos")},
        )
        self.assertEqual(denied_product.status_code, 403)

        self.open_drawer(staff_client)
        denied_discount = cashier_client.post(
            "/api/sales",
            json={
                "items": [{
                    "product_id": self.product_a,
                    "quantity": "1",
                    "item_discount": {"type": "percent", "value": "10"},
                }],
            },
            headers={"X-CSRFToken": self.csrf(cashier_client, "/pos")},
        )
        self.assertEqual(denied_discount.status_code, 403)

        denied_override = cashier_client.post(
            "/api/sales",
            json={
                "items": [{
                    "product_id": self.product_a,
                    "quantity": "1",
                    "unit_price": "1.00",
                }],
                "cash_received": "100.00",
                "request_token": str(uuid.uuid4()),
            },
            headers={"X-CSRFToken": self.csrf(cashier_client, "/pos")},
        )
        self.assertEqual(denied_override.status_code, 403)

        cashier_sale = self.create_sale(cashier_client, self.product_a)
        self.assertEqual(cashier_sale.status_code, 200, cashier_sale.get_data(as_text=True))
        denied_role_change = cashier_client.post(
            f"/users/{self.user_id(cashier_name)}/role",
            data={
                "csrf_token": self.csrf(cashier_client, "/pos"),
                "role": "Owner",
                "store_id": self.store_b,
            },
        )
        self.assertEqual(denied_role_change.status_code, 302)
        self.assertEqual(self.account_and_store(cashier_name, expected_role="Cashier")[1], self.store_a)

        owner_b_toggle = self.owner_b.post(
            f"/users/{self.user_id(staff_name)}/toggle",
            data={"csrf_token": self.csrf(self.owner_b, "/users")},
        )
        self.assertEqual(owner_b_toggle.status_code, 302)
        self.assertTrue(self.user_active(staff_name))

    def login(self, username):
        client = shelfwise.app.test_client()
        response = client.post(
            "/login",
            data={
                "csrf_token": self.csrf(client, "/login"),
                "username": username,
                "password": "test-password-123",
            },
        )
        self.assertEqual(response.status_code, 302)
        return client

    def drawer_id(self, store_id):
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute(
            "SELECT id FROM cash_drawer_sessions WHERE store_id = %s AND status = 'open'",
            (store_id,),
        )
        result = cursor.fetchone()
        cursor.close()
        connection.close()
        return result[0]

    def user_id(self, username):
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute("SELECT id FROM users WHERE username = %s", (username,))
        user_id = cursor.fetchone()[0]
        cursor.close()
        connection.close()
        return user_id

    def user_active(self, username):
        connection = self.connect_db()
        cursor = connection.cursor()
        cursor.execute("SELECT is_active FROM users WHERE username = %s", (username,))
        active = cursor.fetchone()[0]
        cursor.close()
        connection.close()
        return bool(active)


if __name__ == "__main__":
    unittest.main()

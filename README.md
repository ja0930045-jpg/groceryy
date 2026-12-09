# Cartwise grocery inventory

Cartwise is a local-first starter system for a small grocery shop. It uses Flask (Python) and the MySQL/MariaDB server included with XAMPP. It includes account registration/sign-in, product and barcode catalog, stock levels and reorder alerts, barcode checkout, sales history, best sellers, and slow-moving product summaries.

## Requirements

- Python 3.10 or newer
- XAMPP with MySQL/MariaDB running
- A USB barcode scanner configured as a keyboard scanner (it types the barcode and usually presses Enter)

## Set up the database

1. Start **Apache** and **MySQL** in the XAMPP Control Panel.
2. The `grocery_inventory` database and its tables have already been created on the current workspace's local MariaDB. For a fresh XAMPP installation, open `http://localhost/phpmyadmin`, choose **Import**, and import this project's `schema.sql` file.
3. For an older Cartwise database, make a verified backup and check which migrations have already been applied before running anything. Apply only missing migrations, in order: `migrations/001_optional_barcode_and_units.sql`, `migrations/002_cash_pos.sql`, `migrations/003_account_owned_stores.sql`, `migrations/004_shared_store_membership.sql`, `migrations/005_store_scoped_product_categories.sql`, then `migrations/006_account_branding_and_profiles.sql`. Migration 004 is guarded for the verified current database with exactly one existing Owner; it stops if accounts or historical ownership links are ambiguous. Migration 005 preserves existing product rows and category labels, including archived products, while adding store-scoped categories. Migration 006 preserves existing account data while adding account branding and profile fields. Do not assign uncertain records to a user or store. For databases with multiple existing accounts, review membership and ownership before adapting the migration. Never run a migration twice or apply it without a verified backup.

XAMPP commonly uses MySQL user `root` with an empty password by default. If your local setup differs, set `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` before starting the app.

## Run the website

From this project folder, open PowerShell:

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
py -m pip install -r requirements.txt
$env:SECRET_KEY = py -c "import secrets; print(secrets.token_urlsafe(48))"
py app.py
```

Open `http://127.0.0.1:5001` and create an account. Each registration creates an Owner and a private store. Owners can create Staff accounts (product and checkout access) and Cashier accounts (checkout access) for that store. Business records are scoped to the store in server queries and protected by store-consistent database relationships. If port 5001 is also in use, choose another port by setting `$env:PORT = "5002"` before running the app. If PowerShell blocks activation, run `.\.venv\Scripts\python.exe -m pip install -r requirements.txt` and `.\.venv\Scripts\python.exe app.py` instead.

Use the **Dark/Light** button in the top bar to switch appearance. Cartwise remembers the choice in that browser.


The Products catalog groups products into store-specific categories, supports combined search, sorting, and server-side pagination, and lets Owners manage categories. Staff can use their store's categories but cannot manage them. Existing category names are preserved during migration; categories cannot be deleted while products remain assigned unless those products are moved to another category first.

Use **Help Center** in the top bar to search step-by-step guides. Small information buttons beside controls explain what each feature does. **Start Guided Tour** gives a focused, step-by-step walkthrough of Overview, Checkout, Products, Inventory, and Sales & history; Owners also get separate steps for store settings and staff accounts. The highlighted control stays clear while the rest of the page remains visible. The tour can be skipped or restarted, and completion is remembered in the current browser for that user.

If your XAMPP MySQL root account has a password, set it for this PowerShell session before running:

```powershell
$env:DB_PASSWORD = "your-local-mysql-password"
```

## Product registration and stock units

The Add Product form supports optional barcodes, existing categories and creating a category, decimal stock amounts, and units (Pieces, Packs, Boxes, Bottles, Cans, kg, g, L, and mL). Its **Scan** button can read a barcode with an available camera and fills the field; it does not register a product or claim a code is in the catalog. Selling price and cost are in Philippine pesos; estimated profit is calculated in the browser and is not stored separately. Duplicate barcodes are checked in the form and are still protected by the database's unique constraint.

Products with no barcode can be added to a sale using the product-name search on Checkout. Stock quantities, checkout quantities, low-stock alerts, and sale history use the product's selected unit. Once a product has sales, its unit is locked so historical quantities cannot become misleading.

## Cash-only checkout

The redesigned Checkout page supports barcode and camera lookup, product search, temporary no-barcode items, weighed manual items, cart quantities, coupons, cash tender/change, receipts, and an auditable cash drawer session. Only the Owner can apply manual discounts or override a registered product's price; this is enforced on the server as well as in the interface. The server recalculates totals, rechecks coupon limits and stock, and updates inventory only after a successful database transaction. A request token prevents a retried checkout from creating a second sale.

Before checkout, use the drawer-status prompt on the Checkout page to open a cash drawer session. Sales accept physical Philippine Peso cash only. Staff and Cashiers can check out items and open or close drawer sessions. The Owner manages coupons, reports, refunds and adjustments, staff accounts, and receipt details. Refund records affect drawer reconciliation but do not modify product inventory.

## Barcode checkout

On the Checkout page, choose **Scan with camera** and allow camera access. Cartwise prefers the rear camera on phones, requests a high-resolution stream, and lets you choose between available cameras. A zoom slider appears when the camera supports zoom. The scanner reads a barcode and looks up the matching active product. If the code is not yet in the catalog, use **Add this barcode to products** to open a prefilled product form in a new tab. Scanning and decoding happen in your browser; the camera video is not uploaded. The ZXing browser decoder is loaded from unpkg, so an internet connection is needed to load it.

Camera access requires a secure browser context: `http://127.0.0.1:5001` works on the same laptop, but other devices need to visit the website over HTTPS. For local network use, set `$env:HOST = "0.0.0.0"` before starting Flask so other devices can reach the laptop, then serve it through HTTPS with a certificate trusted by those devices. Do not expose the Flask development server directly to the internet. Modern Chrome, Edge, Firefox, and Safari support camera access; the browser will ask permission.

If the preview works but a barcode is not detected, center one barcode so the entire set of bars is visible, keep the camera steady, and use bright light without glare. Move the item a little farther away if a laptop webcam cannot focus close up. If the barcode is read but no item is added, make sure that exact barcode is saved on an active product.

USB scanners also work without a special driver: click the barcode input, scan an item's barcode, and the scanner sends its digits as keyboard input. Cartwise looks up the barcode, adds the product to the sale, and deducts stock only after **Complete sale** succeeds. Test any scanner with a barcode saved on a product first.

## Current scope and production notes

- Each Owner has an isolated store in the same configured database. Staff and Cashier memberships are assigned by the Owner and cannot be changed through submitted user or store IDs. This local-first app does not include purchasing workflows, supplier records, expiry/lot tracking, or cloud sync. Camera access requires a secure browser context; actual scanning depends on the device camera, browser permissions, lighting, and barcode quality.
- Keep regular database backups. This app is a startup-project foundation, not a production-hardened hosted service. Before exposing it to the internet, configure a strong random secret key, HTTPS (including `SESSION_COOKIE_SECURE=1`), account recovery and access controls, deployment-grade error handling, and a production WSGI server.
- Currency values are stored as decimal numbers and shown in Philippine pesos.
#   g r o c e r y  
 #   g r o c e r y  
 
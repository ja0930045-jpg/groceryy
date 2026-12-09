CREATE DATABASE IF NOT EXISTS grocery_inventory
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE grocery_inventory;

CREATE TABLE IF NOT EXISTS users (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    store_id BIGINT UNSIGNED NOT NULL,
    username VARCHAR(32) NOT NULL UNIQUE,
    email VARCHAR(160) NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL DEFAULT '',
    profile_image_path VARCHAR(255) NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('Owner', 'Staff', 'Cashier') NOT NULL DEFAULT 'Owner',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_users_id_store (id, store_id),
    INDEX idx_users_store_role_active (store_id, role, is_active)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stores (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    owner_user_id BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_stores_owner (owner_user_id),
    INDEX idx_stores_owner_store (owner_user_id, id),
    CONSTRAINT fk_stores_owner_store FOREIGN KEY (owner_user_id, id) REFERENCES users(id, store_id)
) ENGINE=InnoDB;

ALTER TABLE users
    ADD CONSTRAINT fk_users_store_entity FOREIGN KEY (store_id) REFERENCES stores(id);

CREATE TABLE IF NOT EXISTS product_categories (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    store_id BIGINT UNSIGNED NOT NULL,
    name VARCHAR(100) NOT NULL,
    icon VARCHAR(32) NOT NULL DEFAULT '📦',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_product_categories_store FOREIGN KEY (store_id) REFERENCES stores(id),
    UNIQUE KEY uq_product_categories_store_name (store_id, name),
    UNIQUE KEY uq_product_categories_id_store (id, store_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    store_id BIGINT UNSIGNED NOT NULL,
    category_id BIGINT UNSIGNED NOT NULL,
    name VARCHAR(160) NOT NULL,
    barcode VARCHAR(64) NULL DEFAULT NULL,
    category VARCHAR(100) NOT NULL DEFAULT '',
    description VARCHAR(255) NULL,
    price DECIMAL(12,2) NOT NULL DEFAULT 0,
    cost DECIMAL(12,2) NOT NULL DEFAULT 0,
    stock DECIMAL(12,3) NOT NULL DEFAULT 0,
    reorder_level DECIMAL(12,3) NOT NULL DEFAULT 0,
    unit VARCHAR(24) NOT NULL DEFAULT 'Pieces',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_products_store FOREIGN KEY (store_id) REFERENCES stores(id),
    CONSTRAINT fk_products_category_store FOREIGN KEY (category_id, store_id) REFERENCES product_categories(id, store_id),
    UNIQUE KEY uq_products_store_barcode (store_id, barcode),
    UNIQUE KEY uq_products_id_store (id, store_id),
    INDEX idx_products_category_store_active (category_id, store_id, is_active),
    INDEX idx_products_store_active_name (store_id, is_active, name),
    INDEX idx_products_barcode_active (store_id, barcode, is_active)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS coupons (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    store_id BIGINT UNSIGNED NOT NULL,
    code VARCHAR(64) NOT NULL,
    discount_type ENUM('percent', 'fixed') NOT NULL,
    discount_value DECIMAL(12,2) NOT NULL,
    min_purchase DECIMAL(12,2) NOT NULL DEFAULT 0,
    max_discount DECIMAL(12,2) NULL,
    max_uses INT UNSIGNED NOT NULL DEFAULT 1,
    used_count INT UNSIGNED NOT NULL DEFAULT 0,
    expires_at DATETIME NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_by BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_coupons_store FOREIGN KEY (store_id) REFERENCES stores(id),
    CONSTRAINT fk_coupons_creator_store FOREIGN KEY (created_by, store_id) REFERENCES users(id, store_id),
    UNIQUE KEY uq_coupons_store_code (store_id, code),
    UNIQUE KEY uq_coupons_id_store (id, store_id),
    INDEX idx_coupons_creator_store (created_by, store_id),
    INDEX idx_coupons_store_active_expiry (store_id, is_active, expires_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS cash_drawer_sessions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    store_id BIGINT UNSIGNED NOT NULL,
    opened_by BIGINT UNSIGNED NOT NULL,
    closed_by BIGINT UNSIGNED NULL,
    opening_cash DECIMAL(12,2) NOT NULL,
    expected_cash DECIMAL(12,2) NULL,
    actual_cash DECIMAL(12,2) NULL,
    cash_difference DECIMAL(12,2) NULL,
    status ENUM('open', 'closed') NOT NULL DEFAULT 'open',
    open_guard TINYINT UNSIGNED NULL DEFAULT 1,
    opened_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMP NULL,
    CONSTRAINT fk_drawer_store FOREIGN KEY (store_id) REFERENCES stores(id),
    CONSTRAINT fk_drawer_opener_store FOREIGN KEY (opened_by, store_id) REFERENCES users(id, store_id),
    CONSTRAINT fk_drawer_closer_store FOREIGN KEY (closed_by, store_id) REFERENCES users(id, store_id),
    UNIQUE KEY uq_drawer_open_store (store_id, open_guard),
    UNIQUE KEY uq_drawer_id_store (id, store_id),
    INDEX idx_drawer_opened_by_store (opened_by, store_id),
    INDEX idx_drawer_closed_by_store (closed_by, store_id),
    INDEX idx_drawer_store_status_time (store_id, status, opened_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS store_settings (
    store_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    store_name VARCHAR(120) NOT NULL DEFAULT 'Cartwise Grocery',
    store_address VARCHAR(255) NOT NULL DEFAULT '',
    store_tagline VARCHAR(255) NOT NULL DEFAULT '',
    logo_path VARCHAR(255) NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_store_settings_store FOREIGN KEY (store_id) REFERENCES stores(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sales (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    store_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    total DECIMAL(12,2) NOT NULL DEFAULT 0,
    subtotal DECIMAL(12,2) NOT NULL DEFAULT 0,
    discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
    coupon_discount DECIMAL(12,2) NOT NULL DEFAULT 0,
    coupon_id BIGINT UNSIGNED NULL,
    coupon_code VARCHAR(64) NULL,
    cash_received DECIMAL(12,2) NOT NULL DEFAULT 0,
    change_due DECIMAL(12,2) NOT NULL DEFAULT 0,
    payment_method ENUM('Cash') NOT NULL DEFAULT 'Cash',
    drawer_session_id BIGINT UNSIGNED NULL,
    request_token VARCHAR(64) NULL,
    discount_details TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_sales_store FOREIGN KEY (store_id) REFERENCES stores(id),
    CONSTRAINT fk_sales_user_store FOREIGN KEY (user_id, store_id) REFERENCES users(id, store_id),
    CONSTRAINT fk_sales_coupon_store FOREIGN KEY (coupon_id, store_id) REFERENCES coupons(id, store_id),
    CONSTRAINT fk_sales_drawer_store FOREIGN KEY (drawer_session_id, store_id) REFERENCES cash_drawer_sessions(id, store_id),
    UNIQUE KEY uq_sales_store_request_token (store_id, request_token),
    UNIQUE KEY uq_sales_id_store (id, store_id),
    INDEX idx_sales_user_store (user_id, store_id),
    INDEX idx_sales_coupon_store (coupon_id, store_id),
    INDEX idx_sales_drawer_reference (drawer_session_id, store_id),
    INDEX idx_sales_store_drawer_session (store_id, drawer_session_id),
    INDEX idx_sales_store_created_at (store_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sale_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    store_id BIGINT UNSIGNED NOT NULL,
    sale_id BIGINT UNSIGNED NOT NULL,
    product_id BIGINT UNSIGNED NULL,
    product_name VARCHAR(160) NOT NULL,
    barcode VARCHAR(64) NULL DEFAULT NULL,
    quantity DECIMAL(12,3) NOT NULL,
    unit VARCHAR(24) NOT NULL DEFAULT 'Pieces',
    unit_price DECIMAL(12,2) NOT NULL,
    unit_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
    category VARCHAR(100) NULL,
    description VARCHAR(255) NULL,
    is_inventory_item TINYINT(1) NOT NULL DEFAULT 1,
    price_override TINYINT(1) NOT NULL DEFAULT 0,
    discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
    line_total DECIMAL(12,2) NOT NULL DEFAULT 0,
    CONSTRAINT fk_sale_items_store FOREIGN KEY (store_id) REFERENCES stores(id),
    CONSTRAINT fk_sale_items_sale_store FOREIGN KEY (sale_id, store_id) REFERENCES sales(id, store_id) ON DELETE CASCADE,
    CONSTRAINT fk_sale_items_product_store FOREIGN KEY (product_id, store_id) REFERENCES products(id, store_id),
    INDEX idx_sale_items_sale_store (sale_id, store_id),
    INDEX idx_sale_items_product_store (product_id, store_id),
    INDEX idx_sale_items_barcode (barcode)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS cash_drawer_adjustments (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    store_id BIGINT UNSIGNED NOT NULL,
    drawer_session_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    sale_id BIGINT UNSIGNED NULL,
    adjustment_type ENUM('refund', 'adjustment') NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    note VARCHAR(255) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_adjustment_store FOREIGN KEY (store_id) REFERENCES stores(id),
    CONSTRAINT fk_adjustment_drawer_store FOREIGN KEY (drawer_session_id, store_id) REFERENCES cash_drawer_sessions(id, store_id),
    CONSTRAINT fk_adjustment_user_store FOREIGN KEY (user_id, store_id) REFERENCES users(id, store_id),
    CONSTRAINT fk_adjustment_sale_store FOREIGN KEY (sale_id, store_id) REFERENCES sales(id, store_id),
    INDEX idx_adjustment_drawer_store (drawer_session_id, store_id),
    INDEX idx_adjustment_user_store (user_id, store_id),
    INDEX idx_adjustment_sale_store (sale_id, store_id),
    INDEX idx_adjustment_store_drawer_type (store_id, drawer_session_id, adjustment_type)
) ENGINE=InnoDB;

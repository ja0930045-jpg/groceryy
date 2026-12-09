-- Additive cash-only POS migration. Existing users, products, and sales are preserved.
-- Run once against the existing grocery_inventory database after migration 001.

ALTER TABLE users
    ADD COLUMN role ENUM('Cashier', 'Manager', 'Owner') NOT NULL DEFAULT 'Cashier',
    ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1;

UPDATE users SET role = 'Owner';

ALTER TABLE products ADD COLUMN description VARCHAR(255) NULL AFTER category;

CREATE TABLE IF NOT EXISTS coupons (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(64) NOT NULL UNIQUE,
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
    CONSTRAINT fk_coupons_user FOREIGN KEY (created_by) REFERENCES users(id),
    INDEX idx_coupons_active_expiry (is_active, expires_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS cash_drawer_sessions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    opened_by BIGINT UNSIGNED NOT NULL,
    closed_by BIGINT UNSIGNED NULL,
    opening_cash DECIMAL(12,2) NOT NULL,
    expected_cash DECIMAL(12,2) NULL,
    actual_cash DECIMAL(12,2) NULL,
    cash_difference DECIMAL(12,2) NULL,
    status ENUM('open', 'closed') NOT NULL DEFAULT 'open',
    open_guard TINYINT UNSIGNED NULL DEFAULT 1 UNIQUE,
    opened_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMP NULL,
    CONSTRAINT fk_drawer_opened_by FOREIGN KEY (opened_by) REFERENCES users(id),
    CONSTRAINT fk_drawer_closed_by FOREIGN KEY (closed_by) REFERENCES users(id),
    INDEX idx_drawer_status_time (status, opened_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS store_settings (
    id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    store_name VARCHAR(120) NOT NULL DEFAULT 'Cartwise Grocery',
    store_address VARCHAR(255) NOT NULL DEFAULT '',
    cashier_discounts_enabled TINYINT(1) NOT NULL DEFAULT 1,
    cashier_price_overrides_enabled TINYINT(1) NOT NULL DEFAULT 1,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT IGNORE INTO store_settings (id) VALUES (1);

ALTER TABLE sales
    ADD COLUMN subtotal DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER total,
    ADD COLUMN discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER subtotal,
    ADD COLUMN coupon_discount DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER discount_amount,
    ADD COLUMN coupon_id BIGINT UNSIGNED NULL AFTER coupon_discount,
    ADD COLUMN coupon_code VARCHAR(64) NULL AFTER coupon_id,
    ADD COLUMN cash_received DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER coupon_code,
    ADD COLUMN change_due DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER cash_received,
    ADD COLUMN payment_method ENUM('Cash') NOT NULL DEFAULT 'Cash' AFTER change_due,
    ADD COLUMN drawer_session_id BIGINT UNSIGNED NULL AFTER payment_method,
    ADD COLUMN request_token VARCHAR(64) NULL AFTER drawer_session_id,
    ADD COLUMN discount_details TEXT NULL AFTER request_token,
    ADD UNIQUE KEY uq_sales_request_token (request_token),
    ADD INDEX idx_sales_drawer_session (drawer_session_id),
    ADD CONSTRAINT fk_sales_coupon FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE SET NULL,
    ADD CONSTRAINT fk_sales_drawer FOREIGN KEY (drawer_session_id) REFERENCES cash_drawer_sessions(id) ON DELETE SET NULL;

UPDATE sales SET subtotal = total, cash_received = total, change_due = 0;

ALTER TABLE sale_items
    ADD COLUMN category VARCHAR(100) NULL AFTER unit_cost,
    ADD COLUMN description VARCHAR(255) NULL AFTER unit_cost,
    ADD COLUMN is_inventory_item TINYINT(1) NOT NULL DEFAULT 1 AFTER description,
    ADD COLUMN price_override TINYINT(1) NOT NULL DEFAULT 0 AFTER is_inventory_item,
    ADD COLUMN discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER price_override,
    ADD COLUMN line_total DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER discount_amount;

UPDATE sale_items SET line_total = ROUND(quantity * unit_price, 2);

CREATE TABLE IF NOT EXISTS cash_drawer_adjustments (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    drawer_session_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    sale_id BIGINT UNSIGNED NULL,
    adjustment_type ENUM('refund', 'adjustment') NOT NULL,
    amount DECIMAL(12,2) NOT NULL,
    note VARCHAR(255) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_adjustment_drawer FOREIGN KEY (drawer_session_id) REFERENCES cash_drawer_sessions(id),
    CONSTRAINT fk_adjustment_user FOREIGN KEY (user_id) REFERENCES users(id),
    CONSTRAINT fk_adjustment_sale FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE SET NULL,
    INDEX idx_adjustment_drawer_type (drawer_session_id, adjustment_type)
) ENGINE=InnoDB;

-- Migrate the shared local store into one isolated store per account.
-- Existing business records stay with the earliest account; other accounts
-- receive a separate empty store. Back up the database before running once.
-- Run after migrations 001 and 002.

USE grocery_inventory;

SET @legacy_store_id = (SELECT MIN(id) FROM users);

UPDATE users SET role = 'Owner';
ALTER TABLE users
    MODIFY COLUMN role ENUM('Owner') NOT NULL DEFAULT 'Owner';

ALTER TABLE products
    ADD COLUMN store_id BIGINT UNSIGNED NULL AFTER id;
UPDATE products SET store_id = @legacy_store_id;
ALTER TABLE products
    DROP INDEX barcode,
    DROP INDEX idx_products_barcode_active,
    MODIFY COLUMN store_id BIGINT UNSIGNED NOT NULL,
    ADD UNIQUE KEY uq_products_store_barcode (store_id, barcode),
    ADD INDEX idx_products_store_active_name (store_id, is_active, name),
    ADD INDEX idx_products_barcode_active (store_id, barcode, is_active),
    ADD CONSTRAINT fk_products_store FOREIGN KEY (store_id) REFERENCES users(id);

ALTER TABLE coupons
    ADD COLUMN store_id BIGINT UNSIGNED NULL AFTER id;
UPDATE coupons SET store_id = @legacy_store_id;
ALTER TABLE coupons
    DROP INDEX code,
    MODIFY COLUMN store_id BIGINT UNSIGNED NOT NULL,
    ADD UNIQUE KEY uq_coupons_store_code (store_id, code),
    ADD INDEX idx_coupons_store_active_expiry (store_id, is_active, expires_at),
    ADD CONSTRAINT fk_coupons_store FOREIGN KEY (store_id) REFERENCES users(id);

ALTER TABLE cash_drawer_sessions
    ADD COLUMN store_id BIGINT UNSIGNED NULL AFTER id;
UPDATE cash_drawer_sessions SET store_id = @legacy_store_id;
ALTER TABLE cash_drawer_sessions
    DROP INDEX open_guard,
    MODIFY COLUMN store_id BIGINT UNSIGNED NOT NULL,
    ADD UNIQUE KEY uq_drawer_open_store (store_id, open_guard),
    ADD INDEX idx_drawer_store_status_time (store_id, status, opened_at),
    ADD CONSTRAINT fk_drawer_store FOREIGN KEY (store_id) REFERENCES users(id);

ALTER TABLE sales
    ADD COLUMN store_id BIGINT UNSIGNED NULL AFTER id;
UPDATE sales SET store_id = @legacy_store_id;
ALTER TABLE sales
    DROP INDEX uq_sales_request_token,
    MODIFY COLUMN store_id BIGINT UNSIGNED NOT NULL,
    ADD UNIQUE KEY uq_sales_store_request_token (store_id, request_token),
    ADD INDEX idx_sales_store_drawer_session (store_id, drawer_session_id),
    ADD INDEX idx_sales_store_created_at (store_id, created_at),
    ADD CONSTRAINT fk_sales_store FOREIGN KEY (store_id) REFERENCES users(id);

ALTER TABLE cash_drawer_adjustments
    ADD COLUMN store_id BIGINT UNSIGNED NULL AFTER id;
UPDATE cash_drawer_adjustments SET store_id = @legacy_store_id;
ALTER TABLE cash_drawer_adjustments
    MODIFY COLUMN store_id BIGINT UNSIGNED NOT NULL,
    ADD INDEX idx_adjustment_store_drawer_type (store_id, drawer_session_id, adjustment_type),
    ADD CONSTRAINT fk_adjustment_store FOREIGN KEY (store_id) REFERENCES users(id);

UPDATE store_settings SET id = @legacy_store_id;
ALTER TABLE store_settings
    CHANGE COLUMN id store_id BIGINT UNSIGNED NOT NULL,
    DROP COLUMN cashier_discounts_enabled,
    DROP COLUMN cashier_price_overrides_enabled,
    ADD CONSTRAINT fk_store_settings_owner FOREIGN KEY (store_id) REFERENCES users(id);

INSERT IGNORE INTO store_settings (store_id)
SELECT id FROM users;

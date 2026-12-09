-- Add explicit store membership and tenant-consistent foreign keys.
-- This migration is tailored to the verified current database, which has one
-- Owner. It stops before changing business data if accounts or ownership links
-- are ambiguous; map those records manually before adapting this migration.
-- Back up the database and apply only after migrations 001-003.

USE grocery_inventory;

DELIMITER //
DROP PROCEDURE IF EXISTS shelfwise_assert_legacy_membership//
CREATE PROCEDURE shelfwise_assert_legacy_membership()
BEGIN
    DECLARE account_count INT DEFAULT 0;
    DECLARE owner_count INT DEFAULT 0;
    DECLARE legacy_user_id BIGINT UNSIGNED DEFAULT 0;
    DECLARE mismatch_count BIGINT DEFAULT 0;

    SELECT COUNT(*), COALESCE(MIN(id), 0), SUM(role = 'Owner')
      INTO account_count, legacy_user_id, owner_count
      FROM users;

    IF account_count <> 1 OR owner_count <> 1 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Migration 004 requires exactly one existing Owner; review account/store membership manually.';
    END IF;

    SELECT COUNT(*) INTO mismatch_count
      FROM products
      WHERE store_id <> legacy_user_id;
    IF mismatch_count > 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Products have ambiguous store ownership; review them manually before migration 004.';
    END IF;

    SELECT COUNT(*) INTO mismatch_count
      FROM sales
      WHERE store_id <> legacy_user_id OR user_id <> legacy_user_id;
    IF mismatch_count > 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Sales have ambiguous store or user ownership; review them manually before migration 004.';
    END IF;

    SELECT COUNT(*) INTO mismatch_count
      FROM coupons
      WHERE store_id <> legacy_user_id OR created_by <> legacy_user_id;
    IF mismatch_count > 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Coupons have ambiguous store or creator ownership; review them manually before migration 004.';
    END IF;

    SELECT COUNT(*) INTO mismatch_count
      FROM cash_drawer_sessions
      WHERE store_id <> legacy_user_id
         OR opened_by <> legacy_user_id
         OR (closed_by IS NOT NULL AND closed_by <> legacy_user_id);
    IF mismatch_count > 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Drawer sessions have ambiguous ownership; review them manually before migration 004.';
    END IF;

    SELECT COUNT(*) INTO mismatch_count
      FROM cash_drawer_adjustments
      WHERE store_id <> legacy_user_id OR user_id <> legacy_user_id;
    IF mismatch_count > 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cash adjustments have ambiguous ownership; review them manually before migration 004.';
    END IF;

    SELECT COUNT(*) INTO mismatch_count
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      LEFT JOIN products p ON p.id = si.product_id
      WHERE s.store_id <> legacy_user_id
         OR (si.product_id IS NOT NULL AND (p.id IS NULL OR p.store_id <> s.store_id));
    IF mismatch_count > 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Sale items link records across stores; review them manually before migration 004.';
    END IF;
END//
DELIMITER ;

CALL shelfwise_assert_legacy_membership();
DROP PROCEDURE shelfwise_assert_legacy_membership;

ALTER TABLE users
    ADD COLUMN store_id BIGINT UNSIGNED NULL AFTER id,
    ADD UNIQUE KEY uq_users_id_store (id, store_id);

CREATE TABLE stores (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    owner_user_id BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_stores_owner (owner_user_id),
    INDEX idx_stores_owner_store (owner_user_id, id),
    CONSTRAINT fk_stores_owner_store
        FOREIGN KEY (owner_user_id, id) REFERENCES users(id, store_id)
) ENGINE=InnoDB;

INSERT INTO stores (id, owner_user_id)
SELECT id, NULL FROM users;

UPDATE users SET store_id = id;
UPDATE stores SET owner_user_id = id;

ALTER TABLE users
    MODIFY COLUMN store_id BIGINT UNSIGNED NOT NULL,
    MODIFY COLUMN role ENUM('Owner', 'Staff', 'Cashier') NOT NULL DEFAULT 'Owner',
    ADD INDEX idx_users_store_role_active (store_id, role, is_active),
    ADD CONSTRAINT fk_users_store_entity FOREIGN KEY (store_id) REFERENCES stores(id);

ALTER TABLE products
    DROP FOREIGN KEY fk_products_store,
    ADD UNIQUE KEY uq_products_id_store (id, store_id),
    ADD CONSTRAINT fk_products_store_entity FOREIGN KEY (store_id) REFERENCES stores(id);

ALTER TABLE coupons
    DROP FOREIGN KEY fk_coupons_store,
    DROP FOREIGN KEY fk_coupons_user,
    ADD UNIQUE KEY uq_coupons_id_store (id, store_id),
    ADD INDEX idx_coupons_creator_store (created_by, store_id),
    ADD CONSTRAINT fk_coupons_store_entity FOREIGN KEY (store_id) REFERENCES stores(id),
    ADD CONSTRAINT fk_coupons_creator_store
        FOREIGN KEY (created_by, store_id) REFERENCES users(id, store_id);

ALTER TABLE cash_drawer_sessions
    DROP FOREIGN KEY fk_drawer_store,
    DROP FOREIGN KEY fk_drawer_opened_by,
    DROP FOREIGN KEY fk_drawer_closed_by,
    ADD UNIQUE KEY uq_drawer_id_store (id, store_id),
    ADD INDEX idx_drawer_opened_by_store (opened_by, store_id),
    ADD INDEX idx_drawer_closed_by_store (closed_by, store_id),
    ADD CONSTRAINT fk_drawer_store_entity FOREIGN KEY (store_id) REFERENCES stores(id),
    ADD CONSTRAINT fk_drawer_opener_store FOREIGN KEY (opened_by, store_id) REFERENCES users(id, store_id),
    ADD CONSTRAINT fk_drawer_closer_store FOREIGN KEY (closed_by, store_id) REFERENCES users(id, store_id);

ALTER TABLE store_settings
    DROP FOREIGN KEY fk_store_settings_owner,
    ADD CONSTRAINT fk_store_settings_store FOREIGN KEY (store_id) REFERENCES stores(id);

ALTER TABLE sales
    DROP FOREIGN KEY fk_sales_store,
    DROP FOREIGN KEY fk_sales_user,
    DROP FOREIGN KEY fk_sales_coupon,
    DROP FOREIGN KEY fk_sales_drawer,
    ADD UNIQUE KEY uq_sales_id_store (id, store_id),
    ADD INDEX idx_sales_user_store (user_id, store_id),
    ADD INDEX idx_sales_coupon_store (coupon_id, store_id),
    ADD INDEX idx_sales_drawer_reference (drawer_session_id, store_id),
    ADD CONSTRAINT fk_sales_store_entity FOREIGN KEY (store_id) REFERENCES stores(id),
    ADD CONSTRAINT fk_sales_user_store FOREIGN KEY (user_id, store_id) REFERENCES users(id, store_id),
    ADD CONSTRAINT fk_sales_coupon_store FOREIGN KEY (coupon_id, store_id) REFERENCES coupons(id, store_id),
    ADD CONSTRAINT fk_sales_drawer_store
        FOREIGN KEY (drawer_session_id, store_id) REFERENCES cash_drawer_sessions(id, store_id);

ALTER TABLE sale_items
    ADD COLUMN store_id BIGINT UNSIGNED NULL AFTER id;

UPDATE sale_items si
JOIN sales s ON s.id = si.sale_id
SET si.store_id = s.store_id;

ALTER TABLE sale_items
    DROP FOREIGN KEY fk_sale_items_sale,
    DROP FOREIGN KEY fk_sale_items_product,
    MODIFY COLUMN store_id BIGINT UNSIGNED NOT NULL,
    ADD INDEX idx_sale_items_sale_store (sale_id, store_id),
    ADD INDEX idx_sale_items_product_store (product_id, store_id),
    ADD CONSTRAINT fk_sale_items_store_entity FOREIGN KEY (store_id) REFERENCES stores(id),
    ADD CONSTRAINT fk_sale_items_sale_store
        FOREIGN KEY (sale_id, store_id) REFERENCES sales(id, store_id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_sale_items_product_store
        FOREIGN KEY (product_id, store_id) REFERENCES products(id, store_id);

ALTER TABLE cash_drawer_adjustments
    DROP FOREIGN KEY fk_adjustment_store,
    DROP FOREIGN KEY fk_adjustment_drawer,
    DROP FOREIGN KEY fk_adjustment_user,
    DROP FOREIGN KEY fk_adjustment_sale,
    ADD INDEX idx_adjustment_drawer_store (drawer_session_id, store_id),
    ADD INDEX idx_adjustment_user_store (user_id, store_id),
    ADD INDEX idx_adjustment_sale_store (sale_id, store_id),
    ADD CONSTRAINT fk_adjustment_store_entity FOREIGN KEY (store_id) REFERENCES stores(id),
    ADD CONSTRAINT fk_adjustment_drawer_store
        FOREIGN KEY (drawer_session_id, store_id) REFERENCES cash_drawer_sessions(id, store_id),
    ADD CONSTRAINT fk_adjustment_user_store
        FOREIGN KEY (user_id, store_id) REFERENCES users(id, store_id),
    ADD CONSTRAINT fk_adjustment_sale_store
        FOREIGN KEY (sale_id, store_id) REFERENCES sales(id, store_id);

INSERT IGNORE INTO store_settings (store_id)
SELECT id FROM stores;

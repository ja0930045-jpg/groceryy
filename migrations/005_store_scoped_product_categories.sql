-- Normalize product categories while preserving every existing category label.
-- Back up the database and apply once after migrations 001-004.
USE grocery_inventory;

CREATE TABLE product_categories (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    store_id BIGINT UNSIGNED NOT NULL,
    name VARCHAR(100) NOT NULL,
    icon VARCHAR(32) NOT NULL DEFAULT '📦',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_product_categories_store FOREIGN KEY (store_id) REFERENCES stores(id),
    UNIQUE KEY uq_product_categories_store_name (store_id, name),
    UNIQUE KEY uq_product_categories_id_store (id, store_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO product_categories (store_id, name, icon)
SELECT s.id, defaults.name, defaults.icon
FROM stores AS s
CROSS JOIN (
    SELECT 'Food & Snacks' AS name, '🍪' AS icon
    UNION ALL SELECT 'Beverages', '🥤'
    UNION ALL SELECT 'Fruits & Vegetables', '🥕'
    UNION ALL SELECT 'Meat & Seafood', '🍗'
    UNION ALL SELECT 'Dairy & Eggs', '🥛'
    UNION ALL SELECT 'Pantry & Staples', '🥫'
    UNION ALL SELECT 'Personal Care', '🧴'
    UNION ALL SELECT 'Household', '🧹'
    UNION ALL SELECT 'Frozen Foods', '❄️'
    UNION ALL SELECT 'Others', '📦'
    UNION ALL SELECT 'Uncategorized', '🏷️'
) AS defaults;

INSERT INTO product_categories (store_id, name, icon)
SELECT DISTINCT
    p.store_id,
    CASE
        WHEN TRIM(COALESCE(p.category, '')) = '' THEN 'Uncategorized'
        ELSE TRIM(p.category)
    END,
    '📦'
FROM products AS p
LEFT JOIN product_categories AS existing
    ON existing.store_id = p.store_id
    AND existing.name = CASE
        WHEN TRIM(COALESCE(p.category, '')) = '' THEN 'Uncategorized'
        ELSE TRIM(p.category)
    END
WHERE existing.id IS NULL;

ALTER TABLE products
    ADD COLUMN category_id BIGINT UNSIGNED NULL AFTER store_id;

UPDATE products AS p
JOIN product_categories AS c
    ON c.store_id = p.store_id
    AND c.name = CASE
        WHEN TRIM(COALESCE(p.category, '')) = '' THEN 'Uncategorized'
        ELSE TRIM(p.category)
    END
SET p.category_id = c.id,
    p.category = c.name;

ALTER TABLE products
    MODIFY COLUMN category_id BIGINT UNSIGNED NOT NULL,
    ADD INDEX idx_products_category_store_active (category_id, store_id, is_active),
    ADD CONSTRAINT fk_products_category_store
        FOREIGN KEY (category_id, store_id)
        REFERENCES product_categories(id, store_id);

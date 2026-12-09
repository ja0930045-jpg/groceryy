USE grocery_inventory;

ALTER TABLE products
    MODIFY COLUMN barcode VARCHAR(64) NULL DEFAULT NULL,
    ADD COLUMN unit VARCHAR(24) NOT NULL DEFAULT 'Pieces' AFTER reorder_level;

ALTER TABLE sale_items
    MODIFY COLUMN barcode VARCHAR(64) NULL DEFAULT NULL,
    ADD COLUMN unit VARCHAR(24) NOT NULL DEFAULT 'Pieces' AFTER quantity;

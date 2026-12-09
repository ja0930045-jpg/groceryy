-- Add per-account shop branding and personal profile fields without removing existing data.
USE grocery_inventory;

ALTER TABLE users
    ADD COLUMN email VARCHAR(160) NULL UNIQUE AFTER username,
    ADD COLUMN full_name VARCHAR(120) NOT NULL DEFAULT '' AFTER email,
    ADD COLUMN profile_image_path VARCHAR(255) NULL AFTER full_name;

ALTER TABLE store_settings
    ADD COLUMN store_tagline VARCHAR(255) NOT NULL DEFAULT '' AFTER store_address,
    ADD COLUMN logo_path VARCHAR(255) NULL AFTER store_tagline;

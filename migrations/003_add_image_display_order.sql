-- Safe migration: add display_order column to listing_images and lost_found_images
USE sirkula_db;

SET @db_name = DATABASE();

SET @col_li = (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'listing_images' AND COLUMN_NAME = 'display_order'
);
SET @sql_li = IF(
  @col_li = 0,
  'ALTER TABLE listing_images ADD COLUMN display_order INT NOT NULL DEFAULT 0 AFTER image_url',
  'SELECT "listing_images.display_order already exists" AS info'
);
PREPARE stmt_li FROM @sql_li;
EXECUTE stmt_li;
DEALLOCATE PREPARE stmt_li;

SET @col_lfi = (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'lost_found_images' AND COLUMN_NAME = 'display_order'
);
SET @sql_lfi = IF(
  @col_lfi = 0,
  'ALTER TABLE lost_found_images ADD COLUMN display_order INT NOT NULL DEFAULT 0 AFTER image_url',
  'SELECT "lost_found_images.display_order already exists" AS info'
);
PREPARE stmt_lfi FROM @sql_lfi;
EXECUTE stmt_lfi;
DEALLOCATE PREPARE stmt_lfi;

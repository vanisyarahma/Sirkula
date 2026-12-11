-- Safe migration for existing sirkula_db.users table (MySQL 8.0+ / MariaDB 10.0+)
-- Adds address, profile_photo, and updated_at columns without deleting existing user rows.

USE sirkula_db;

SET @db_name = DATABASE();

SET @col_address = (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'address'
);
SET @sql_address = IF(
  @col_address = 0,
  'ALTER TABLE users ADD COLUMN address VARCHAR(255) NULL AFTER phone',
  'SELECT "Column address already exists" AS info'
);
PREPARE stmt_addr FROM @sql_address;
EXECUTE stmt_addr;
DEALLOCATE PREPARE stmt_addr;

SET @col_photo = (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'profile_photo'
);
SET @sql_photo = IF(
  @col_photo = 0,
  'ALTER TABLE users ADD COLUMN profile_photo VARCHAR(500) NULL AFTER address',
  'SELECT "Column profile_photo already exists" AS info'
);
PREPARE stmt_photo FROM @sql_photo;
EXECUTE stmt_photo;
DEALLOCATE PREPARE stmt_photo;

SET @col_updated = (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = @db_name AND TABLE_NAME = 'users' AND COLUMN_NAME = 'updated_at'
);
SET @sql_updated = IF(
  @col_updated = 0,
  'ALTER TABLE users ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at',
  'SELECT "Column updated_at already exists" AS info'
);
PREPARE stmt_upd FROM @sql_updated;
EXECUTE stmt_upd;
DEALLOCATE PREPARE stmt_upd;

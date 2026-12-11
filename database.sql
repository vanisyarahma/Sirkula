-- =====================================================================
-- Sirkula Database Schema (10 Tables) & Seed Data
-- Database: sirkula_db
-- =====================================================================

CREATE DATABASE IF NOT EXISTS sirkula_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE sirkula_db;

SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS item_claims;
DROP TABLE IF EXISTS lost_found_images;
DROP TABLE IF EXISTS lost_found_reports;
DROP TABLE IF EXISTS handovers;
DROP TABLE IF EXISTS donation_requests;
DROP TABLE IF EXISTS listing_images;
DROP TABLE IF EXISTS donation_listings;
DROP TABLE IF EXISTS locations;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS users;

SET FOREIGN_KEY_CHECKS = 1;

-- 1. users
CREATE TABLE users (
  user_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  phone VARCHAR(30) NULL,
  address VARCHAR(255) NULL,
  profile_photo VARCHAR(500) NULL,
  role VARCHAR(30) NOT NULL DEFAULT 'USER',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. categories
CREATE TABLE categories (
  category_id INT AUTO_INCREMENT PRIMARY KEY,
  category_name VARCHAR(120) NOT NULL,
  category_type ENUM('DONATION', 'LOST_FOUND') NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. locations
CREATE TABLE locations (
  location_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  address VARCHAR(255) NOT NULL,
  city VARCHAR(100) NOT NULL DEFAULT 'Bekasi',
  district VARCHAR(100) NULL,
  latitude DECIMAL(10, 7) NULL,
  longitude DECIMAL(10, 7) NULL,
  CONSTRAINT fk_locations_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. donation_listings
CREATE TABLE donation_listings (
  listing_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  category_id INT NOT NULL,
  location_id INT NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  item_condition ENUM('BARU', 'LAYAK_PAKAI_90', 'LAYAK_PAKAI_80') NOT NULL DEFAULT 'LAYAK_PAKAI_90',
  quantity INT NOT NULL DEFAULT 1,
  status ENUM('AVAILABLE', 'RESERVED', 'COMPLETED') NOT NULL DEFAULT 'AVAILABLE',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_donations_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_donations_category FOREIGN KEY (category_id) REFERENCES categories(category_id),
  CONSTRAINT fk_donations_location FOREIGN KEY (location_id) REFERENCES locations(location_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. listing_images
CREATE TABLE listing_images (
  image_id INT AUTO_INCREMENT PRIMARY KEY,
  listing_id INT NOT NULL,
  image_url VARCHAR(500) NOT NULL,
  display_order INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_listing_images_listing FOREIGN KEY (listing_id) REFERENCES donation_listings(listing_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. donation_requests
CREATE TABLE donation_requests (
  request_id INT AUTO_INCREMENT PRIMARY KEY,
  listing_id INT NOT NULL,
  requester_id INT NOT NULL,
  quantity_requested INT NOT NULL DEFAULT 1,
  message TEXT NULL,
  request_status ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_requests_listing FOREIGN KEY (listing_id) REFERENCES donation_listings(listing_id) ON DELETE CASCADE,
  CONSTRAINT fk_requests_user FOREIGN KEY (requester_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. handovers
CREATE TABLE handovers (
  handover_id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL UNIQUE,
  handover_date DATETIME NULL,
  handover_status ENUM('SCHEDULED', 'COMPLETED') NOT NULL DEFAULT 'SCHEDULED',
  notes TEXT NULL,
  CONSTRAINT fk_handovers_request FOREIGN KEY (request_id) REFERENCES donation_requests(request_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. lost_found_reports
CREATE TABLE lost_found_reports (
  report_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  category_id INT NOT NULL,
  location_id INT NOT NULL,
  report_type ENUM('LOST', 'FOUND') NOT NULL,
  item_name VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  incident_date DATE NOT NULL,
  status ENUM('OPEN', 'CLAIMED', 'RESOLVED') NOT NULL DEFAULT 'OPEN',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_lf_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_lf_category FOREIGN KEY (category_id) REFERENCES categories(category_id),
  CONSTRAINT fk_lf_location FOREIGN KEY (location_id) REFERENCES locations(location_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. lost_found_images
CREATE TABLE lost_found_images (
  image_id INT AUTO_INCREMENT PRIMARY KEY,
  report_id INT NOT NULL,
  image_url VARCHAR(500) NOT NULL,
  display_order INT NOT NULL DEFAULT 0,
  CONSTRAINT fk_lf_images_report FOREIGN KEY (report_id) REFERENCES lost_found_reports(report_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. item_claims
CREATE TABLE item_claims (
  claim_id INT AUTO_INCREMENT PRIMARY KEY,
  report_id INT NOT NULL,
  claimant_id INT NOT NULL,
  claim_description TEXT NOT NULL,
  claim_status ENUM('PENDING', 'VERIFIED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_claims_report FOREIGN KEY (report_id) REFERENCES lost_found_reports(report_id) ON DELETE CASCADE,
  CONSTRAINT fk_claims_user FOREIGN KEY (claimant_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. notifications
CREATE TABLE notifications (
  notification_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  type VARCHAR(50) NOT NULL,
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  link_url VARCHAR(255) NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  INDEX idx_notifications_user_read (user_id, is_read, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. chat_conversations
CREATE TABLE chat_conversations (
  conversation_id INT AUTO_INCREMENT PRIMARY KEY,
  context_type ENUM('DONATION', 'LOST_FOUND') NOT NULL,
  context_id INT NOT NULL,
  owner_id INT NOT NULL,
  participant_id INT NOT NULL,
  last_message_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_chat_owner FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_participant FOREIGN KEY (participant_id) REFERENCES users(user_id) ON DELETE CASCADE,
  UNIQUE KEY uq_chat_context_pair (context_type, context_id, owner_id, participant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. chat_messages
CREATE TABLE chat_messages (
  message_id INT AUTO_INCREMENT PRIMARY KEY,
  conversation_id INT NOT NULL,
  sender_id INT NOT NULL,
  message_text TEXT NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  read_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_chat_msg_conv FOREIGN KEY (conversation_id) REFERENCES chat_conversations(conversation_id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_msg_sender FOREIGN KEY (sender_id) REFERENCES users(user_id) ON DELETE CASCADE,
  INDEX idx_chat_msg_conv_created (conversation_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- =====================================================================
-- Seed Data
-- Password semua akun demo: password123
-- =====================================================================

INSERT INTO users (user_id, name, email, password, phone, role) VALUES
  (1, 'Vani Rahma', 'vani@sirkula.id', '$2a$10$1zkkLJh/CHWcP9Bhqyd.L.b3AHhtKcOSaq3LzVi2pgdgkX3apsCRO', '0812-8490-2311', 'USER'),
  (2, 'Rina Kusuma', 'rina@sirkula.id', '$2a$10$1zkkLJh/CHWcP9Bhqyd.L.b3AHhtKcOSaq3LzVi2pgdgkX3apsCRO', '0813-2201-4455', 'USER'),
  (3, 'Budi Santoso', 'budi@sirkula.id', '$2a$10$1zkkLJh/CHWcP9Bhqyd.L.b3AHhtKcOSaq3LzVi2pgdgkX3apsCRO', '0856-7788-9900', 'USER'),
  (4, 'Dimas Pratama', 'dimas@sirkula.id', '$2a$10$1zkkLJh/CHWcP9Bhqyd.L.b3AHhtKcOSaq3LzVi2pgdgkX3apsCRO', '0878-1122-3344', 'USER');

INSERT INTO categories (category_id, category_name, category_type) VALUES
  (1, 'Buku & Perlengkapan Belajar', 'DONATION'),
  (2, 'Pakaian & Tas', 'DONATION'),
  (3, 'Elektronik & Aksesoris', 'DONATION'),
  (4, 'Perlengkapan Rumah Tangga', 'DONATION'),
  (5, 'Dompet & Kartu', 'LOST_FOUND'),
  (6, 'Kunci & Kendaraan', 'LOST_FOUND'),
  (7, 'Elektronik & HP', 'LOST_FOUND'),
  (8, 'Tas & Barang Pribadi', 'LOST_FOUND');

INSERT INTO locations (location_id, user_id, address, city, district, latitude, longitude) VALUES
  (1, 2, 'Jl. Niaga Raya No. 18, Cikarang Baru', 'Bekasi', 'Cikarang Baru', -6.2889000, 107.1704000),
  (2, 1, 'Perum Jababeka II, Blok C4', 'Bekasi', 'Cikarang Utara', -6.2921000, 107.1568000),
  (3, 3, 'Taman Gedung B, Kampus Cikarang', 'Bekasi', 'Cikarang', -6.2852000, 107.1719000),
  (4, 4, 'Area Parkir Timur, Mall Lippo Cikarang', 'Bekasi', 'Cikarang Selatan', -6.3291000, 107.1312000),
  (5, 1, 'Selasar Pintu Utara, Stasiun Cikarang', 'Bekasi', 'Cikarang Utara', -6.2554000, 107.1452000),
  (6, 2, 'Perpustakaan Daerah Kab. Bekasi', 'Bekasi', 'Cikarang Pusat', -6.3645000, 107.1723000);

INSERT INTO donation_listings (listing_id, user_id, category_id, location_id, title, description, item_condition, quantity, status) VALUES
  (1, 2, 1, 1, 'Buku Algoritma Pemrograman & Tas Ransel Laptop', 'Buku teks Algoritma & Struktur Data edisi terbaru bersama tas ransel laptop 15 inci kondisi baru belum pernah dipakai. Cocok untuk mahasiswa atau pelajar.', 'BARU', 2, 'AVAILABLE'),
  (2, 1, 2, 2, 'Paket Pakaian Anak & Buku Pelajaran SD', 'Satu paket pakaian anak usia 7-9 tahun yang sudah dicuci bersih dan disetrika, ditambah beberapa buku latihan soal sekolah dasar.', 'LAYAK_PAKAI_90', 1, 'AVAILABLE'),
  (3, 1, 3, 2, 'Lampu Meja Belajar LED Lipat', 'Lampu meja belajar USB rechargeable dengan 3 tingkat kecerahan. Masih berfungsi sangat baik untuk menunjang aktivitas belajar.', 'LAYAK_PAKAI_90', 1, 'AVAILABLE');

INSERT INTO listing_images (listing_id, image_url) VALUES
  (1, '/images/donation-books.svg'),
  (2, '/images/donation-clothes.svg'),
  (3, '/images/donation-books.svg');

INSERT INTO lost_found_reports (report_id, user_id, category_id, location_id, report_type, item_name, description, incident_date, status) VALUES
  (1, 3, 8, 3, 'FOUND', 'Ditemukan Tas Ransel Hitam di Area Kampus', 'Tas ransel kanvas warna hitam ditemukan di bangku taman dekat Gedung B pada sore hari. Berisi perlengkapan alat tulis dan beberapa dokumen.', '2026-12-09', 'OPEN'),
  (2, 4, 5, 4, 'LOST', 'Hilang Dompet Kulit Cokelat Berisi KTP & STNK', 'Dompet kulit warna cokelat tua terjatuh di sekitar area parkir timur. Mohon bantuannya jika menemukan karena berisi kartu identitas penting.', '2026-12-08', 'OPEN'),
  (3, 1, 6, 5, 'FOUND', 'Ditemukan Kunci Motor & Gantungan Tali Hijau', 'Satu set kunci motor dengan gantungan tali anyaman berwarna hijau ditemukan di dekat selasar pintu utara Stasiun Cikarang.', '2026-12-08', 'CLAIMED'),
  (4, 2, 7, 6, 'LOST', 'Hilang Earbuds Putih di Ruang Baca Perpustakaan', 'Case earbuds warna putih tertinggal di meja baca lantai 2 Perpustakaan Daerah Kab. Bekasi.', '2026-12-07', 'OPEN');

INSERT INTO lost_found_images (report_id, image_url) VALUES
  (1, '/images/lostfound-bag.svg'),
  (2, '/images/lostfound-wallet.svg'),
  (3, '/images/lostfound-bag.svg'),
  (4, '/images/lostfound-wallet.svg');

-- Sample request & claim so dashboard Vani (user_id=1) langsung aktif
INSERT INTO donation_requests (request_id, listing_id, requester_id, quantity_requested, message, request_status) VALUES
  (1, 2, 4, 1, 'Halo Kak Vani, saya ingin mengajukan paket pakaian anak ini untuk adik saya di rumah. Bisa diambil sore ini?', 'PENDING'),
  (2, 1, 1, 1, 'Halo Kak Rina, saya mahasiswa semester awal dan sangat membutuhkan buku serta tas laptop ini.', 'APPROVED');

INSERT INTO handovers (handover_id, request_id, handover_date, handover_status, notes) VALUES
  (1, 2, '2026-12-11 16:00:00', 'SCHEDULED', 'Silakan ambil di pos satpam Jl. Niaga Raya No. 18.');

INSERT INTO item_claims (claim_id, report_id, claimant_id, claim_description, claim_status) VALUES
  (1, 3, 3, 'Kunci motor Honda Beat dengan gantungan tali hijau bertuliskan inisial B.S. (Kontak WA: 0856-7788-9900)', 'PENDING');

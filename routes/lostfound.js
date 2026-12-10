const express = require('express');
const pool = require('../config/db');
const { authenticateToken, optionalAuth } = require('../middleware/auth');
const upload = require('../middleware/upload');

const router = express.Router();

// GET /api/lost-found - daftar laporan barang hilang & ditemukan
router.get('/', async (req, res) => {
  try {
    const { search, type, category, status } = req.query;

    let sql = `
      SELECT
        r.report_id,
        r.user_id,
        r.category_id,
        r.location_id,
        r.report_type,
        r.item_name,
        r.description,
        r.incident_date,
        r.status,
        r.created_at,
        u.name AS reporter_name,
        c.category_name,
        l.address,
        l.city,
        l.district,
        (
          SELECT lfi.image_url
          FROM lost_found_images lfi
          WHERE lfi.report_id = r.report_id
          ORDER BY lfi.image_id ASC
          LIMIT 1
        ) AS image_url
      FROM lost_found_reports r
      JOIN users u ON r.user_id = u.user_id
      JOIN categories c ON r.category_id = c.category_id
      JOIN locations l ON r.location_id = l.location_id
      WHERE 1=1
    `;
    const params = [];

    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      sql += ` AND (r.item_name LIKE ? OR r.description LIKE ? OR l.address LIKE ? OR l.city LIKE ? OR l.district LIKE ?)`;
      params.push(term, term, term, term, term);
    }

    if (type && ['LOST', 'FOUND'].includes(type.toUpperCase())) {
      sql += ` AND r.report_type = ?`;
      params.push(type.toUpperCase());
    }

    if (category && category !== 'all') {
      if (!Number.isNaN(Number(category))) {
        sql += ` AND r.category_id = ?`;
        params.push(Number(category));
      } else {
        sql += ` AND LOWER(c.category_name) LIKE ?`;
        params.push(`%${category.toLowerCase()}%`);
      }
    }

    if (status && status !== 'all') {
      sql += ` AND r.status = ?`;
      params.push(status.toUpperCase());
    } else if (!status) {
      sql += ` AND r.status != 'RESOLVED'`;
    }

    sql += ` ORDER BY r.created_at DESC`;

    const [rows] = await pool.query(sql, params);
    return res.json({
      success: true,
      data: rows,
    });
  } catch (err) {
    console.error('Get lost-found error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat daftar laporan Lost & Found.',
    });
  }
});

// GET /api/lost-found/:id - detail laporan Lost & Found
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const reportId = Number(req.params.id);
    if (!reportId) {
      return res.status(400).json({ success: false, message: 'ID laporan tidak valid.' });
    }

    const [rows] = await pool.query(
      `
      SELECT
        r.report_id,
        r.user_id,
        r.category_id,
        r.location_id,
        r.report_type,
        r.item_name,
        r.description,
        r.incident_date,
        r.status,
        r.created_at,
        u.name AS reporter_name,
        u.phone AS reporter_phone,
        c.category_name,
        l.address,
        l.city,
        l.district,
        l.latitude,
        l.longitude,
        (SELECT COUNT(*) FROM lost_found_reports lr WHERE lr.user_id = u.user_id AND lr.status = 'RESOLVED') AS reporter_resolved_count
      FROM lost_found_reports r
      JOIN users u ON r.user_id = u.user_id
      JOIN categories c ON r.category_id = c.category_id
      JOIN locations l ON r.location_id = l.location_id
      WHERE r.report_id = ?
      `,
      [reportId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Laporan tidak ditemukan.' });
    }

    const report = rows[0];
    const [images] = await pool.query(
      'SELECT image_id, image_url FROM lost_found_images WHERE report_id = ? ORDER BY image_id ASC',
      [reportId]
    );

    let myClaim = null;
    if (req.user) {
      const [claimRows] = await pool.query(
        `
        SELECT claim_id, claim_description, claim_status, created_at
        FROM item_claims
        WHERE report_id = ? AND claimant_id = ?
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [reportId, req.user.user_id]
      );
      if (claimRows.length > 0) {
        myClaim = claimRows[0];
      }
    }

    return res.json({
      success: true,
      data: {
        ...report,
        images,
        my_claim: myClaim,
      },
    });
  } catch (err) {
    console.error('Get lost-found detail error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat detail laporan Lost & Found.',
    });
  }
});

// POST /api/lost-found - buat laporan barang hilang / ditemukan (wajib login + upload foto)
router.post('/', authenticateToken, upload.array('images', 4), async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const {
      report_type,
      item_name,
      description,
      category_id,
      incident_date,
      address,
      city,
      district,
    } = req.body;

    const safeType = report_type && ['LOST', 'FOUND'].includes(report_type.toUpperCase())
      ? report_type.toUpperCase()
      : 'FOUND';

    if (!item_name || !description || !category_id || !address) {
      return res.status(400).json({
        success: false,
        message: 'Nama barang, deskripsi, kategori, dan lokasi wajib diisi.',
      });
    }

    await conn.beginTransaction();

    const [locResult] = await conn.query(
      'INSERT INTO locations (user_id, address, city, district) VALUES (?, ?, ?, ?)',
      [
        req.user.user_id,
        String(address).trim(),
        city ? String(city).trim() : 'Bekasi',
        district ? String(district).trim() : 'Cikarang',
      ]
    );

    const safeIncidentDate = incident_date || new Date().toISOString().slice(0, 10);

    const [reportResult] = await conn.query(
      `INSERT INTO lost_found_reports
        (user_id, category_id, location_id, report_type, item_name, description, incident_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
      [
        req.user.user_id,
        Number(category_id),
        locResult.insertId,
        safeType,
        String(item_name).trim(),
        String(description).trim(),
        safeIncidentDate,
      ]
    );

    const reportId = reportResult.insertId;
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        await conn.query(
          'INSERT INTO lost_found_images (report_id, image_url) VALUES (?, ?)',
          [reportId, `/uploads/${file.filename}`]
        );
      }
    }

    await conn.commit();
    return res.status(201).json({
      success: true,
      message: 'Laporan Lost & Found berhasil dipublikasikan!',
      data: { report_id: reportId },
    });
  } catch (err) {
    await conn.rollback();
    console.error('Create lost-found error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal mempublikasikan laporan Lost & Found.',
    });
  } finally {
    conn.release();
  }
});

// POST /api/lost-found/:id/claim - ajukan klaim kepemilikan / info penemuan
router.post('/:id/claim', authenticateToken, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const reportId = Number(req.params.id);
    const { claim_description, contact_phone } = req.body;

    if (!reportId || !claim_description || !claim_description.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Ciri-ciri khusus atau keterangan bukti wajib diisi.',
      });
    }

    const [reports] = await conn.query(
      'SELECT report_id, user_id, status FROM lost_found_reports WHERE report_id = ?',
      [reportId]
    );

    if (reports.length === 0) {
      return res.status(404).json({ success: false, message: 'Laporan tidak ditemukan.' });
    }

    const report = reports[0];
    if (report.user_id === req.user.user_id) {
      return res.status(400).json({
        success: false,
        message: 'Anda tidak dapat mengajukan klaim pada laporan milik sendiri.',
      });
    }

    if (report.status === 'RESOLVED') {
      return res.status(400).json({
        success: false,
        message: 'Laporan ini sudah selesai diverifikasi.',
      });
    }

    const fullDesc = contact_phone
      ? `${String(claim_description).trim()} (Kontak WA: ${String(contact_phone).trim()})`
      : String(claim_description).trim();

    await conn.beginTransaction();

    const [claimRes] = await conn.query(
      `INSERT INTO item_claims (report_id, claimant_id, claim_description, claim_status)
       VALUES (?, ?, ?, 'PENDING')`,
      [reportId, req.user.user_id, fullDesc]
    );

    if (report.status === 'OPEN') {
      await conn.query("UPDATE lost_found_reports SET status = 'CLAIMED' WHERE report_id = ?", [
        reportId,
      ]);
    }

    await conn.commit();
    return res.status(201).json({
      success: true,
      message: 'Klaim verifikasi berhasil dikirim! Pelapor akan memeriksa kecocokan ciri-ciri barang.',
      data: { claim_id: claimRes.insertId },
    });
  } catch (err) {
    await conn.rollback();
    console.error('Create claim error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal mengirim pengajuan klaim.',
    });
  } finally {
    conn.release();
  }
});

// PATCH /api/lost-found/:id - edit laporan Lost & Found oleh pemilik
router.patch('/:id', authenticateToken, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const reportId = Number(req.params.id);
    const { item_name, description, report_type, incident_date, category_id, address, district, city, status } = req.body;

    const [rows] = await conn.query(
      'SELECT report_id, user_id, location_id FROM lost_found_reports WHERE report_id = ?',
      [reportId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Laporan tidak ditemukan.' });
    }
    if (rows[0].user_id !== req.user.user_id) {
      return res.status(403).json({ success: false, message: 'Anda tidak memiliki izin mengubah laporan ini.' });
    }

    const validTypes = ['LOST', 'FOUND'];
    const validStatuses = ['OPEN', 'CLAIMED', 'RESOLVED'];

    await conn.beginTransaction();

    await conn.query(
      `UPDATE lost_found_reports
       SET item_name = COALESCE(?, item_name),
           description = COALESCE(?, description),
           report_type = COALESCE(?, report_type),
           incident_date = COALESCE(?, incident_date),
           category_id = COALESCE(?, category_id),
           status = COALESCE(?, status)
       WHERE report_id = ?`,
      [
        item_name ? String(item_name).trim() : null,
        description ? String(description).trim() : null,
        validTypes.includes(report_type) ? report_type : null,
        incident_date || null,
        category_id ? Number(category_id) : null,
        validStatuses.includes(status) ? status : null,
        reportId,
      ]
    );

    if (address || district || city) {
      await conn.query(
        `UPDATE locations
         SET address = COALESCE(?, address),
             district = COALESCE(?, district),
             city = COALESCE(?, city)
         WHERE location_id = ?`,
        [
          address ? String(address).trim() : null,
          district ? String(district).trim() : null,
          city ? String(city).trim() : null,
          rows[0].location_id,
        ]
      );
    }

    await conn.commit();
    return res.json({ success: true, message: 'Laporan Lost & Found berhasil diperbarui!' });
  } catch (err) {
    await conn.rollback();
    console.error('Update lost-found error:', err);
    return res.status(500).json({ success: false, message: 'Gagal memperbarui laporan.' });
  } finally {
    conn.release();
  }
});

// PATCH /api/lost-found/claims/:claimId - verifikasi atau tolak klaim
router.patch('/claims/:claimId', authenticateToken, async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const claimId = Number(req.params.claimId);
    const { status } = req.body;

    if (!['VERIFIED', 'REJECTED'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Status harus VERIFIED atau REJECTED.',
      });
    }

    const [rows] = await conn.query(
      `
      SELECT ic.claim_id, ic.report_id, lr.user_id AS owner_id
      FROM item_claims ic
      JOIN lost_found_reports lr ON ic.report_id = lr.report_id
      WHERE ic.claim_id = ?
      `,
      [claimId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Data klaim tidak ditemukan.' });
    }

    const claimRow = rows[0];
    if (claimRow.owner_id !== req.user.user_id) {
      return res.status(403).json({
        success: false,
        message: 'Anda tidak memiliki izin untuk memverifikasi klaim ini.',
      });
    }

    await conn.beginTransaction();

    await conn.query('UPDATE item_claims SET claim_status = ? WHERE claim_id = ?', [
      status,
      claimId,
    ]);

    if (status === 'VERIFIED') {
      await conn.query("UPDATE lost_found_reports SET status = 'RESOLVED' WHERE report_id = ?", [
        claimRow.report_id,
      ]);
    } else {
      const [otherPending] = await conn.query(
        "SELECT claim_id FROM item_claims WHERE report_id = ? AND claim_status IN ('PENDING', 'VERIFIED')",
        [claimRow.report_id]
      );
      if (otherPending.length === 0) {
        await conn.query("UPDATE lost_found_reports SET status = 'OPEN' WHERE report_id = ?", [
          claimRow.report_id,
        ]);
      }
    }

    await conn.commit();
    return res.json({
      success: true,
      message:
        status === 'VERIFIED'
          ? 'Klaim berhasil diverifikasi dan laporan ditandai selesai!'
          : 'Klaim telah ditolak.',
    });
  } catch (err) {
    await conn.rollback();
    console.error('Verify claim error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memproses verifikasi klaim.',
    });
  } finally {
    conn.release();
  }
});

module.exports = router;

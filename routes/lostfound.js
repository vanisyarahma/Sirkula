const fs = require('fs');
const express = require('express');
const pool = require('../config/db');
const { authenticateToken, optionalAuth } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { createNotification } = require('../utils/notifications');

const { verifyImageMagicBytes, deleteUploadedFile } = upload;
const router = express.Router();

async function fetchPublicLostFoundCard(reportId) {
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
      c.category_name,
      l.address,
      l.city,
      l.district,
      (
        SELECT lfi.image_url
        FROM lost_found_images lfi
        WHERE lfi.report_id = r.report_id
        ORDER BY lfi.display_order ASC, lfi.image_id ASC
        LIMIT 1
      ) AS image_url
    FROM lost_found_reports r
    JOIN users u ON r.user_id = u.user_id
    JOIN categories c ON r.category_id = c.category_id
    JOIN locations l ON r.location_id = l.location_id
    WHERE r.report_id = ?
    `,
    [reportId]
  );
  return rows[0] || null;
}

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
          ORDER BY lfi.display_order ASC, lfi.image_id ASC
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
      'SELECT image_id, image_url, display_order FROM lost_found_images WHERE report_id = ? ORDER BY display_order ASC, image_id ASC',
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
      for (let i = 0; i < req.files.length; i += 1) {
        const file = req.files[i];
        await conn.query(
          'INSERT INTO lost_found_images (report_id, image_url, display_order) VALUES (?, ?, ?)',
          [reportId, `/uploads/${file.filename}`, i]
        );
      }
    }

    await conn.commit();

    const io = req.app.get('io');
    if (io) {
      const card = await fetchPublicLostFoundCard(reportId);
      if (card) {
        io.to('feed').emit('post:created', { context_type: 'LOST_FOUND', post: card });
      }
    }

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
      'SELECT report_id, user_id, item_name, report_type, status FROM lost_found_reports WHERE report_id = ?',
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

    const [dupClaims] = await conn.query(
      `SELECT claim_id FROM item_claims
       WHERE report_id = ? AND claimant_id = ? AND claim_status = 'PENDING'`,
      [reportId, req.user.user_id]
    );
    if (dupClaims.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Anda sudah memiliki klaim yang sedang menunggu verifikasi.',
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

    await createNotification(conn, req.app.get('io'), {
      userId: report.user_id,
      type: 'LOST_FOUND_CLAIM',
      title: report.report_type === 'FOUND' ? 'Klaim Kepemilikan Masuk' : 'Info Penemuan Baru',
      message: `${req.user.name} mengirim ${report.report_type === 'FOUND' ? 'klaim kepemilikan' : 'informasi penemuan'} untuk "${report.item_name}".`,
      linkUrl: `/detail-claim.html?id=${reportId}`,
    });

    await conn.commit();

    const io = req.app.get('io');
    if (io) {
      const nextReportStatus = report.status === 'OPEN' ? 'CLAIMED' : report.status;
      io.to('feed').to(`post:LOST_FOUND:${reportId}`).emit('post:status_updated', {
        context_type: 'LOST_FOUND',
        post_id: reportId,
        status: nextReportStatus,
      });
      io.to(`user:${report.user_id}`).emit('lostfound:claim_created', {
        report_id: reportId,
        claim_id: claimRes.insertId,
      });
    }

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

// PATCH /api/lost-found/:id - edit laporan Lost & Found & gambar oleh pemilik
router.patch('/:id', authenticateToken, upload.array('images', 4), async (req, res) => {
  const conn = await pool.getConnection();
  const uploadedFiles = req.files || [];
  const cleanupNewFiles = () => {
    uploadedFiles.forEach((f) => fs.unlink(f.path, () => {}));
  };

  try {
    const reportId = Number(req.params.id);
    const {
      item_name,
      description,
      report_type,
      incident_date,
      category_id,
      address,
      district,
      city,
      status,
      delete_image_ids,
      image_order,
    } = req.body;

    for (const f of uploadedFiles) {
      if (!verifyImageMagicBytes(f.path)) {
        cleanupNewFiles();
        return res.status(400).json({
          success: false,
          message: 'File gambar tidak valid atau bukan format JPG/PNG/WEBP asli.',
        });
      }
    }

    const [rows] = await conn.query(
      'SELECT report_id, user_id, location_id FROM lost_found_reports WHERE report_id = ?',
      [reportId]
    );
    if (rows.length === 0) {
      cleanupNewFiles();
      return res.status(404).json({ success: false, message: 'Laporan tidak ditemukan.' });
    }
    if (rows[0].user_id !== req.user.user_id) {
      cleanupNewFiles();
      return res.status(403).json({ success: false, message: 'Anda tidak memiliki izin mengubah laporan ini.' });
    }

    let deleteIds = [];
    if (delete_image_ids) {
      try {
        const parsed = typeof delete_image_ids === 'string' ? JSON.parse(delete_image_ids) : delete_image_ids;
        if (Array.isArray(parsed)) {
          deleteIds = parsed.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);
        }
      } catch (_) {
        deleteIds = String(delete_image_ids)
          .split(',')
          .map((id) => Number(id.trim()))
          .filter((id) => Number.isInteger(id) && id > 0);
      }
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

    let urlsToDeleteFromDisk = [];
    if (deleteIds.length > 0) {
      const [imgRows] = await conn.query(
        'SELECT image_id, image_url FROM lost_found_images WHERE report_id = ? AND image_id IN (?)',
        [reportId, deleteIds]
      );
      urlsToDeleteFromDisk = imgRows.map((r) => r.image_url);
      if (imgRows.length > 0) {
        await conn.query(
          'DELETE FROM lost_found_images WHERE report_id = ? AND image_id IN (?)',
          [reportId, deleteIds]
        );
      }
    }

    const [maxRows] = await conn.query(
      'SELECT COALESCE(MAX(display_order), -1) AS max_order FROM lost_found_images WHERE report_id = ?',
      [reportId]
    );
    let nextAppendOrder = Number(maxRows[0].max_order) + 1;

    const insertedNewImageIds = [];
    for (const file of uploadedFiles) {
      const [insImg] = await conn.query(
        'INSERT INTO lost_found_images (report_id, image_url, display_order) VALUES (?, ?, ?)',
        [reportId, `/uploads/${file.filename}`, nextAppendOrder]
      );
      insertedNewImageIds.push(insImg.insertId);
      nextAppendOrder += 1;
    }

    if (image_order) {
      let parsedOrder = null;
      try {
        parsedOrder = typeof image_order === 'string' ? JSON.parse(image_order) : image_order;
      } catch (_) {
        parsedOrder = null;
      }
      if (Array.isArray(parsedOrder)) {
        for (let idx = 0; idx < parsedOrder.length; idx += 1) {
          const item = parsedOrder[idx];
          if (item && item.kind === 'existing' && Number(item.image_id) > 0) {
            await conn.query(
              'UPDATE lost_found_images SET display_order = ? WHERE report_id = ? AND image_id = ?',
              [idx, reportId, Number(item.image_id)]
            );
          } else if (item && item.kind === 'new' && Number.isInteger(item.file_index)) {
            const newId = insertedNewImageIds[item.file_index];
            if (newId) {
              await conn.query(
                'UPDATE lost_found_images SET display_order = ? WHERE report_id = ? AND image_id = ?',
                [idx, reportId, newId]
              );
            }
          }
        }
      }
    }

    await conn.commit();
    urlsToDeleteFromDisk.forEach((url) => deleteUploadedFile(url));

    const io = req.app.get('io');
    if (io) {
      const updatedCard = await fetchPublicLostFoundCard(reportId);
      if (updatedCard) {
        io.to('feed').to(`post:LOST_FOUND:${reportId}`).emit('post:updated', {
          context_type: 'LOST_FOUND',
          post: updatedCard,
        });
      }
    }

    return res.json({ success: true, message: 'Laporan Lost & Found dan gambar berhasil diperbarui!' });
  } catch (err) {
    await conn.rollback();
    cleanupNewFiles();
    console.error('Update lost-found error:', err);
    return res.status(500).json({ success: false, message: 'Gagal memperbarui laporan.' });
  } finally {
    conn.release();
  }
});

// GET /api/lost-found/:id/claims - daftar klaim masuk (KHUSUS pemilik laporan)
router.get('/:id/claims', authenticateToken, async (req, res) => {
  try {
    const reportId = Number(req.params.id);
    if (!reportId) {
      return res.status(400).json({ success: false, message: 'ID laporan tidak valid.' });
    }

    const [repRows] = await pool.query(
      'SELECT report_id, user_id FROM lost_found_reports WHERE report_id = ?',
      [reportId]
    );
    if (repRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Laporan tidak ditemukan.' });
    }
    if (repRows[0].user_id !== req.user.user_id) {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak. Hanya pemilik laporan yang dapat melihat daftar klaim.',
      });
    }

    const { status, search } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const offset = (page - 1) * limit;

    let whereSql = 'WHERE ic.report_id = ?';
    const params = [reportId];

    if (status && ['PENDING', 'VERIFIED', 'REJECTED'].includes(status.toUpperCase())) {
      whereSql += ' AND ic.claim_status = ?';
      params.push(status.toUpperCase());
    }

    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      whereSql += ' AND (u.name LIKE ? OR ic.claim_description LIKE ?)';
      params.push(term, term);
    }

    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM item_claims ic
       JOIN users u ON ic.claimant_id = u.user_id
       ${whereSql}`,
      params
    );
    const total = Number(countRows[0].total || 0);

    const [claims] = await pool.query(
      `SELECT
         ic.claim_id,
         ic.report_id,
         ic.claimant_id,
         ic.claim_description,
         ic.claim_status,
         ic.created_at,
         u.name AS claimant_name,
         u.phone AS claimant_phone,
         u.profile_photo AS claimant_photo
       FROM item_claims ic
       JOIN users u ON ic.claimant_id = u.user_id
       ${whereSql}
       ORDER BY FIELD(ic.claim_status, 'PENDING', 'VERIFIED', 'REJECTED'), ic.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return res.json({
      success: true,
      data: claims,
      pagination: {
        total,
        page,
        limit,
        has_more: offset + claims.length < total,
      },
    });
  } catch (err) {
    console.error('Get report claims error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat daftar klaim.',
    });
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

    await conn.beginTransaction();

    const [rows] = await conn.query(
      `
      SELECT ic.claim_id, ic.report_id, ic.claimant_id, ic.claim_status,
             lr.user_id AS owner_id, lr.item_name, lr.status AS report_status
      FROM item_claims ic
      JOIN lost_found_reports lr ON ic.report_id = lr.report_id
      WHERE ic.claim_id = ?
      FOR UPDATE
      `,
      [claimId]
    );

    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ success: false, message: 'Data klaim tidak ditemukan.' });
    }

    const claimRow = rows[0];
    if (claimRow.owner_id !== req.user.user_id) {
      await conn.rollback();
      return res.status(403).json({
        success: false,
        message: 'Anda tidak memiliki izin untuk memverifikasi klaim ini.',
      });
    }

    if (claimRow.claim_status !== 'PENDING') {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        message: 'Klaim ini sudah diproses sebelumnya.',
      });
    }

    if (status === 'VERIFIED' && claimRow.report_status === 'RESOLVED') {
      await conn.rollback();
      return res.status(409).json({
        success: false,
        message: 'Laporan ini sudah diselesaikan sebelumnya.',
      });
    }

    await conn.query('UPDATE item_claims SET claim_status = ? WHERE claim_id = ?', [
      status,
      claimId,
    ]);

    let autoClosedClaimants = [];
    if (status === 'VERIFIED') {
      await conn.query("UPDATE lost_found_reports SET status = 'RESOLVED' WHERE report_id = ?", [
        claimRow.report_id,
      ]);

      const [otherClaims] = await conn.query(
        `SELECT claim_id, claimant_id FROM item_claims
         WHERE report_id = ? AND claim_id != ? AND claim_status = 'PENDING'
         FOR UPDATE`,
        [claimRow.report_id, claimId]
      );
      if (otherClaims.length > 0) {
        await conn.query(
          `UPDATE item_claims SET claim_status = 'REJECTED'
           WHERE report_id = ? AND claim_id != ? AND claim_status = 'PENDING'`,
          [claimRow.report_id, claimId]
        );
        autoClosedClaimants = otherClaims.map((c) => c.claimant_id);
      }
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

    await createNotification(conn, req.app.get('io'), {
      userId: claimRow.claimant_id,
      type: status === 'VERIFIED' ? 'CLAIM_VERIFIED' : 'CLAIM_REJECTED',
      title: status === 'VERIFIED' ? 'Klaim Lost & Found Diverifikasi' : 'Klaim Lost & Found Ditolak',
      message:
        status === 'VERIFIED'
          ? `Klaim Anda untuk "${claimRow.item_name}" telah diverifikasi!`
          : `Klaim Anda untuk "${claimRow.item_name}" belum sesuai dan ditolak.`,
      linkUrl: `/detail-claim.html?id=${claimRow.report_id}`,
    });

    for (const otherUserId of new Set(autoClosedClaimants)) {
      await createNotification(conn, req.app.get('io'), {
        userId: otherUserId,
        type: 'CLAIM_REJECTED',
        title: 'Klaim Lost & Found Ditutup',
        message: `Laporan "${claimRow.item_name}" telah diverifikasi untuk pemilik sahnya.`,
        linkUrl: `/detail-claim.html?id=${claimRow.report_id}`,
      });
    }

    await conn.commit();

    const io = req.app.get('io');
    if (io) {
      const updatedCard = await fetchPublicLostFoundCard(claimRow.report_id);
      if (updatedCard) {
        io.to('feed').to(`post:LOST_FOUND:${claimRow.report_id}`).emit('post:status_updated', {
          context_type: 'LOST_FOUND',
          post_id: claimRow.report_id,
          status: updatedCard.status,
        });
        if (updatedCard.status === 'RESOLVED') {
          io.to('feed').to(`post:LOST_FOUND:${claimRow.report_id}`).emit('post:completed', {
            context_type: 'LOST_FOUND',
            post_id: claimRow.report_id,
            status: 'RESOLVED',
          });
        }
      }
      const targetUsers = new Set([claimRow.owner_id, claimRow.claimant_id, ...autoClosedClaimants]);
      targetUsers.forEach((uid) => {
        io.to(`user:${uid}`).emit('lostfound:claim_updated', {
          report_id: claimRow.report_id,
          claim_id: claimId,
          claim_status: status,
        });
      });
    }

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

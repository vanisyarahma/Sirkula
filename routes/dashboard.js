const express = require('express');
const pool = require('../config/db');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

const DEFAULT_CATEGORIES = [
  ['Buku & Perlengkapan Belajar', 'DONATION'],
  ['Pakaian & Tas', 'DONATION'],
  ['Elektronik & Aksesoris', 'DONATION'],
  ['Perlengkapan Rumah Tangga', 'DONATION'],
  ['Dompet & Kartu', 'LOST_FOUND'],
  ['Kunci & Kendaraan', 'LOST_FOUND'],
  ['Elektronik & HP', 'LOST_FOUND'],
  ['Tas & Barang Pribadi', 'LOST_FOUND'],
];

async function ensureDefaultCategories() {
  const [rows] = await pool.query('SELECT COUNT(*) AS total FROM categories');
  if (rows[0].total === 0) {
    await pool.query('INSERT INTO categories (category_name, category_type) VALUES ?', [
      DEFAULT_CATEGORIES,
    ]);
  }
}

// GET /api/dashboard/categories - daftar kategori dinamis (opsional ?type=DONATION|LOST_FOUND)
router.get('/categories', async (req, res) => {
  try {
    await ensureDefaultCategories();

    const { type } = req.query;
    let sql = 'SELECT category_id, category_name, category_type FROM categories';
    const params = [];

    if (type && ['DONATION', 'LOST_FOUND'].includes(type.toUpperCase())) {
      sql += ' WHERE category_type = ?';
      params.push(type.toUpperCase());
    }

    sql += ' ORDER BY category_id ASC';
    const [rows] = await pool.query(sql, params);

    return res.json({
      success: true,
      data: rows,
    });
  } catch (err) {
    console.error('Get categories error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat daftar kategori.',
    });
  }
});

// GET /api/dashboard/summary - ringkasan statistik KPI & daftar aktivitas pengguna
router.get('/summary', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.user_id;

    // 1. Postingan donasi milik user
    const [myDonations] = await pool.query(
      `
      SELECT
        d.listing_id,
        d.title,
        d.item_condition,
        d.quantity,
        d.status,
        d.created_at,
        c.category_name,
        l.address,
        (SELECT li.image_url FROM listing_images li WHERE li.listing_id = d.listing_id ORDER BY li.display_order ASC, li.image_id ASC LIMIT 1) AS image_url
      FROM donation_listings d
      JOIN categories c ON d.category_id = c.category_id
      JOIN locations l ON d.location_id = l.location_id
      WHERE d.user_id = ?
      ORDER BY d.created_at DESC
      `,
      [userId]
    );

    // 2. Laporan Lost & Found milik user
    const [myReports] = await pool.query(
      `
      SELECT
        r.report_id,
        r.report_type,
        r.item_name,
        r.incident_date,
        r.status,
        r.created_at,
        c.category_name,
        l.address,
        (SELECT lfi.image_url FROM lost_found_images lfi WHERE lfi.report_id = r.report_id ORDER BY lfi.display_order ASC, lfi.image_id ASC LIMIT 1) AS image_url
      FROM lost_found_reports r
      JOIN categories c ON r.category_id = c.category_id
      JOIN locations l ON r.location_id = l.location_id
      WHERE r.user_id = ?
      ORDER BY r.created_at DESC
      `,
      [userId]
    );

    // 3. Permintaan masuk pada barang donasi milik user
    const [incomingRequests] = await pool.query(
      `
      SELECT
        dr.request_id,
        dr.listing_id,
        dr.requester_id,
        dr.quantity_requested,
        dr.message,
        dr.request_status,
        dr.requested_at,
        dl.title AS item_title,
        dl.status AS listing_status,
        u.name AS requester_name,
        u.phone AS requester_phone,
        u.profile_photo AS requester_photo,
        h.handover_id,
        h.handover_status,
        h.handover_date,
        (SELECT li.image_url FROM listing_images li WHERE li.listing_id = dl.listing_id ORDER BY li.display_order ASC, li.image_id ASC LIMIT 1) AS image_url
      FROM donation_requests dr
      JOIN donation_listings dl ON dr.listing_id = dl.listing_id
      JOIN users u ON dr.requester_id = u.user_id
      LEFT JOIN handovers h ON h.request_id = dr.request_id
      WHERE dl.user_id = ?
      ORDER BY dr.requested_at DESC
      `,
      [userId]
    );

    // 4. Klaim masuk pada laporan Lost & Found milik user
    const [incomingClaims] = await pool.query(
      `
      SELECT
        ic.claim_id,
        ic.report_id,
        ic.claimant_id,
        ic.claim_description,
        ic.claim_status,
        ic.created_at,
        lr.item_name,
        lr.report_type,
        lr.status AS report_status,
        u.name AS claimant_name,
        u.phone AS claimant_phone,
        u.profile_photo AS claimant_photo,
        (SELECT lfi.image_url FROM lost_found_images lfi WHERE lfi.report_id = lr.report_id ORDER BY lfi.display_order ASC, lfi.image_id ASC LIMIT 1) AS image_url
      FROM item_claims ic
      JOIN lost_found_reports lr ON ic.report_id = lr.report_id
      JOIN users u ON ic.claimant_id = u.user_id
      WHERE lr.user_id = ?
      ORDER BY ic.created_at DESC
      `,
      [userId]
    );

    // 5. Pengajuan permintaan donasi oleh user
    const [myRequests] = await pool.query(
      `
      SELECT
        dr.request_id,
        dr.listing_id,
        dr.quantity_requested,
        dr.message,
        dr.request_status,
        dr.requested_at,
        dl.title AS item_title,
        dl.status AS listing_status,
        owner.name AS owner_name,
        owner.phone AS owner_phone,
        owner.profile_photo AS owner_photo,
        h.handover_id,
        h.handover_status,
        h.handover_date,
        (SELECT li.image_url FROM listing_images li WHERE li.listing_id = dl.listing_id ORDER BY li.display_order ASC, li.image_id ASC LIMIT 1) AS image_url
      FROM donation_requests dr
      JOIN donation_listings dl ON dr.listing_id = dl.listing_id
      JOIN users owner ON dl.user_id = owner.user_id
      LEFT JOIN handovers h ON h.request_id = dr.request_id
      WHERE dr.requester_id = ?
      ORDER BY dr.requested_at DESC
      `,
      [userId]
    );

    // 6. Pengajuan klaim Lost & Found oleh user
    const [myClaims] = await pool.query(
      `
      SELECT
        ic.claim_id,
        ic.report_id,
        ic.claim_description,
        ic.claim_status,
        ic.created_at,
        lr.item_name,
        lr.report_type,
        lr.status AS report_status,
        owner.name AS owner_name,
        owner.phone AS owner_phone,
        owner.profile_photo AS owner_photo,
        (SELECT lfi.image_url FROM lost_found_images lfi WHERE lfi.report_id = lr.report_id ORDER BY lfi.display_order ASC, lfi.image_id ASC LIMIT 1) AS image_url
      FROM item_claims ic
      JOIN lost_found_reports lr ON ic.report_id = lr.report_id
      JOIN users owner ON lr.user_id = owner.user_id
      WHERE ic.claimant_id = ?
      ORDER BY ic.created_at DESC
      `,
      [userId]
    );

    const completedDonations =
      myDonations.filter((d) => d.status === 'COMPLETED').length +
      myRequests.filter((r) => r.handover_status === 'COMPLETED').length;

    const resolvedLostFound =
      myReports.filter((r) => r.status === 'RESOLVED').length +
      myClaims.filter((c) => c.claim_status === 'VERIFIED').length;

    const activeIncomingCount =
      incomingRequests.filter((r) => r.request_status === 'PENDING' || r.handover_status === 'SCHEDULED').length +
      incomingClaims.filter((c) => c.claim_status === 'PENDING').length;

    // Ringkasan terkelompok per postingan untuk Global History
    const donationSummaryMap = new Map();
    for (const r of incomingRequests) {
      if (!donationSummaryMap.has(r.listing_id)) {
        donationSummaryMap.set(r.listing_id, {
          context_type: 'DONATION',
          post_id: r.listing_id,
          title: r.item_title,
          image_url: r.image_url,
          post_status: r.listing_status,
          total_count: 0,
          pending_count: 0,
          scheduled_count: 0,
          completed_count: 0,
          latest_at: r.requested_at,
        });
      }
      const entry = donationSummaryMap.get(r.listing_id);
      entry.total_count += 1;
      if (r.request_status === 'PENDING') entry.pending_count += 1;
      if (r.request_status === 'APPROVED' && r.handover_status !== 'COMPLETED') entry.scheduled_count += 1;
      if (r.handover_status === 'COMPLETED') entry.completed_count += 1;
    }

    const lfSummaryMap = new Map();
    for (const c of incomingClaims) {
      if (!lfSummaryMap.has(c.report_id)) {
        lfSummaryMap.set(c.report_id, {
          context_type: 'LOST_FOUND',
          post_id: c.report_id,
          title: c.item_name,
          image_url: c.image_url,
          post_status: c.report_status,
          report_type: c.report_type,
          total_count: 0,
          pending_count: 0,
          verified_count: 0,
          latest_at: c.created_at,
        });
      }
      const entry = lfSummaryMap.get(c.report_id);
      entry.total_count += 1;
      if (c.claim_status === 'PENDING') entry.pending_count += 1;
      if (c.claim_status === 'VERIFIED') entry.verified_count += 1;
    }

    const incomingSummary = [
      ...Array.from(donationSummaryMap.values()),
      ...Array.from(lfSummaryMap.values()),
    ].sort((a, b) => new Date(b.latest_at).getTime() - new Date(a.latest_at).getTime());

    return res.json({
      success: true,
      data: {
        stats: {
          total_posts: myDonations.length + myReports.length,
          completed_donations: completedDonations,
          resolved_lost_found: resolvedLostFound,
          incoming_count: activeIncomingCount,
        },
        incoming_summary: incomingSummary,
        my_donations: myDonations,
        my_reports: myReports,
        incoming_requests: incomingRequests,
        incoming_claims: incomingClaims,
        my_requests: myRequests,
        my_claims: myClaims,
      },
    });
  } catch (err) {
    console.error('Dashboard summary error:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat ringkasan dashboard.',
    });
  }
});

module.exports = router;

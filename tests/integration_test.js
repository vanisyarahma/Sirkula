/**
 * Sirkula End-to-End Real-Time & Concurrency Integration Test
 * Run with: node tests/integration_test.js
 */
const assert = require('assert');
const { io: ioClient } = require('socket.io-client');
const { server } = require('../server');
const { ensureProfileColumns } = require('../migrations/run_migrations');
const pool = require('../config/db');

let baseUrl = '';
const results = [];

function record(name, passed, detail = '') {
  results.push({ name, status: passed ? 'PASS' : 'FAIL', detail });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + detail : ''}`);
}

async function api(method, path, token = null, body = null) {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  let payload = body;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${path}`, { method, headers, body: payload });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function registerOrLogin(name, email) {
  const reg = await api('POST', '/api/auth/register', null, {
    name,
    email,
    password: 'password123',
    phone: '0812000000',
  });
  if (reg.status === 201) return reg.data;
  const log = await api('POST', '/api/auth/login', null, { email, password: 'password123' });
  return log.data;
}

function connectSocket(token) {
  return new Promise((resolve, reject) => {
    const s = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
    });
    s.on('connect', () => {
      s.emit('feed:join');
      resolve(s);
    });
    s.on('connect_error', reject);
  });
}

function waitForEvent(socket, eventName, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timeout waiting for ${eventName}`));
    }, timeoutMs);
    function handler(payload) {
      if (predicate(payload)) {
        clearTimeout(timer);
        socket.off(eventName, handler);
        resolve(payload);
      }
    }
    socket.on(eventName, handler);
  });
}

async function main() {
  await ensureProfileColumns();

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  const ts = Date.now();
  const userA = await registerOrLogin('RT User A', `rta_${ts}@sirkula.id`);
  const userB = await registerOrLogin('RT User B', `rtb_${ts}@sirkula.id`);
  const userC = await registerOrLogin('RT User C', `rtc_${ts}@sirkula.id`);

  const sockA = await connectSocket(userA.token);
  const sockB = await connectSocket(userB.token);
  const sockC = await connectSocket(userC.token);

  let cLeakedPrivate = false;
  sockC.on('donation:request_created', () => { cLeakedPrivate = true; });
  sockC.on('lostfound:claim_created', () => { cLeakedPrivate = true; });

  const catsDon = (await api('GET', '/api/dashboard/categories?type=DONATION')).data.data;
  const catsLf = (await api('GET', '/api/dashboard/categories?type=LOST_FOUND')).data.data;

  // 1. User A creates donation -> User B receives post:created without reload
  const waitBCreated = waitForEvent(sockB, 'post:created', (p) => p.context_type === 'DONATION');
  const createDon = await api('POST', '/api/donations', userA.token, {
    title: `RT Donasi ${ts}`,
    description: 'Uji real-time',
    category_id: catsDon[0].category_id,
    item_condition: 'BARU',
    quantity: 1,
    address: 'Jl. RT No. 1',
    city: 'Bekasi',
    district: 'Cikarang',
  });
  const donId = createDon.data.data.listing_id;
  const createdEvt = await waitBCreated;
  record('1. User A buat donasi -> User B terima post:created real-time', createdEvt.post.listing_id === donId);

  // 2. User A updates donation -> User B receives post:updated
  const waitBUpdated = waitForEvent(sockB, 'post:updated', (p) => p.context_type === 'DONATION' && p.post.listing_id === donId);
  await api('PATCH', `/api/donations/${donId}`, userA.token, { title: `RT Donasi Edited ${ts}` });
  const updatedEvt = await waitBUpdated;
  record('2. User A ubah donasi -> User B terima post:updated real-time', updatedEvt.post.title.includes('Edited'));

  // 3. User B requests donation -> User A gets donation:request_created & User C gets post:status_updated RESERVED
  const waitAReq = waitForEvent(sockA, 'donation:request_created', (p) => p.listing_id === donId);
  const waitCReserved = waitForEvent(sockC, 'post:status_updated', (p) => p.post_id === donId && p.status === 'RESERVED');
  const reqB = await api('POST', `/api/donations/${donId}/request`, userB.token, { quantity_requested: 1, message: 'Butuh' });
  await Promise.all([waitAReq, waitCReserved]);
  record('3-5. User B ajukan -> A terima request_created & C lihat RESERVED real-time', reqB.status === 201);

  // 4. User C cannot request reserved item
  const reqC = await api('POST', `/api/donations/${donId}/request`, userC.token, { quantity_requested: 1, message: 'Mau juga' });
  record('6. User C ditolak mengajukan barang yang sudah direservasi (409)', reqC.status === 409);

  // 5. Owner rejects B -> User C sees AVAILABLE real-time
  const waitCAvail = waitForEvent(sockC, 'post:status_updated', (p) => p.post_id === donId && p.status === 'AVAILABLE');
  await api('PATCH', `/api/donations/requests/${reqB.data.data.request_id}`, userA.token, { status: 'REJECTED' });
  await waitCAvail;
  record('7. Pemilik tolak reservasi -> barang kembali AVAILABLE secara real-time', true);

  // 6. Concurrent race -> only 1 succeeds
  const [race1, race2] = await Promise.all([
    api('POST', `/api/donations/${donId}/request`, userB.token, { quantity_requested: 1, message: 'Race B' }),
    api('POST', `/api/donations/${donId}/request`, userC.token, { quantity_requested: 1, message: 'Race C' }),
  ]);
  record(
    '7b. Concurrency: dua pengajuan bersamaan hanya menghasilkan 1 reservasi',
    [race1, race2].filter((r) => r.status === 201).length === 1 &&
      [race1, race2].filter((r) => r.status === 409).length === 1
  );

  // 7. Owner approves & completes handover -> post:completed & still visible in GET /api/donations
  const winReqId = race1.status === 201 ? race1.data.data.request_id : race2.data.data.request_id;
  const appWin = await api('PATCH', `/api/donations/requests/${winReqId}`, userA.token, { status: 'APPROVED' });
  const handoverId = appWin.data.data.handover_id;

  const waitBComp = waitForEvent(sockB, 'post:completed', (p) => p.context_type === 'DONATION' && p.post_id === donId);
  await api('PATCH', `/api/donations/handovers/${handoverId}/complete`, userA.token);
  const compEvt = await waitBComp;
  const allDonList = (await api('GET', '/api/donations')).data.data;
  const compPost = allDonList.find((d) => d.listing_id === donId);
  record(
    '8. Serah terima selesai -> post:completed real-time & tetap tampil di list (COMPLETED)',
    compEvt.status === 'COMPLETED' && compPost && compPost.status === 'COMPLETED'
  );

  // 8. Lost & Found: B & C claim -> A receives lostfound:claim_created -> A verifies B -> post:completed RESOLVED
  const createLf = await api('POST', '/api/lost-found', userA.token, {
    report_type: 'FOUND',
    item_name: `RT Temuan ${ts}`,
    description: 'Kunci motor',
    category_id: catsLf[0].category_id,
    incident_date: '2026-12-12',
    address: 'Stasiun Cikarang',
  });
  const lfId = createLf.data.data.report_id;

  const waitAClaim = waitForEvent(sockA, 'lostfound:claim_created', (p) => p.report_id === lfId);
  const clB = await api('POST', `/api/lost-found/${lfId}/claim`, userB.token, { claim_description: 'Gantungan hijau' });
  const clC = await api('POST', `/api/lost-found/${lfId}/claim`, userC.token, { claim_description: 'Kunci Honda' });
  await waitAClaim;
  record('9. User B & C ajukan klaim -> pemilik terima lostfound:claim_created real-time', clB.status === 201 && clC.status === 201);

  const waitLfComp = waitForEvent(sockB, 'post:completed', (p) => p.context_type === 'LOST_FOUND' && p.post_id === lfId);
  await api('PATCH', `/api/lost-found/claims/${clB.data.data.claim_id}`, userA.token, { status: 'VERIFIED' });
  await waitLfComp;
  const allLfList = (await api('GET', '/api/lost-found')).data.data;
  const resolvedLf = allLfList.find((r) => r.report_id === lfId);
  record(
    '10-12. Klaim diverifikasi -> post:completed RESOLVED & tetap tampil di list',
    resolvedLf && resolvedLf.status === 'RESOLVED'
  );

  // 9. Reconnect test
  sockB.disconnect();
  const sockB2 = await connectSocket(userB.token);
  const waitReconn = waitForEvent(sockB2, 'post:created', (p) => p.context_type === 'DONATION');
  const don2 = await api('POST', '/api/donations', userA.token, {
    title: `RT Reconnect ${ts}`,
    description: 'Uji reconnect',
    category_id: catsDon[0].category_id,
    item_condition: 'BARU',
    quantity: 1,
    address: 'Jl. Reconnect',
  });
  await waitReconn;
  record('13. Reconnect: client tersambung ulang tetap menerima event real-time', don2.status === 201);

  // 10. Privacy check
  record('14. Privasi: User C tidak menerima event privat milik User A/B', !cLeakedPrivate);

  // 11. Photo ordering & real-time cover sync test (using valid PNG magic bytes)
  const validPng = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex'
  );
  const fdCreate = new FormData();
  fdCreate.append('title', `Foto Order ${ts}`);
  fdCreate.append('description', 'Uji urutan foto');
  fdCreate.append('category_id', String(catsDon[0].category_id));
  fdCreate.append('item_condition', 'BARU');
  fdCreate.append('quantity', '1');
  fdCreate.append('address', 'Jl. Foto');
  fdCreate.append('images', new Blob([validPng], { type: 'image/png' }), 'p1.png');
  fdCreate.append('images', new Blob([validPng], { type: 'image/png' }), 'p2.png');
  fdCreate.append('images', new Blob([validPng], { type: 'image/png' }), 'p3.png');

  const photoDon = await api('POST', '/api/donations', userA.token, fdCreate);
  const photoDonId = photoDon.data.data.listing_id;
  const det1 = await api('GET', `/api/donations/${photoDonId}`, userA.token);
  const imgs1 = det1.data.data.images;
  record('Foto 1: Unggah 3 foto dengan display_order berurutan', imgs1.length === 3 && imgs1[0].display_order === 0 && imgs1[2].display_order === 2);

  // Reorder: make 3rd photo primary, add 4th photo, delete 2nd photo
  const waitBPhotoUpd = waitForEvent(sockB2, 'post:updated', (p) => p.context_type === 'DONATION' && p.post.listing_id === photoDonId);
  const fdEdit = new FormData();
  fdEdit.append('delete_image_ids', JSON.stringify([imgs1[1].image_id]));
  fdEdit.append('images', new Blob([validPng], { type: 'image/png' }), 'p4.png');
  fdEdit.append(
    'image_order',
    JSON.stringify([
      { kind: 'existing', image_id: imgs1[2].image_id },
      { kind: 'new', file_index: 0 },
      { kind: 'existing', image_id: imgs1[0].image_id },
    ])
  );
  const editRes = await api('PATCH', `/api/donations/${photoDonId}`, userA.token, fdEdit);
  const updPhotoEvt = await waitBPhotoUpd;
  const det2 = await api('GET', `/api/donations/${photoDonId}`, userA.token);
  const imgs2 = det2.data.data.images;
  record(
    'Foto 2-8: Urutan foto ke-3 jadi Foto Utama, tambah ke-4, hapus ke-2, & User B terima post:updated real-time',
    editRes.status === 200 &&
      imgs2.length === 3 &&
      imgs2[0].image_id === imgs1[2].image_id &&
      imgs2[2].image_id === imgs1[0].image_id &&
      updPhotoEvt.post.image_url === imgs1[2].image_url
  );

  // Cleanup uploaded test files
  const { deleteUploadedFile } = require('../middleware/upload');
  imgs2.forEach((im) => deleteUploadedFile(im.image_url));

  sockA.disconnect();
  sockB2.disconnect();
  sockC.disconnect();

  await pool.query('DELETE FROM users WHERE email IN (?, ?, ?)', [
    `rta_${ts}@sirkula.id`,
    `rtb_${ts}@sirkula.id`,
    `rtc_${ts}@sirkula.id`,
  ]);

  server.close();
  await pool.end();
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nSummary: ${results.length - failed}/${results.length} PASS`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Test error:', err);
  server.close();
  pool.end().finally(() => process.exit(1));
});

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { MASTER_FISH_CATALOG } = require('./fishCatalog');

const DATA_DIR = process.env.FISH_DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'fish_stall.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS fish_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    name_en TEXT NOT NULL,
    name_ml TEXT NOT NULL,
    name_manglish TEXT NOT NULL,
    aliases TEXT DEFAULT '',
    price_per_kg REAL NOT NULL,
    stock_kg REAL DEFAULT 25,
    cleaning_available INTEGER DEFAULT 1,
    cleaning_fee_per_kg REAL DEFAULT 0,
    is_available INTEGER DEFAULT 1,
    sort_order INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_code TEXT UNIQUE NOT NULL,
    source TEXT NOT NULL DEFAULT 'web_order',
    customer_name TEXT DEFAULT '',
    customer_phone TEXT DEFAULT '',
    customer_jid TEXT DEFAULT '',
    items_json TEXT NOT NULL,
    total_amount REAL NOT NULL DEFAULT 0,
    delivery_address TEXT DEFAULT '',
    latitude REAL,
    longitude REAL,
    maps_url TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS customers (
    phone TEXT PRIMARY KEY,
    jid TEXT DEFAULT '',
    name TEXT DEFAULT '',
    last_address TEXT DEFAULT '',
    last_lat REAL,
    last_lng REAL,
    language TEXT DEFAULT 'bilingual',
    opt_in_broadcast INTEGER DEFAULT 1,
    last_order_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS bot_sessions (
    jid TEXT PRIMARY KEY,
    step TEXT NOT NULL DEFAULT 'idle',
    language TEXT NOT NULL DEFAULT 'bilingual',
    cart_json TEXT NOT NULL DEFAULT '[]',
    location_json TEXT DEFAULT '{}',
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS lid_map (
    lid TEXT PRIMARY KEY,
    phone TEXT NOT NULL,
    pn_jid TEXT DEFAULT '',
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('fish_items', 'category', "TEXT DEFAULT 'curry'");
ensureColumn('fish_items', 'tag', "TEXT DEFAULT ''");
ensureColumn('fish_items', 'image_url', "TEXT DEFAULT ''");
ensureColumn('fish_items', 'catalog_key', "TEXT DEFAULT ''");
ensureColumn('orders', 'payment_method', "TEXT DEFAULT 'upi_qr'");
ensureColumn('orders', 'payment_status', "TEXT DEFAULT 'unpaid'");
ensureColumn('orders', 'upi_uri', "TEXT DEFAULT ''");

function buildUpiUri({ upiId, payeeName, amount, orderCode }) {
  const pa = String(upiId || '').trim();
  if (!pa) return '';
  const pn = String(payeeName || 'FreshCatch Fish Stall').trim();
  const am = Number(amount || 0).toFixed(2);
  const tn = `Fish Order ${orderCode || ''}`.trim();
  const params = new URLSearchParams({
    pa,
    pn,
    am,
    cu: 'INR',
    tn
  });
  return `upi://pay?${params.toString()}`;
}

function seedDefaults() {
  const defaultSettings = {
    stall_name: 'FreshCatch Harbour',
    stall_name_ml: 'ഫ്രഷ് ക്യാച്ച് ഹാർബർ',
    whatsapp_number: '919876543210',
    public_order_url: 'http://localhost:3000',
    default_language: 'bilingual',
    delivery_note: 'Harbour-fresh daily catch! Free delivery within 5 km | 5 കി.മീ ഉള്ളിൽ ഹോം ഡെലിവറി',
    upi_id: '',
    upi_payee_name: 'FreshCatch Fish Stall',
    gemini_api_key: '',
    opening_hours: '6:30 AM – 8:00 PM Daily',
    hero_tagline: 'Harbour-Fresh Catch, Cleaned & Delivered to Your Door.',
    featured_fish_ids: ''
  };

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(defaultSettings)) {
    insertSetting.run(key, value);
  }

  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM fish_items').get();
  if (countRow.cnt === 0) {
    const sampleFish = [
      {
        code: '1',
        name_en: 'Sardine',
        name_ml: 'മത്തി / ചാള',
        name_manglish: 'Mathi / Chala',
        aliases: 'mathi,chala,sardine,chaala,മത്തി,ചാള',
        price_per_kg: 180,
        stock_kg: 30,
        cleaning_available: 1,
        cleaning_fee_per_kg: 20,
        is_available: 1,
        sort_order: 1
      },
      {
        code: '2',
        name_en: 'Mackerel',
        name_ml: 'അയില',
        name_manglish: 'Ayila',
        aliases: 'ayila,ayla,mackerel,അയില',
        price_per_kg: 260,
        stock_kg: 25,
        cleaning_available: 1,
        cleaning_fee_per_kg: 20,
        is_available: 1,
        sort_order: 2
      },
      {
        code: '3',
        name_en: 'King Fish / Seer Fish',
        name_ml: 'നെയ്മീൻ / അയക്കൂറ',
        name_manglish: 'Neymeen / Ayakkoora',
        aliases: 'neymeen,neimeen,ayakkoora,kingfish,seer,നെയ്മീൻ,അയക്കൂറ',
        price_per_kg: 850,
        stock_kg: 12,
        cleaning_available: 1,
        cleaning_fee_per_kg: 30,
        is_available: 1,
        sort_order: 3
      },
      {
        code: '4',
        name_en: 'Prawns',
        name_ml: 'ചെമ്മീൻ',
        name_manglish: 'Chemmeen',
        aliases: 'chemmeen,chemeen,prawns,shrimp,ചെമ്മീൻ',
        price_per_kg: 480,
        stock_kg: 15,
        cleaning_available: 1,
        cleaning_fee_per_kg: 40,
        is_available: 1,
        sort_order: 4
      },
      {
        code: '5',
        name_en: 'Pearl Spot',
        name_ml: 'കരിമീൻ',
        name_manglish: 'Karimeen',
        aliases: 'karimeen,pearlspot,pearl spot,കരിമീൻ',
        price_per_kg: 620,
        stock_kg: 10,
        cleaning_available: 1,
        cleaning_fee_per_kg: 30,
        is_available: 1,
        sort_order: 5
      },
      {
        code: '6',
        name_en: 'Tuna',
        name_ml: 'ചൂര',
        name_manglish: 'Choora',
        aliases: 'choora,chura,tuna,ചൂര',
        price_per_kg: 320,
        stock_kg: 20,
        cleaning_available: 1,
        cleaning_fee_per_kg: 20,
        is_available: 1,
        sort_order: 6
      },
      {
        code: '7',
        name_en: 'Squid',
        name_ml: 'കണവ / കൂന്തൽ',
        name_manglish: 'Kanava / Koonthal',
        aliases: 'kanava,koonthal,squid,calamari,കണവ,കൂന്തൽ',
        price_per_kg: 420,
        stock_kg: 10,
        cleaning_available: 1,
        cleaning_fee_per_kg: 30,
        is_available: 1,
        sort_order: 7
      }
    ];

    const insertFish = db.prepare(`
      INSERT INTO fish_items (
        code, name_en, name_ml, name_manglish, aliases,
        price_per_kg, stock_kg, cleaning_available, cleaning_fee_per_kg,
        is_available, sort_order, category, tag
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const metaMap = {
      '1': ['curry', 'Omega-3 Rich • Daily Catch'],
      '2': ['fry', 'Fry & Curry Favourite'],
      '3': ['premium', 'Steak Cut • Less Bone'],
      '4': ['shellfish', 'Cleaned & Deveined'],
      '5': ['premium', 'Backwater Special'],
      '6': ['curry', 'High Protein • Meaty Cuts'],
      '7': ['shellfish', 'Tender Rings']
    };

    for (const f of sampleFish) {
      const [cat, tag] = metaMap[f.code] || ['curry', 'Harbour Fresh'];
      insertFish.run(
        f.code,
        f.name_en,
        f.name_ml,
        f.name_manglish,
        f.aliases,
        f.price_per_kg,
        f.stock_kg,
        f.cleaning_available,
        f.cleaning_fee_per_kg,
        f.is_available,
        f.sort_order,
        cat,
        tag
      );
    }
  }
}

seedDefaults();

function backfillFishImages() {
  const rows = db
    .prepare("SELECT id, code, name_en, catalog_key, image_url FROM fish_items WHERE COALESCE(image_url, '') = '' OR image_url LIKE '%.svg'")
    .all();
  const stmt = db.prepare('UPDATE fish_items SET image_url = ?, catalog_key = ? WHERE id = ?');
  for (const row of rows) {
    const match = MASTER_FISH_CATALOG.find(
      (c) =>
        (row.catalog_key && c.key === row.catalog_key) ||
        c.name_en.toLowerCase() === String(row.name_en || '').toLowerCase() ||
        c.aliases.split(',').some((a) => row.name_en.toLowerCase().includes(a.trim()))
    );
    if (match) {
      stmt.run(match.image_url, match.key, row.id);
    }
  }
}

backfillFishImages();

function syncCatalogFish() {
  const existing = db.prepare('SELECT id, code, catalog_key, name_en FROM fish_items').all();
  const usedCodes = new Set(existing.map((f) => String(f.code)));
  let nextOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM fish_items').get().m;
  let nextCodeNum = 1;
  const added = [];

  const insertStmt = db.prepare(`
    INSERT INTO fish_items (
      code, name_en, name_ml, name_manglish, aliases,
      price_per_kg, stock_kg, cleaning_available, cleaning_fee_per_kg,
      is_available, sort_order, category, tag, image_url, catalog_key, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `);

  for (const item of MASTER_FISH_CATALOG) {
    const exists = existing.some(
      (f) => f.catalog_key === item.key || f.name_en.toLowerCase() === item.name_en.toLowerCase()
    );
    if (exists) continue;

    while (usedCodes.has(String(nextCodeNum))) {
      nextCodeNum += 1;
    }
    const code = String(nextCodeNum);
    usedCodes.add(code);
    nextOrder += 1;

    const info = insertStmt.run(
      code,
      item.name_en,
      item.name_ml,
      item.name_manglish,
      item.aliases,
      item.suggested_price,
      20,
      1,
      item.suggested_clean_fee,
      1,
      nextOrder,
      item.category,
      item.tag,
      item.image_url,
      item.key
    );
    added.push(getFishById(info.lastInsertRowid));
  }

  return added;
}

const syncFlag = db.prepare("SELECT value FROM settings WHERE key = 'catalog_synced'").get();
if (!syncFlag) {
  syncCatalogFish();
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('catalog_synced', '1')").run();
}

function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const result = {};
  for (const row of rows) {
    result[row.key] = row.value;
  }
  return result;
}

function updateSettings(updates) {
  const stmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(updates)) {
    if (value !== undefined && value !== null) {
      stmt.run(key, String(value));
    }
  }
  return getSettings();
}

function listFish({ onlyAvailable = false } = {}) {
  const sql = onlyAvailable
    ? 'SELECT * FROM fish_items WHERE is_available = 1 ORDER BY sort_order ASC, id ASC'
    : 'SELECT * FROM fish_items ORDER BY sort_order ASC, id ASC';
  return db.prepare(sql).all();
}

function getFishById(id) {
  return db.prepare('SELECT * FROM fish_items WHERE id = ?').get(id);
}

function createFish(data) {
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM fish_items').get().m;
  const maxId = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM fish_items').get().m;
  const code = data.code ? String(data.code).trim() : String(maxId + 1);
  const stmt = db.prepare(`
    INSERT INTO fish_items (
      code, name_en, name_ml, name_manglish, aliases,
      price_per_kg, stock_kg, cleaning_available, cleaning_fee_per_kg,
      is_available, sort_order, category, tag, image_url, catalog_key, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
  `);
  const info = stmt.run(
    code,
    data.name_en,
    data.name_ml || data.name_en,
    data.name_manglish || data.name_en,
    data.aliases || `${data.name_en},${data.name_manglish || ''},${data.name_ml || ''}`.toLowerCase(),
    Number(data.price_per_kg),
    Number(data.stock_kg ?? 20),
    data.cleaning_available ? 1 : 0,
    Number(data.cleaning_fee_per_kg ?? 0),
    data.is_available === false || data.is_available === 0 ? 0 : 1,
    Number(data.sort_order ?? maxOrder + 1),
    data.category || 'curry',
    data.tag || 'Harbour Fresh',
    data.image_url || '',
    data.catalog_key || ''
  );
  return getFishById(info.lastInsertRowid);
}

function updateFish(id, data) {
  const existing = getFishById(id);
  if (!existing) return null;

  const next = {
    code: data.code !== undefined ? String(data.code).trim() : existing.code,
    name_en: data.name_en ?? existing.name_en,
    name_ml: data.name_ml ?? existing.name_ml,
    name_manglish: data.name_manglish ?? existing.name_manglish,
    aliases: data.aliases ?? existing.aliases,
    price_per_kg: data.price_per_kg !== undefined ? Number(data.price_per_kg) : existing.price_per_kg,
    stock_kg: data.stock_kg !== undefined ? Number(data.stock_kg) : existing.stock_kg,
    cleaning_available:
      data.cleaning_available !== undefined ? (data.cleaning_available ? 1 : 0) : existing.cleaning_available,
    cleaning_fee_per_kg:
      data.cleaning_fee_per_kg !== undefined ? Number(data.cleaning_fee_per_kg) : existing.cleaning_fee_per_kg,
    is_available: data.is_available !== undefined ? (data.is_available ? 1 : 0) : existing.is_available,
    sort_order: data.sort_order !== undefined ? Number(data.sort_order) : existing.sort_order,
    category: data.category ?? existing.category ?? 'curry',
    tag: data.tag ?? existing.tag ?? '',
    image_url: data.image_url ?? existing.image_url ?? '',
    catalog_key: data.catalog_key ?? existing.catalog_key ?? ''
  };

  db.prepare(`
    UPDATE fish_items
    SET code = ?, name_en = ?, name_ml = ?, name_manglish = ?, aliases = ?,
        price_per_kg = ?, stock_kg = ?, cleaning_available = ?, cleaning_fee_per_kg = ?,
        is_available = ?, sort_order = ?, category = ?, tag = ?, image_url = ?, catalog_key = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    next.code,
    next.name_en,
    next.name_ml,
    next.name_manglish,
    next.aliases,
    next.price_per_kg,
    next.stock_kg,
    next.cleaning_available,
    next.cleaning_fee_per_kg,
    next.is_available,
    next.sort_order,
    next.category,
    next.tag,
    next.image_url,
    next.catalog_key,
    id
  );

  return getFishById(id);
}

function deleteFish(id) {
  const info = db.prepare('DELETE FROM fish_items WHERE id = ?').run(id);
  return info.changes > 0;
}

function generateOrderCode() {
  const row = db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM orders').get();
  return `ORD-${1001 + row.max_id}`;
}

function createOrder(orderData) {
  const orderCode = generateOrderCode();
  const items = orderData.items || [];
  let totalAmount = 0;

  const normalizedItems = items.map((item) => {
    const fish = item.fish_id ? getFishById(item.fish_id) : null;
    const pricePerKg = Number(item.price_per_kg ?? fish?.price_per_kg ?? 0);
    const cleaningFeePerKg =
      item.cut_type && item.cut_type !== 'whole'
        ? Number(item.cleaning_fee_per_kg ?? fish?.cleaning_fee_per_kg ?? 0)
        : 0;
    const qtyKg = Number(item.qty_kg ?? 1);
    const lineTotal =
      item.requested_amount !== undefined && item.requested_amount !== null && Number(item.requested_amount) > 0
        ? Math.round(Number(item.requested_amount) * 100) / 100
        : Math.round((pricePerKg + cleaningFeePerKg) * qtyKg * 100) / 100;
    totalAmount += lineTotal;

    return {
      fish_id: fish?.id ?? item.fish_id ?? null,
      code: fish?.code ?? item.code ?? '',
      name_en: fish?.name_en ?? item.name_en ?? 'Fish',
      name_ml: fish?.name_ml ?? item.name_ml ?? '',
      name_manglish: fish?.name_manglish ?? item.name_manglish ?? '',
      qty_kg: qtyKg,
      cut_type: item.cut_type || 'cleaned',
      price_per_kg: pricePerKg,
      cleaning_fee_per_kg: cleaningFeePerKg,
      line_total: lineTotal
    };
  });

  const lat = orderData.latitude !== undefined && orderData.latitude !== null ? Number(orderData.latitude) : null;
  const lng = orderData.longitude !== undefined && orderData.longitude !== null ? Number(orderData.longitude) : null;
  const mapsUrl =
    orderData.maps_url ||
    (lat !== null && lng !== null && !Number.isNaN(lat) && !Number.isNaN(lng)
      ? `https://www.google.com/maps?q=${lat},${lng}`
      : '');

  const stmt = db.prepare(`
    INSERT INTO orders (
      order_code, source, customer_name, customer_phone, customer_jid,
      items_json, total_amount, delivery_address, latitude, longitude,
      maps_url, notes, status, payment_method, payment_status, upi_uri
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const roundedTotal = Math.round(totalAmount * 100) / 100;
  const settings = getSettings();
  const paymentMethod = orderData.payment_method || (settings.upi_id ? 'upi_qr' : 'cod');
  const upiUri =
    orderData.upi_uri ||
    (settings.upi_id
      ? buildUpiUri({
          upiId: settings.upi_id,
          payeeName: settings.upi_payee_name || settings.stall_name,
          amount: roundedTotal,
          orderCode
        })
      : '');

  const info = stmt.run(
    orderCode,
    orderData.source || 'web_order',
    orderData.customer_name || '',
    orderData.customer_phone || '',
    orderData.customer_jid || '',
    JSON.stringify(normalizedItems),
    roundedTotal,
    orderData.delivery_address || '',
    lat,
    lng,
    mapsUrl,
    orderData.notes || '',
    'pending',
    paymentMethod,
    orderData.payment_status || 'unpaid',
    upiUri
  );

  // Upsert customer record for repeat convenience & opt-in broadcast list
  const normalizedOrderPhone = normalizePhone(orderData.customer_phone);
  if (normalizedOrderPhone && normalizedOrderPhone.length >= 10) {
    const inferredJid = orderData.customer_jid || `${normalizedOrderPhone}@s.whatsapp.net`;
    db.prepare(`
      INSERT INTO customers (phone, jid, name, last_address, last_lat, last_lng, last_order_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(phone) DO UPDATE SET
        jid = CASE WHEN excluded.jid != '' THEN excluded.jid ELSE customers.jid END,
        name = CASE WHEN excluded.name != '' THEN excluded.name ELSE customers.name END,
        last_address = CASE WHEN excluded.last_address != '' THEN excluded.last_address ELSE customers.last_address END,
        last_lat = COALESCE(excluded.last_lat, customers.last_lat),
        last_lng = COALESCE(excluded.last_lng, customers.last_lng),
        last_order_at = CURRENT_TIMESTAMP
    `).run(
      normalizedOrderPhone,
      inferredJid,
      orderData.customer_name || '',
      orderData.delivery_address || '',
      lat,
      lng
    );
  }

  return getOrderById(info.lastInsertRowid);
}

function hydrateOrder(row) {
  if (!row) return null;
  return {
    ...row,
    items: JSON.parse(row.items_json || '[]')
  };
}

function getOrderById(id) {
  return hydrateOrder(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
}

function getOrderByCode(code) {
  return hydrateOrder(db.prepare('SELECT * FROM orders WHERE order_code = ?').get(code));
}

function listOrders({ status = '' } = {}) {
  const rows = status
    ? db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC').all(status)
    : db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
  return rows.map(hydrateOrder);
}

function updateOrderStatus(id, status) {
  const info = db
    .prepare('UPDATE orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(status, id);
  if (info.changes === 0) return null;
  return getOrderById(id);
}

function updateOrderPaymentStatus(id, paymentStatus) {
  const info = db
    .prepare('UPDATE orders SET payment_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
    .run(paymentStatus, id);
  if (info.changes === 0) return null;
  return getOrderById(id);
}

function deleteOrder(id) {
  const info = db.prepare('DELETE FROM orders WHERE id = ?').run(id);
  return info.changes > 0;
}

function upsertCustomer({ phone, jid = '', name = '', language = 'bilingual' }) {
  if (!phone) return;
  db.prepare(`
    INSERT INTO customers (phone, jid, name, language, last_order_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(phone) DO UPDATE SET
      jid = CASE WHEN excluded.jid != '' THEN excluded.jid ELSE customers.jid END,
      name = CASE WHEN excluded.name != '' THEN excluded.name ELSE customers.name END,
      language = excluded.language
  `).run(phone, jid, name, language);
}

function normalizePhone(rawPhone) {
  let digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  digits = digits.replace(/^0+/, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function saveCustomer({ phone, name = '', address = '', opt_in_broadcast = 1 }) {
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone || cleanPhone.length < 10) {
    throw new Error('Please enter a valid 10-digit phone number (or with country code)');
  }
  const jid = `${cleanPhone}@s.whatsapp.net`;
  db.prepare(`
    INSERT INTO customers (phone, jid, name, last_address, opt_in_broadcast, last_order_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(phone) DO UPDATE SET
      jid = CASE WHEN customers.jid != '' THEN customers.jid ELSE excluded.jid END,
      name = CASE WHEN excluded.name != '' THEN excluded.name ELSE customers.name END,
      last_address = CASE WHEN excluded.last_address != '' THEN excluded.last_address ELSE customers.last_address END,
      opt_in_broadcast = excluded.opt_in_broadcast
  `).run(cleanPhone, jid, String(name || '').trim(), String(address || '').trim(), opt_in_broadcast ? 1 : 0);
  return db.prepare('SELECT * FROM customers WHERE phone = ?').get(cleanPhone);
}

function setCustomerBroadcast(phone, optIn) {
  const raw = String(phone || '').trim();
  const clean = normalizePhone(raw);
  const info = db
    .prepare('UPDATE customers SET opt_in_broadcast = ? WHERE phone = ? OR phone = ?')
    .run(optIn ? 1 : 0, raw, clean);
  if (info.changes === 0) return null;
  return db.prepare('SELECT * FROM customers WHERE phone = ? OR phone = ?').get(raw, clean);
}

function deleteCustomer(phone) {
  const raw = String(phone || '').trim();
  const clean = normalizePhone(raw);
  const info = db.prepare('DELETE FROM customers WHERE phone = ? OR phone = ?').run(raw, clean);
  return info.changes > 0;
}

function saveLidMapping(lid, pnOrPhone) {
  if (!lid || !pnOrPhone) return null;
  const lidNorm = String(lid).trim().split(':')[0];
  const lidUser = lidNorm.split('@')[0];
  const rawPhone = String(pnOrPhone).split('@')[0].split(':')[0];
  const cleanPhone = normalizePhone(rawPhone);
  if (!cleanPhone || cleanPhone.length < 10 || cleanPhone === lidUser) return null;

  const pnJid = `${cleanPhone}@s.whatsapp.net`;
  db.prepare(`
    INSERT INTO lid_map (lid, phone, pn_jid, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(lid) DO UPDATE SET
      phone = excluded.phone,
      pn_jid = excluded.pn_jid,
      updated_at = CURRENT_TIMESTAMP
  `).run(lidNorm, cleanPhone, pnJid);

  // Backfill any existing orders from this LID so Admin shows the real phone number
  db.prepare(`
    UPDATE orders
    SET customer_phone = ?, updated_at = CURRENT_TIMESTAMP
    WHERE customer_jid = ? AND (customer_phone = '' OR customer_phone = ?)
  `).run(cleanPhone, lidNorm, lidUser);

  // Merge any LID-only customer row into the real phone row
  const lidCust = db.prepare('SELECT * FROM customers WHERE phone = ? OR jid = ?').get(lidUser, lidNorm);
  if (lidCust) {
    const realCust = db.prepare('SELECT * FROM customers WHERE phone = ?').get(cleanPhone);
    if (realCust) {
      db.prepare(`
        UPDATE customers
        SET name = CASE WHEN name = '' THEN ? ELSE name END,
            last_address = CASE WHEN last_address = '' THEN ? ELSE last_address END,
            last_lat = COALESCE(last_lat, ?),
            last_lng = COALESCE(last_lng, ?)
        WHERE phone = ?
      `).run(lidCust.name || '', lidCust.last_address || '', lidCust.last_lat, lidCust.last_lng, cleanPhone);
      if (lidCust.phone !== cleanPhone) {
        db.prepare('DELETE FROM customers WHERE phone = ?').run(lidCust.phone);
      }
    } else {
      db.prepare('UPDATE customers SET phone = ?, jid = ? WHERE phone = ?').run(cleanPhone, lidNorm, lidCust.phone);
    }
  }

  return cleanPhone;
}

function getPhoneForLid(lid) {
  if (!lid) return '';
  const lidNorm = String(lid).trim().split(':')[0];
  const row = db.prepare('SELECT phone FROM lid_map WHERE lid = ?').get(lidNorm);
  return row ? row.phone : '';
}

function listCustomers() {
  return db.prepare('SELECT * FROM customers ORDER BY last_order_at DESC').all();
}

function getBotSession(jid) {
  const row = db.prepare('SELECT * FROM bot_sessions WHERE jid = ?').get(jid);
  if (!row) {
    return {
      jid,
      step: 'idle',
      language: getSettings().default_language || 'bilingual',
      cart: [],
      location: {}
    };
  }
  return {
    jid: row.jid,
    step: row.step,
    language: row.language,
    cart: JSON.parse(row.cart_json || '[]'),
    location: JSON.parse(row.location_json || '{}')
  };
}

function saveBotSession(session) {
  db.prepare(`
    INSERT INTO bot_sessions (jid, step, language, cart_json, location_json, updated_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(jid) DO UPDATE SET
      step = excluded.step,
      language = excluded.language,
      cart_json = excluded.cart_json,
      location_json = excluded.location_json,
      updated_at = CURRENT_TIMESTAMP
  `).run(
    session.jid,
    session.step || 'idle',
    session.language || 'bilingual',
    JSON.stringify(session.cart || []),
    JSON.stringify(session.location || {})
  );
}

module.exports = {
  db,
  getSettings,
  updateSettings,
  listFish,
  getFishById,
  createFish,
  updateFish,
  deleteFish,
  syncCatalogFish,
  createOrder,
  getOrderById,
  getOrderByCode,
  listOrders,
  updateOrderStatus,
  updateOrderPaymentStatus,
  deleteOrder,
  buildUpiUri,
  upsertCustomer,
  saveCustomer,
  setCustomerBroadcast,
  deleteCustomer,
  saveLidMapping,
  getPhoneForLid,
  listCustomers,
  getBotSession,
  saveBotSession
};

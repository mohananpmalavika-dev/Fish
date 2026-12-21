const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const db = require('./db');
const bot = require('./bot');
const { MASTER_FISH_CATALOG } = require('./fishCatalog');
const { handleIncomingPayload } = require('./botLogic');
const { generateUpiQrDataUrl, buildPaymentDetails } = require('./payment');
const { generateRateCardPng } = require('./rateCard');
const { formatPriceListMessage, formatStatusUpdateMessage, buildFishOrderUrl, getFishDisplayName } = require('./formatter');
const { transcribeAndInterpretVoice, isLocalVoiceEngineAvailable } = require('./voice');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.FISH_DATA_DIR || path.join(__dirname, '..', 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.use(express.json({ limit: '8mb' }));
app.use(
  express.static(path.join(__dirname, '..', 'public'), {
    index: false,
    setHeaders(res, filePath) {
      if (/\.(html|js|css)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    }
  })
);
app.use('/uploads', express.static(UPLOAD_DIR));

function sendStorefront(req, res) {
  const templatePath = path.join(__dirname, '..', 'public', 'order.html');
  const fishCode = typeof req.query.fish === 'string' ? req.query.fish : '';
  const fish = fishCode ? db.listFish().find(f => String(f.code) === fishCode) : null;
  if (!fish) return res.sendFile(templatePath);

  const settings = db.getSettings();
  const lang = ['en', 'ml', 'manglish', 'bilingual'].includes(req.query.lang) ? req.query.lang : 'bilingual';
  const orderUrl = buildFishOrderUrl(fish, settings, lang);
  const escapeMeta = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const title = `${getFishDisplayName(fish, lang)} · ₹${fish.price_per_kg}/kg | ${settings.stall_name || 'FreshCatch'}`;
  const description = fish.is_available
    ? 'Choose your weight or ₹ amount, select your cut, and order this fresh fish on WhatsApp.'
    : 'This fish is currently unavailable. Browse today’s available catch.';
  let imageUrl = '';
  if (orderUrl) {
    try {
      const image = new URL(fish.image_url || '/images/hero-catch.jpg', orderUrl);
      if (['http:', 'https:'].includes(image.protocol)) imageUrl = image.href;
    } catch {}
  }
  const metadata = [
    ['og:type', 'website'], ['og:title', title], ['og:description', description],
    ['og:url', orderUrl], ['og:image', imageUrl], ['og:image:alt', getFishDisplayName(fish, lang)]
  ].filter(([,value]) => value).map(([property,value]) => `<meta property="${property}" content="${escapeMeta(value)}" />`).join('\n');
  const html = fs.readFileSync(templatePath, 'utf8')
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeMeta(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*"\s*\/>/, () => `<meta name="description" content="${escapeMeta(description)}" />`)
    .replace('</head>', () => `${metadata}\n</head>`);
  res.setHeader('Cache-Control', 'no-store');
  return res.type('html').send(html);
}

app.get('/', sendStorefront);
app.get('/order', sendStorefront);

app.get('/admin', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// Master Kerala Fish Encyclopedia Catalog
app.get('/api/catalog', (_req, res) => {
  const existing = db.listFish();
  const enriched = MASTER_FISH_CATALOG.map((item) => {
    const match = existing.find(
      (f) => f.catalog_key === item.key || f.name_en.toLowerCase() === item.name_en.toLowerCase()
    );
    return {
      ...item,
      added: Boolean(match),
      fish_id: match?.id || null
    };
  });
  res.json(enriched);
});

app.post('/api/catalog/sync-all', (_req, res) => {
  const added = db.syncCatalogFish();
  res.json({ addedCount: added.length, added });
});

// Upload custom fish photo
app.post('/api/upload', (req, res) => {
  const { dataUrl } = req.body || {};
  const match = String(dataUrl || '').match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return res.status(400).json({ error: 'Valid PNG, JPG, or WEBP image dataUrl is required' });
  }
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 5 * 1024 * 1024) {
    return res.status(400).json({ error: 'Image must be smaller than 5 MB' });
  }
  const filename = `fish-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);
  res.status(201).json({ image_url: `/uploads/${filename}` });
});

// Settings
app.get('/api/settings', (_req, res) => {
  res.json({
    ...db.getSettings(),
    local_voice_available: isLocalVoiceEngineAvailable()
  });
});

app.put('/api/settings', (req, res) => {
  const updated = db.updateSettings(req.body || {});
  res.json(updated);
});

// Fish Catalog
app.get('/api/fish', (req, res) => {
  const onlyAvailable = req.query.available === '1' || req.query.available === 'true';
  res.json(db.listFish({ onlyAvailable }));
});

app.post('/api/fish', (req, res) => {
  const { name_en, price_per_kg } = req.body || {};
  if (!name_en || price_per_kg === undefined || Number.isNaN(Number(price_per_kg))) {
    return res.status(400).json({ error: 'name_en and numeric price_per_kg are required' });
  }
  try {
    const created = db.createFish(req.body);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/fish/:id', (req, res) => {
  const id = Number(req.params.id);
  try {
    const updated = db.updateFish(id, req.body || {});
    if (!updated) return res.status(404).json({ error: 'Fish item not found' });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/fish/:id', (req, res) => {
  const id = Number(req.params.id);
  const removed = db.deleteFish(id);
  if (!removed) return res.status(404).json({ error: 'Fish item not found' });
  res.json({ deleted: true });
});

// Orders
app.get('/api/orders', (req, res) => {
  const status = req.query.status ? String(req.query.status) : '';
  res.json(db.listOrders({ status }));
});

app.post('/api/orders', async (req, res) => {
  const body = req.body || {};
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return res.status(400).json({ error: 'Order must contain at least one fish item' });
  }
  try {
    const order = db.createOrder({
      source: body.source || 'web_order',
      customer_name: body.customer_name || '',
      customer_phone: body.customer_phone || '',
      customer_jid: body.customer_jid || '',
      items: body.items,
      delivery_address: body.delivery_address || '',
      latitude: body.latitude,
      longitude: body.longitude,
      maps_url: body.maps_url || '',
      notes: body.notes || '',
      payment_method: body.payment_method
    });
    const qrDataUrl = order.upi_uri ? await generateUpiQrDataUrl(order.upi_uri) : '';
    const settings = db.getSettings();
    res.status(201).json({ ...order, qrDataUrl, upi_id: settings.upi_id || '' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/orders/:id/payment', (req, res) => {
  const id = Number(req.params.id);
  const { payment_status } = req.body || {};
  if (!['paid', 'unpaid'].includes(payment_status)) {
    return res.status(400).json({ error: 'payment_status must be paid or unpaid' });
  }
  const order = db.updateOrderPaymentStatus(id, payment_status);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  res.json(order);
});

app.get('/api/payment/qr', async (req, res) => {
  try {
    const amount = Number(req.query.amount || 0);
    const orderCode = String(req.query.orderCode || '');
    const details = await buildPaymentDetails({ amount, orderCode });
    res.json(details);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Website AI Assistant Chat (same smart engine as WhatsApp Bot)
app.post('/api/chat', async (req, res) => {
  const { sessionId, message, location, language, name, phone } = req.body || {};
  const cleanId = String(sessionId || 'guest').replace(/[^a-zA-Z0-9_-]/g, '');
  const jid = `${phone ? phone.replace(/\D/g, '') : `web_${cleanId}`}@web.local`;

  try {
    const result = await handleIncomingPayload({
      jid,
      pushName: name || 'Website Visitor',
      text: message || '',
      location: location || null,
      language,
      source: 'web_chat'
    });

    let qrDataUrl = '';
    if (result.order && result.order.upi_uri) {
      qrDataUrl = await generateUpiQrDataUrl(result.order.upi_uri);
    }

    res.json({
      replies: result.replies || [],
      cart: result.session?.cart || [],
      order: result.order || null,
      qrDataUrl
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Website Voice Note AI Chat (same engine as WhatsApp Voice Ordering)
app.post('/api/chat/voice', async (req, res) => {
  const { sessionId, audioBase64, mimeType, location, language, name, phone } = req.body || {};
  if (!audioBase64 || typeof audioBase64 !== 'string') {
    return res.status(400).json({ error: 'audioBase64 is required' });
  }

  const cleanId = String(sessionId || 'guest').replace(/[^a-zA-Z0-9_-]/g, '');
  const jid = `${phone ? phone.replace(/\D/g, '') : `web_${cleanId}`}@web.local`;

  try {
    const cleanBase64 = audioBase64.includes(',') ? audioBase64.split(',').pop() : audioBase64;
    const audioBuffer = Buffer.from(cleanBase64, 'base64');
    if (!audioBuffer.length || audioBuffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: 'Audio clip must be between 1 byte and 5MB' });
    }

    const fishList = db.listFish({ onlyAvailable: true });
    const settings = db.getSettings();
    const voiceRes = await transcribeAndInterpretVoice(audioBuffer, mimeType || 'audio/webm', fishList, settings);

    if (!voiceRes.enabled) {
      return res.json({
        transcript: '',
        replies: [
          '🎙️ Please use Chrome/Edge mic dictation or type your order directly (e.g. "1kg ayila").'
        ],
        cart: [],
        order: null,
        qrDataUrl: '',
        voiceEnabled: false
      });
    }

    if (!voiceRes.commandText) {
      return res.json({
        transcript: voiceRes.transcript || '',
        replies: [
          '🎙️ Could not catch that clearly. Please speak again or type e.g. "1kg ayila" / "500g chemmeen".'
        ],
        cart: [],
        order: null,
        qrDataUrl: '',
        voiceEnabled: true
      });
    }

    const result = await handleIncomingPayload({
      jid,
      pushName: name || 'Website Visitor',
      text: voiceRes.commandText,
      location: location || null,
      language,
      source: 'web_chat'
    });

    let qrDataUrl = '';
    if (result.order && result.order.upi_uri) {
      qrDataUrl = await generateUpiQrDataUrl(result.order.upi_uri);
    }

    const replies = [...(result.replies || [])];
    if (voiceRes.transcript && replies.length > 0) {
      replies[0] = `🎙️ "${voiceRes.transcript}"\n\n${replies[0]}`;
    }

    res.json({
      transcript: voiceRes.transcript,
      commandText: voiceRes.commandText,
      replies,
      cart: result.session?.cart || [],
      order: result.order || null,
      qrDataUrl,
      voiceEnabled: true
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/orders/:id/status', async (req, res) => {
  const id = Number(req.params.id);
  const { status, notify_whatsapp } = req.body || {};
  const allowed = ['pending', 'confirmed', 'cleaning', 'out_for_delivery', 'delivered', 'cancelled'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: `Invalid status. Allowed: ${allowed.join(', ')}` });
  }

  const order = db.updateOrderStatus(id, status);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  let whatsappNotified = false;
  let notifyError = '';
  if (notify_whatsapp && (order.customer_jid || order.customer_phone)) {
    try {
      const target = order.customer_jid || order.customer_phone;
      await bot.sendWhatsAppText(target, formatStatusUpdateMessage(order));
      whatsappNotified = true;
    } catch (err) {
      notifyError = err.message;
    }
  }

  res.json({ order, whatsappNotified, notifyError });
});

app.post('/api/orders/:id/message', async (req, res) => {
  const id = Number(req.params.id);
  const { message } = req.body || {};
  if (!message || !String(message).trim()) {
    return res.status(400).json({ error: 'Message text is required' });
  }
  const order = db.getOrderById(id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const target = order.customer_jid || order.customer_phone;
  if (!target) {
    return res.status(400).json({ error: 'No WhatsApp JID or phone number available for this order' });
  }

  try {
    const result = await bot.sendWhatsAppText(target, String(message).trim());
    res.json({ sent: true, jid: result.jid });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/orders/:id', (req, res) => {
  const id = Number(req.params.id);
  const deleted = db.deleteOrder(id);
  if (!deleted) return res.status(404).json({ error: 'Order not found' });
  res.json({ deleted: true });
});

// Customers
app.get('/api/customers', (_req, res) => {
  res.json(db.listCustomers());
});

app.post('/api/customers', (req, res) => {
  const { phone, name, address, opt_in_broadcast } = req.body || {};
  try {
    const customer = db.saveCustomer({
      phone,
      name: name || '',
      address: address || '',
      opt_in_broadcast: opt_in_broadcast !== undefined ? opt_in_broadcast : 1
    });
    res.status(201).json(customer);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/customers/:phone/broadcast', (req, res) => {
  const { opt_in_broadcast } = req.body || {};
  const updated = db.setCustomerBroadcast(req.params.phone, Boolean(opt_in_broadcast));
  if (!updated) return res.status(404).json({ error: 'Customer not found' });
  res.json(updated);
});

app.delete('/api/customers', (req, res) => {
  const deleted = db.deleteCustomer(req.query.phone);
  if (!deleted) return res.status(404).json({ error: 'Customer not found' });
  res.json({ deleted: true });
});

app.delete('/api/customers/:phone', (req, res) => {
  const deleted = db.deleteCustomer(req.params.phone);
  if (!deleted) return res.status(404).json({ error: 'Customer not found' });
  res.json({ deleted: true });
});

// Price List Broadcast Generator
app.get('/api/broadcast/rate-card.png', (_req, res) => {
  try {
    const pngBuffer = generateRateCardPng(db.listFish({ onlyAvailable: true }), db.getSettings());
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    res.send(pngBuffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/broadcast/preview', (req, res) => {
  const settings = db.getSettings();
  const lang = String(req.query.lang || settings.default_language || 'bilingual');
  const includeOrderLink = req.query.includeLink !== '0';
  const fishList = db.listFish({ onlyAvailable: true });
  const message = formatPriceListMessage(fishList, settings, lang, { includeOrderLink });
  res.json({ message, availableCount: fishList.length, lang });
});

app.post('/api/broadcast/send-cards', async (req, res) => {
  const { phones, fishIds, lang, saveAsMenuDefault = true } = req.body || {};
  if (!Array.isArray(fishIds) || fishIds.length === 0) {
    return res.status(400).json({ error: 'Select at least one fish to send' });
  }

  if (saveAsMenuDefault) {
    db.updateSettings({ featured_fish_ids: JSON.stringify(fishIds.map(Number)) });
  }

  let targets = Array.isArray(phones) ? phones.filter(Boolean) : [];
  if (targets.length === 0) {
    targets = db
      .listCustomers()
      .filter((c) => c.opt_in_broadcast && (c.jid || c.phone))
      .map((c) => c.jid || c.phone);
  }
  if (targets.length === 0) {
    return res.status(400).json({ error: 'No target customers found' });
  }

  try {
    const settings = db.getSettings();
    const result = await bot.broadcastFishCards(
      targets,
      fishIds,
      lang || settings.default_language || 'bilingual'
    );
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/broadcast/featured', (req, res) => {
  const { fishIds } = req.body || {};
  const cleanIds = Array.isArray(fishIds) ? fishIds.map(Number).filter((n) => n > 0) : [];
  const updated = db.updateSettings({ featured_fish_ids: JSON.stringify(cleanIds) });
  res.json(updated);
});

app.post('/api/broadcast/send', async (req, res) => {
  const { phones, message, includeImage = false } = req.body || {};
  if (!message || !String(message).trim()) {
    return res.status(400).json({ error: 'Broadcast message is required' });
  }

  let targets = Array.isArray(phones) ? phones.filter(Boolean) : [];
  if (targets.length === 0) {
    targets = db
      .listCustomers()
      .filter((c) => c.opt_in_broadcast && (c.jid || c.phone))
      .map((c) => c.jid || c.phone);
  }

  if (targets.length === 0) {
    return res.status(400).json({ error: 'No target customers found' });
  }

  try {
    let result;
    if (includeImage) {
      const pngBuffer = generateRateCardPng(db.listFish({ onlyAvailable: true }), db.getSettings());
      result = await bot.broadcastImage(targets, pngBuffer, String(message));
    } else {
      result = await bot.broadcastText(targets, String(message));
    }
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/customers/send-menu', async (req, res) => {
  const { phone, jid, message, fishIds, mode = 'cards', includeImage = false } = req.body || {};
  const target = jid || phone;
  if (!target) {
    return res.status(400).json({ error: 'Customer phone or JID is required' });
  }
  const settings = db.getSettings();
  const fishList = db.listFish({ onlyAvailable: true });
  const text =
    message && String(message).trim()
      ? String(message).trim()
      : formatPriceListMessage(fishList, settings, settings.default_language || 'bilingual');

  try {
    if (mode === 'cards') {
      const items = bot.getSelectedMenuFish(fishIds);
      const result = await bot.sendFishCardsToTarget(
        target,
        items,
        settings,
        settings.default_language || 'bilingual'
      );
      return res.json(result);
    }
    const result = includeImage
      ? await bot.sendWhatsAppImage(target, generateRateCardPng(fishList, settings), text)
      : await bot.sendWhatsAppText(target, text);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// WhatsApp Bot Lifecycle
app.get('/api/bot/status', (_req, res) => {
  res.json(bot.getBotStatus());
});

app.post('/api/bot/start', async (_req, res) => {
  const status = await bot.startBot();
  res.json(status);
});

app.post('/api/bot/logout', async (_req, res) => {
  const status = await bot.logoutBot();
  res.json(status);
});

function startServer(port = PORT) {
  const server = app.listen(port, () => {
    console.log(`FreshCatch Fish Stall running at http://localhost:${port}`);
    console.log(`Customer Web Order Page: http://localhost:${port}/order`);
    // Auto-reconnect if session already saved
    if (bot.getBotStatus().hasAuthSaved) {
      bot.startBot().catch((err) => console.error('Auto-start bot failed:', err));
    }
  });
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };

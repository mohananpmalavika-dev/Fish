const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const testDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fish-test-'));
process.env.FISH_DATA_DIR = testDataDir;

const db = require('../src/db');
const { parseOrderItemsText, formatPriceListMessage, formatSingleFishCardCaption } = require('../src/formatter');
const { handleIncomingPayload } = require('../src/botLogic');
const {
  normalizeAudioMime,
  parseVoiceJsonResponse,
  normalizeTranscriptToCommand,
  transcribeAndInterpretVoice
} = require('../src/voice');
const { startServer } = require('../src/server');
const testFishOrderCards = require('./fishOrderCard.test');

async function runTests() {
  console.log('1. Testing database seed & fish CRUD...');
  const initialFish = db.listFish();
  assert.ok(initialFish.length >= 26, 'Expected full 26-fish catalog seeded');

  const tempFish = db.createFish({
    code: '99',
    name_en: 'Test Pomfret',
    name_ml: 'ആവോലി',
    name_manglish: 'Avoli',
    price_per_kg: 700,
    cleaning_fee_per_kg: 25,
    stock_kg: 10
  });
  assert.equal(tempFish.name_en, 'Test Pomfret');
  const updatedFish = db.updateFish(tempFish.id, { price_per_kg: 720 });
  assert.equal(updatedFish.price_per_kg, 720);
  assert.equal(db.deleteFish(tempFish.id), true);

  console.log('2. Testing bilingual / Manglish / Malayalam order parser...');
  const fishList = db.listFish({ onlyAvailable: true });

  const parsed1 = parseOrderItemsText('1 1kg, 4 500g', fishList);
  assert.equal(parsed1.length, 2);
  assert.equal(parsed1[0].code, '1');
  assert.equal(parsed1[0].qty_kg, 1);
  assert.equal(parsed1[1].code, '4');
  assert.equal(parsed1[1].qty_kg, 0.5);

  const parsed2 = parseOrderItemsText('Ayila 1.5kg curry cut', fishList);
  assert.equal(parsed2.length, 1);
  assert.equal(parsed2[0].name_manglish, 'Ayila');
  assert.equal(parsed2[0].qty_kg, 1.5);
  assert.equal(parsed2[0].cut_type, 'curry_cut');

  const parsed3 = parseOrderItemsText('മത്തി അര കിലോ whole', fishList);
  assert.equal(parsed3.length, 1);
  assert.equal(parsed3[0].code, '1');
  assert.equal(parsed3[0].qty_kg, 0.5);
  assert.equal(parsed3[0].cut_type, 'whole');

  // Ordering by Rupee amount
  const parsedAmt = parseOrderItemsText('1 ₹200, ayila 140rs', fishList);
  assert.equal(parsedAmt.length, 2);
  assert.equal(parsedAmt[0].requested_amount, 200);
  assert.equal(parsedAmt[0].line_total, 200);
  assert.equal(parsedAmt[0].qty_kg, 1); // 200 / (180 + 20) = 1.0 kg
  assert.equal(parsedAmt[1].requested_amount, 140);
  assert.equal(parsedAmt[1].qty_kg, 0.5); // 140 / (260 + 20) = 0.5 kg

  const cardCap = formatSingleFishCardCaption(fishList[0], { public_order_url: 'https://example.com' }, 'bilingual');
  assert.ok(cardCap.includes('?fish=1'));
  assert.ok(cardCap.includes('₹200'));
  await testFishOrderCards(fishList[0]);

  console.log('3. Testing WhatsApp bot conversation flow, AI advisor & UPI QR...');
  db.updateSettings({ upi_id: 'freshcatch@okaxis', upi_payee_name: 'FreshCatch Harbour' });

  const testJid = '919999988888@s.whatsapp.net';
  const menuRes = await handleIncomingPayload({ jid: testJid, pushName: 'Arun', text: 'menu' });
  assert.equal(menuRes.replies.length, 1);
  assert.equal(menuRes.sendRateCard, true);
  assert.ok(menuRes.replies[0].includes('Sardine'));

  // Question should NOT accidentally add fish to cart
  const qRes = await handleIncomingPayload({ jid: testJid, pushName: 'Arun', text: 'Ayila rate ethraya?' });
  assert.ok(qRes.replies[0].includes('260'));
  assert.equal(db.getBotSession(testJid).cart.length, 0);

  const curryRes = await handleIncomingPayload({ jid: testJid, pushName: 'Arun', text: 'Best fish for curry?' });
  assert.ok(curryRes.replies[0].includes('Curry'));

  const pickRes = await handleIncomingPayload({ jid: testJid, pushName: 'Arun', text: '2 1kg curry cut' });
  assert.equal(pickRes.replies.length, 1);
  assert.ok(pickRes.replies[0].includes('Location'));

  const locRes = await handleIncomingPayload({
    jid: testJid,
    pushName: 'Arun',
    location: { latitude: 9.9816, longitude: 76.2999, name: 'Kakkanad' }
  });
  assert.ok(locRes.order, 'Order should be created upon receiving WhatsApp location pin');
  assert.equal(locRes.order.source, 'whatsapp_bot');
  assert.equal(locRes.order.maps_url, 'https://www.google.com/maps?q=9.9816,76.2999');
  assert.equal(locRes.order.items[0].cut_type, 'curry_cut');
  assert.ok(locRes.order.upi_uri.includes('freshcatch%40okaxis'));
  assert.ok(locRes.replies[0].includes(locRes.order.order_code));

  // Verify LID message with phoneOverride stores real phone
  const lidJid = '12345678901234@lid';
  await handleIncomingPayload({ jid: lidJid, pushName: 'LidUser', text: '1 1kg', phoneOverride: '919876543219' });
  const lidOrder = await handleIncomingPayload({
    jid: lidJid,
    pushName: 'LidUser',
    text: 'Edappally House',
    phoneOverride: '919876543219'
  });
  assert.equal(lidOrder.order.customer_phone, '919876543219');
  assert.equal(lidOrder.order.customer_jid, lidJid);

  // Verify LID backfill updates existing LID orders when mapping is discovered later
  const lid2 = '55556666777788@lid';
  await handleIncomingPayload({ jid: lid2, pushName: 'LateLid', text: '1 1kg' });
  const lateOrderRes = await handleIncomingPayload({ jid: lid2, pushName: 'LateLid', text: 'Aluva Town' });
  assert.equal(lateOrderRes.order.customer_phone, '55556666777788');
  db.saveLidMapping(lid2, '919876543222@s.whatsapp.net');
  const backfilled = db.getOrderById(lateOrderRes.order.id);
  assert.equal(backfilled.customer_phone, '919876543222');

  // Verify repeat customer (Arun) ordering by Rs amount + "yes" auto-attaches saved GPS location
  const repeatPick = await handleIncomingPayload({ jid: testJid, pushName: 'Arun', text: '1 ₹200' });
  assert.ok(repeatPick.replies[0].includes('Saved Location'));
  const repeatYes = await handleIncomingPayload({ jid: testJid, pushName: 'Arun', text: 'yes' });
  assert.ok(repeatYes.order);
  assert.equal(repeatYes.order.total_amount, 200);
  assert.equal(repeatYes.order.maps_url, 'https://www.google.com/maps?q=9.9816,76.2999');

  console.log('4. Testing price list generator...');
  const msgMl = formatPriceListMessage(fishList, db.getSettings(), 'ml');
  assert.ok(msgMl.includes('ഇന്നത്തെ ഫ്രഷ് മീൻ'));

  console.log('5. Testing Express HTTP server, Storefront, Admin, AI Chat & UPI QR...');
  const server = startServer(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);

    const htmlStorefront = await fetch(`${baseUrl}/`).then((r) => r.text());
    assert.ok(htmlStorefront.includes('FreshCatch AI Assistant'));

    const htmlOrder = await fetch(`${baseUrl}/order`).then((r) => r.text());
    assert.ok(htmlOrder.includes('Share GPS'));
    const fishPage = await fetch(`${baseUrl}/order?fish=1&lang=ml`).then(r => r.text());
    assert.ok(fishPage.includes('property="og:image"'));
    assert.ok(fishPage.includes('/images/fish/mathi.jpg'));
    assert.ok(fishPage.includes('lang=ml'));

    const htmlAdmin = await fetch(`${baseUrl}/admin`).then((r) => r.text());
    assert.ok(htmlAdmin.includes('Customer Storefront'));

    const catalog = await fetch(`${baseUrl}/api/catalog`).then((r) => r.json());
    assert.ok(catalog.length >= 26, 'Master catalog should have >= 26 fish');
    assert.ok(catalog.every((c) => c.name_en && c.name_ml && c.image_url));
    const mathiImgRes = await fetch(`${baseUrl}${catalog[0].image_url}`);
    assert.equal(mathiImgRes.status, 200);
    const avoliImgRes = await fetch(`${baseUrl}${catalog[7].image_url}`);
    assert.equal(avoliImgRes.status, 200);

    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const uploadRes = await fetch(`${baseUrl}/api/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl: tinyPng })
    }).then((r) => r.json());
    assert.ok(uploadRes.image_url.startsWith('/uploads/fish-'));
    const uploadedImgRes = await fetch(`${baseUrl}${uploadRes.image_url}`);
    assert.equal(uploadedImgRes.status, 200);

    const qrRes = await fetch(`${baseUrl}/api/payment/qr?amount=450&orderCode=ORD-999`).then((r) => r.json());
    assert.ok(qrRes.qrDataUrl.startsWith('data:image/png;base64,'));
    assert.ok(qrRes.upiUri.includes('am=450.00'));

    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: 's1', message: '1 1kg curry cut' })
    }).then((r) => r.json());
    assert.equal(chatRes.cart.length, 1);

    const apiOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'web_order',
        customer_name: 'Meera',
        customer_phone: '9876543211',
        items: [{ fish_id: fishList[0].id, qty_kg: 2, cut_type: 'cleaned' }],
        delivery_address: 'Edappally Toll',
        latitude: 10.0261,
        longitude: 76.3125
      })
    });
    assert.equal(apiOrderRes.status, 201);
    const createdOrder = await apiOrderRes.json();
    assert.equal(createdOrder.maps_url, 'https://www.google.com/maps?q=10.0261,76.3125');
    assert.ok(createdOrder.qrDataUrl.startsWith('data:image/png;base64,'));

    const payRes = await fetch(`${baseUrl}/api/orders/${createdOrder.id}/payment`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_status: 'paid' })
    }).then((r) => r.json());
    assert.equal(payRes.payment_status, 'paid');

    const statusRes = await fetch(`${baseUrl}/api/orders/${createdOrder.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'confirmed', notify_whatsapp: false })
    });
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.order.status, 'confirmed');

    const msgEmptyRes = await fetch(`${baseUrl}/api/orders/${createdOrder.id}/message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '' })
    });
    assert.equal(msgEmptyRes.status, 400);

    const delOrderRes = await fetch(`${baseUrl}/api/orders/${createdOrder.id}`, {
      method: 'DELETE'
    }).then((r) => r.json());
    assert.equal(delOrderRes.deleted, true);

    const delOrderMissing = await fetch(`${baseUrl}/api/orders/${createdOrder.id}`, {
      method: 'DELETE'
    });
    assert.equal(delOrderMissing.status, 404);

    const preview = await fetch(`${baseUrl}/api/broadcast/preview?lang=manglish`).then((r) => r.json());
    assert.ok(preview.message.includes('Innathe Fresh Fish'));

    const rcRes = await fetch(`${baseUrl}/api/broadcast/rate-card.png`);
    assert.equal(rcRes.status, 200);
    assert.equal(rcRes.headers.get('content-type'), 'image/png');
    const rcBuf = Buffer.from(await rcRes.arrayBuffer());
    assert.equal(rcBuf[0], 0x89);
    assert.equal(rcBuf[1], 0x50); // PNG signature

    const featRes = await fetch(`${baseUrl}/api/broadcast/featured`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fishIds: [1, 2, 3] })
    }).then((r) => r.json());
    assert.equal(featRes.featured_fish_ids, '[1,2,3]');

    // Customer add (including leading 0 like 09876500001), broadcast toggle & remove
    const addedCust = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Suresh', phone: '09876500001', address: 'Kakkanad' })
    }).then((r) => r.json());
    assert.equal(addedCust.phone, '919876500001');

    // Website order with 10-digit phone also saves normalized 91... customer
    const webCustList = await fetch(`${baseUrl}/api/customers`).then((r) => r.json());
    assert.ok(webCustList.some((c) => c.phone === '919876543211'));

    const mutedCust = await fetch(`${baseUrl}/api/customers/${addedCust.phone}/broadcast`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ opt_in_broadcast: false })
    }).then((r) => r.json());
    assert.equal(mutedCust.opt_in_broadcast, 0);

    const delCust = await fetch(`${baseUrl}/api/customers/${addedCust.phone}`, {
      method: 'DELETE'
    }).then((r) => r.json());
    assert.equal(delCust.deleted, true);

    console.log('5. Testing voice ordering helpers & API...');
    assert.equal(normalizeAudioMime('audio/ogg; codecs=opus'), 'audio/ogg');
    assert.equal(normalizeAudioMime('audio/mp3'), 'audio/mpeg');
    assert.equal(normalizeAudioMime('audio/webm;codecs=opus'), 'audio/webm');

    const parsedVoice = parseVoiceJsonResponse('```json\n{"transcript":"oru kilo ayila curry cut","command_text":"1 1kg curry cut"}\n```');
    assert.equal(parsedVoice.transcript, 'oru kilo ayila curry cut');
    assert.equal(parsedVoice.commandText, '1 1kg curry cut');

    const noKeyVoice = await transcribeAndInterpretVoice(Buffer.from('dummy'), 'audio/ogg', db.listFish(), { gemini_api_key: '' });
    assert.equal(noKeyVoice.enabled, false);

    // Offline transcript normalizer tests (English, Manglish, Malayalam)
    const fishRows = db.listFish();
    assert.equal(normalizeTranscriptToCommand('Two kilos ayila curry cut please', fishRows), '2 kg ayila curry cut');
    assert.equal(normalizeTranscriptToCommand('Oru kilo naimeen fry cut venam', fishRows), '1 kg neymeen fry cut');
    assert.equal(normalizeTranscriptToCommand('അര കിലോ ചെമ്മീൻ', fishRows), '0.5 kg ചെമ്മീൻ');
    assert.equal(normalizeTranscriptToCommand('Ayila 200 rupees', fishRows), 'Ayila ₹200');
    assert.equal(normalizeTranscriptToCommand('Sheri', fishRows), 'yes');
    assert.equal(normalizeTranscriptToCommand('Send today menu', fishRows), 'menu');

    const spokenRupeeOrder = parseOrderItemsText(
      normalizeTranscriptToCommand('Ayila 200 rupees', fishRows),
      fishRows
    );
    assert.equal(spokenRupeeOrder.length, 1);
    assert.equal(spokenRupeeOrder[0].line_total, 200);

    // Verify normalized voice transcripts parse cleanly into real orders
    const parsedFromSpoken = parseOrderItemsText(
      normalizeTranscriptToCommand('Oru kilo aila curry cut, five hundred grams chemeen', fishRows),
      fishRows
    );
    assert.equal(parsedFromSpoken.length, 2);
    assert.equal(parsedFromSpoken[0].qty_kg, 1);
    assert.equal(parsedFromSpoken[0].cut_type, 'curry_cut');
    assert.equal(parsedFromSpoken[1].qty_kg, 0.5);

    const voiceMissingRes = await fetch(`${baseUrl}/api/chat/voice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    assert.equal(voiceMissingRes.status, 400);

    const voiceNoKeyRes = await fetch(`${baseUrl}/api/chat/voice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'voice-test',
        audioBase64: Buffer.from('fake-audio').toString('base64'),
        mimeType: 'audio/ogg'
      })
    }).then((r) => r.json());
    assert.equal(voiceNoKeyRes.voiceEnabled, false);
    assert.ok(voiceNoKeyRes.replies[0].includes('mic dictation'));
  } finally {
    server.close();
    db.db.close();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  }

  console.log('ALL TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

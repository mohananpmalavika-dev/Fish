const fs = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  downloadMediaMessage
} = require('@whiskeysockets/baileys');

const { handleIncomingPayload } = require('./botLogic');
const { generateUpiQrBuffer } = require('./payment');
const { createFishOrderMessage } = require('./fishOrderCard');
const { transcribeAndInterpretVoice } = require('./voice');
const db = require('./db');

const AUTH_DIR = path.join(__dirname, '..', 'data', 'wa_auth');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const DATA_DIR = process.env.FISH_DATA_DIR || path.join(__dirname, '..', 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

function readFishImageBuffer(imageUrl) {
  if (!imageUrl) return null;
  let filePath = '';
  if (imageUrl.startsWith('/uploads/')) {
    filePath = path.join(UPLOAD_DIR, path.basename(imageUrl));
  } else if (imageUrl.startsWith('/')) {
    filePath = path.join(PUBLIC_DIR, imageUrl.slice(1));
  }
  if (!filePath || !fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath);
}

function getSelectedMenuFish(fishIds = null) {
  const available = db.listFish({ onlyAvailable: true });
  if (Array.isArray(fishIds) && fishIds.length > 0) {
    const idSet = new Set(fishIds.map((x) => Number(x)));
    const picked = available.filter((f) => idSet.has(f.id));
    if (picked.length > 0) return picked;
  }
  const settings = db.getSettings();
  if (settings.featured_fish_ids) {
    try {
      const savedIds = JSON.parse(settings.featured_fish_ids);
      if (Array.isArray(savedIds) && savedIds.length > 0) {
        const idSet = new Set(savedIds.map((x) => Number(x)));
        const picked = available.filter((f) => idSet.has(f.id));
        if (picked.length > 0) return picked;
      }
    } catch {
      // ignore invalid JSON
    }
  }
  return available.slice(0, 5);
}

const state = {
  status: 'disconnected', // disconnected | connecting | qr | connected
  qrDataUrl: '',
  phone: '',
  lastError: '',
  sock: null,
  starting: false
};

function getBotStatus() {
  return {
    status: state.status,
    qrDataUrl: state.qrDataUrl,
    phone: state.phone,
    lastError: state.lastError,
    hasAuthSaved: fs.existsSync(path.join(AUTH_DIR, 'creds.json'))
  };
}

function toJid(jidOrPhone) {
  const s = String(jidOrPhone || '').trim();
  if (!s) return '';
  if (s.includes('@')) return s;
  let digits = s.replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length === 10) digits = `91${digits}`;
  return digits ? `${digits}@s.whatsapp.net` : '';
}

function unwrapMessage(m) {
  let inner = m;
  for (let i = 0; i < 6 && inner; i++) {
    const next =
      inner.ephemeralMessage?.message ||
      inner.viewOnceMessage?.message ||
      inner.viewOnceMessageV2?.message ||
      inner.viewOnceMessageV2Extension?.message ||
      inner.documentWithCaptionMessage?.message ||
      inner.editedMessage?.message;
    if (!next) break;
    inner = next;
  }
  return inner || m;
}

function extractMessageContent(msg) {
  const m = msg.message;
  if (!m) return { text: '', location: null, audioMessage: null };

  const inner = unwrapMessage(m);

  const text =
    inner.conversation ||
    inner.extendedTextMessage?.text ||
    inner.imageMessage?.caption ||
    inner.videoMessage?.caption ||
    inner.buttonsResponseMessage?.selectedDisplayText ||
    inner.listResponseMessage?.title ||
    '';

  const locMsg = inner.locationMessage || inner.liveLocationMessage || null;
  const location = locMsg
    ? {
        latitude: Number(locMsg.degreesLatitude),
        longitude: Number(locMsg.degreesLongitude),
        name: locMsg.name || '',
        address: locMsg.address || ''
      }
    : null;

  const audioMessage = inner.audioMessage || null;

  return { text, location, audioMessage };
}

async function startBot() {
  if (state.starting || state.status === 'connected') {
    return getBotStatus();
  }

  state.starting = true;
  state.status = 'connecting';
  state.lastError = '';
  state.qrDataUrl = '';

  try {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    const { state: authState, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

    let version;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
    } catch {
      version = undefined;
    }

    const sock = makeWASocket({
      version,
      auth: authState,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: ['FreshCatch Fish Stall', 'Chrome', '1.0.0'],
      syncFullHistory: true
    });

    state.sock = sock;

    sock.ev.on('creds.update', saveCreds);

    const recordContacts = (contacts = []) => {
      for (const c of contacts) {
        if (!c) continue;
        if (c.lid && c.id && c.id.endsWith('@s.whatsapp.net')) {
          db.saveLidMapping(c.lid, c.id);
        } else if (c.id && c.id.endsWith('@lid') && (c.phoneNumber || c.pn)) {
          db.saveLidMapping(c.id, c.phoneNumber || c.pn);
        }
      }
    };

    sock.ev.on('contacts.upsert', recordContacts);
    sock.ev.on('contacts.update', recordContacts);
    sock.ev.on('messaging-history.set', ({ contacts }) => recordContacts(contacts));
    sock.ev.on('chats.phoneNumberShare', ({ lid, jid }) => {
      if (lid && jid) db.saveLidMapping(lid, jid);
    });

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          state.qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
          state.status = 'qr';
        } catch (err) {
          state.lastError = `QR error: ${err.message}`;
        }
      }

      if (connection === 'open') {
        state.status = 'connected';
        state.qrDataUrl = '';
        state.lastError = '';
        state.starting = false;
        const rawId = sock.user?.id || '';
        state.phone = rawId.split('@')[0].split(':')[0];
        if (sock.user?.lid && rawId) {
          db.saveLidMapping(sock.user.lid, rawId);
        }

        // Resolve LID <-> PN mappings for any saved customers & backfill past LID orders
        const customerPhones = db
          .listCustomers()
          .filter((c) => c.phone && c.phone.length >= 10 && c.phone.length <= 13 && !String(c.jid).endsWith('@lid'))
          .map((c) => c.phone);
        if (customerPhones.length > 0 && typeof sock.onWhatsApp === 'function') {
          sock
            .onWhatsApp(...customerPhones)
            .then((resArr) => {
              if (Array.isArray(resArr)) {
                for (const item of resArr) {
                  if (item?.lid && item?.jid) {
                    db.saveLidMapping(item.lid, item.jid);
                  }
                }
              }
            })
            .catch(() => {});
        }
      }

      if (connection === 'close') {
        state.starting = false;
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;

        if (isLoggedOut) {
          state.status = 'disconnected';
          state.qrDataUrl = '';
          state.phone = '';
          state.sock = null;
          state.lastError = 'Logged out from WhatsApp. Click Connect to scan a new QR code.';
          fs.rmSync(AUTH_DIR, { recursive: true, force: true });
        } else {
          state.status = 'connecting';
          state.lastError = lastDisconnect?.error?.message || 'Reconnecting...';
          setTimeout(() => {
            if (state.status !== 'connected') {
              startBot();
            }
          }, 3000);
        }
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const msg of messages) {
        try {
          if (!msg.message || msg.key.fromMe) continue;
          const jid = msg.key.remoteJid;
          if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast') continue;

          let { text, location, audioMessage } = extractMessageContent(msg);
          const senderPn = msg.key.senderPn || msg.key.participantPn || '';
          const phoneOverride = senderPn ? senderPn.split('@')[0].split(':')[0].replace(/\D/g, '') : '';
          if (jid.endsWith('@lid') && phoneOverride) {
            db.saveLidMapping(jid, phoneOverride);
          }

          let voicePrefix = '';
          if (!text && !location && audioMessage) {
            try {
              await sock.sendPresenceUpdate('composing', jid).catch(() => {});
              const audioBuf = await downloadMediaMessage(
                msg,
                'buffer',
                {},
                { logger: pino({ level: 'silent' }), reuploadRequest: sock.updateMediaMessage }
              );
              console.log(
                `[WA VOICE IN] from=${jid} mime=${audioMessage.mimetype || 'unknown'} ptt=${Boolean(
                  audioMessage.ptt
                )} bytes=${audioBuf ? audioBuf.length : 0}`
              );
              if (!audioBuf || audioBuf.length === 0) {
                throw new Error('Downloaded empty audio buffer from WhatsApp');
              }
              const voiceRes = await transcribeAndInterpretVoice(
                audioBuf,
                audioMessage.mimetype || 'audio/ogg',
                db.listFish({ onlyAvailable: true }),
                db.getSettings()
              );
              console.log(
                `[WA VOICE OUT] from=${jid} engine=${voiceRes.engine || 'none'} enabled=${
                  voiceRes.enabled
                } transcript=${JSON.stringify(voiceRes.transcript)} cmd=${JSON.stringify(
                  voiceRes.commandText
                )}`
              );
              if (!voiceRes.enabled) {
                const s = db.getSettings();
                const link = s.public_order_url ? `\n🌐 Order online: ${s.public_order_url}` : '';
                await sock.sendMessage(
                  jid,
                  {
                    text: `🎙️ Voice engine is warming up! Please reply e.g. \`1 500g\` or \`1 ₹200\` to order right now!${link}`
                  },
                  { quoted: msg }
                );
                continue;
              }
              if (!voiceRes.commandText) {
                await sock.sendMessage(
                  jid,
                  {
                    text: '🎙️ Sorry, could not hear clearly. Please send the voice note again or type e.g. `1 500g`.'
                  },
                  { quoted: msg }
                );
                continue;
              }
              text = voiceRes.commandText;
              if (voiceRes.transcript) {
                voicePrefix = `🎙️ _"${voiceRes.transcript}"_\n\n`;
              }
            } catch (vErr) {
              console.error('[WA VOICE ERR]', jid, vErr.message);
              await sock.sendMessage(
                jid,
                {
                  text: '🎙️ Could not process voice note right now. Please type e.g. `1 500g` or `1 ₹200`.'
                },
                { quoted: msg }
              );
              continue;
            }
          }

          const { replies, order, sendRateCard } = await handleIncomingPayload({
            jid,
            pushName: msg.pushName || '',
            text,
            location,
            source: 'whatsapp_bot',
            phoneOverride
          });

          if (voicePrefix && replies.length > 0 && !sendRateCard) {
            replies[0] = voicePrefix + replies[0];
          }

          if (sendRateCard && replies.length > 0) {
            try {
              const settings = db.getSettings();
              const selectedFish = getSelectedMenuFish();
              const sessionLang = db.getBotSession(jid).language || settings.default_language || 'bilingual';
              await sendFishCardsToTarget(jid, selectedFish, settings, sessionLang, msg);
            } catch (rcErr) {
              console.warn('[WA IndividualCards fallback]', rcErr.message);
              for (const replyText of replies) {
                await sock.sendMessage(jid, { text: replyText }, { quoted: msg });
              }
            }
          } else {
            for (const replyText of replies) {
              await sock.sendMessage(jid, { text: replyText }, { quoted: msg });
            }
          }

          if (order && order.upi_uri) {
            const qrBuffer = await generateUpiQrBuffer(order.upi_uri);
            if (qrBuffer) {
              const settings = db.getSettings();
              await sock.sendMessage(jid, {
                image: qrBuffer,
                caption: `💳 *Scan & Pay ₹${order.total_amount}* for ${order.order_code}\nUPI ID: \`${settings.upi_id}\`\n_(GPay / PhonePe / Paytm)_`
              });
            }
          }
        } catch (err) {
          console.error('Bot message error:', err);
        }
      }
    });

    return getBotStatus();
  } catch (err) {
    state.starting = false;
    state.status = 'disconnected';
    state.lastError = err.message;
    return getBotStatus();
  }
}

async function logoutBot() {
  try {
    if (state.sock) {
      await state.sock.logout().catch(() => {});
      state.sock.end?.();
    }
  } finally {
    state.sock = null;
    state.status = 'disconnected';
    state.qrDataUrl = '';
    state.phone = '';
    state.lastError = '';
    state.starting = false;
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  }
  return getBotStatus();
}

async function sendWhatsAppPayload(jidOrPhone, messageContent) {
  if (state.status !== 'connected' || !state.sock) {
    throw new Error('WhatsApp bot is not connected');
  }
  let jid = toJid(jidOrPhone);
  if (!jid) throw new Error('Invalid phone or JID');

  let lidFallback = '';
  if (jid.endsWith('@s.whatsapp.net') && typeof state.sock.onWhatsApp === 'function') {
    const digits = jid.split('@')[0];
    try {
      const resArr = await state.sock.onWhatsApp(digits);
      console.log('[WA onWhatsApp]', digits, JSON.stringify(resArr));
      if (Array.isArray(resArr)) {
        const check = resArr[0];
        if (!check || check.exists === false) {
          throw new Error(`Number ${digits} is not registered on WhatsApp`);
        }
        if (check.jid) jid = check.jid;
        if (check.lid) {
          lidFallback = check.lid;
          if (check.jid) db.saveLidMapping(check.lid, check.jid);
        }
      }
    } catch (err) {
      if (err.message.includes('not registered on WhatsApp')) throw err;
      console.warn('[WA onWhatsApp warn]', digits, err.message);
    }
  }

  try {
    console.log('[WA SEND]', jid);
    const sentMsg = await state.sock.sendMessage(jid, messageContent);
    console.log('[WA SENT OK]', jid, sentMsg?.key?.id || '');
    return { jid, sent: true, messageId: sentMsg?.key?.id || '' };
  } catch (err) {
    console.error('[WA SEND ERR]', jid, err?.message, JSON.stringify(err?.output || {}));
    if (lidFallback && /bad-request/i.test(String(err?.message || ''))) {
      console.log('[WA RETRY LID]', lidFallback);
      const sentMsg = await state.sock.sendMessage(lidFallback, messageContent);
      console.log('[WA SENT OK LID]', lidFallback, sentMsg?.key?.id || '');
      return { jid: lidFallback, sent: true, messageId: sentMsg?.key?.id || '' };
    }
    throw err;
  }
}

async function sendWhatsAppText(jidOrPhone, text) {
  return sendWhatsAppPayload(jidOrPhone, { text });
}

async function sendWhatsAppImage(jidOrPhone, imageBuffer, caption = '') {
  return sendWhatsAppPayload(jidOrPhone, { image: imageBuffer, caption });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function broadcastContent(targets, messageContent) {
  if (state.status !== 'connected' || !state.sock) {
    throw new Error('WhatsApp bot is not connected');
  }
  const results = { sent: [], failed: [] };
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    try {
      const res = await sendWhatsAppPayload(target, messageContent);
      results.sent.push(res.jid);
    } catch (err) {
      results.failed.push({ target, error: err.message });
    }
    if (i < targets.length - 1) {
      await sleep(1600);
    }
  }
  return results;
}

async function broadcastText(targets, text) {
  return broadcastContent(targets, { text });
}

async function broadcastImage(targets, imageBuffer, caption = '') {
  return broadcastContent(targets, { image: imageBuffer, caption });
}

async function sendFishCardsToTarget(jidOrPhone, fishItems, settings, lang = 'bilingual', quotedMsg = null) {
  if (state.status !== 'connected' || !state.sock) {
    throw new Error('WhatsApp bot is not connected');
  }
  const items = fishItems && fishItems.length > 0 ? fishItems : getSelectedMenuFish();
  if (items.length === 0) {
    throw new Error('No available fish selected to send');
  }

  let resolvedTarget = jidOrPhone;
  for (let i = 0; i < items.length; i++) {
    const fish = items[i];
    const imgBuf = readFishImageBuffer(fish.image_url);
    const content = await createFishOrderMessage({
      fish, settings, lang, imageBuffer: imgBuf, upload: state.sock.waUploadToServer
    });

    if (quotedMsg && typeof resolvedTarget === 'string' && resolvedTarget.includes('@')) {
      await state.sock.sendMessage(resolvedTarget, content, i === 0 ? { quoted: quotedMsg } : undefined);
    } else {
      const res = await sendWhatsAppPayload(resolvedTarget, content);
      resolvedTarget = res.jid;
    }

    if (i < items.length - 1) {
      await sleep(650);
    }
  }

  const baseUrl = String(settings.public_order_url || '').replace(/\/+$/, '');
  const footerLines = [
    `🛒 *Easy order:* Open a fish's photo/link card, choose weight or ₹ amount, then send your order on WhatsApp.`,
    `മീനിന്റെ കാർഡ് / ലിങ്ക് തുറന്ന് അളവോ ₹ തുകയോ തിരഞ്ഞെടുത്ത് ഓർഡർ ചെയ്യാം.`,
    `Or reply with Fish # + Weight or ₹ Amount:`,
    `Ex: \`1 500g\`, \`2 1kg curry cut\`, or \`1 ₹200\``,
    `Then share your *WhatsApp Location 📍* pin!`,
    baseUrl ? `\n🌐 *Full Visual Menu (All Fish):* ${baseUrl}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  await sleep(500);
  if (quotedMsg && typeof resolvedTarget === 'string' && resolvedTarget.includes('@')) {
    await state.sock.sendMessage(resolvedTarget, { text: footerLines });
  } else {
    await sendWhatsAppPayload(resolvedTarget, { text: footerLines });
  }

  return { jid: resolvedTarget, sentCards: items.length };
}

async function broadcastFishCards(targets, fishIds = null, lang = 'bilingual') {
  if (state.status !== 'connected' || !state.sock) {
    throw new Error('WhatsApp bot is not connected');
  }
  const settings = db.getSettings();
  const fishItems = getSelectedMenuFish(fishIds);
  const results = { sent: [], failed: [], cardCount: fishItems.length };

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    try {
      const res = await sendFishCardsToTarget(target, fishItems, settings, lang);
      results.sent.push(res.jid);
    } catch (err) {
      results.failed.push({ target, error: err.message });
    }
    if (i < targets.length - 1) {
      await sleep(1400);
    }
  }
  return results;
}

module.exports = {
  getBotStatus,
  startBot,
  logoutBot,
  sendWhatsAppText,
  sendWhatsAppImage,
  broadcastText,
  broadcastImage,
  sendFishCardsToTarget,
  broadcastFishCards,
  getSelectedMenuFish
};

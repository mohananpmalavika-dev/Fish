const db = require('./db');
const {
  formatPriceListMessage,
  parseOrderItemsText,
  formatCartSummary,
  formatOrderConfirmedMessage
} = require('./formatter');
const { getSmartAssistantReply } = require('./aiAssistant');

function extractPhoneFromJid(jid) {
  if (!jid) return '';
  return String(jid).split('@')[0].split(':')[0];
}

function detectLanguageChange(text) {
  const t = text.trim().toLowerCase();
  if (/^(lang\s+en|english)$/i.test(t)) return 'en';
  if (/^(lang\s+ml|malayalam|മലയാളം)$/i.test(t)) return 'ml';
  if (/^(lang\s+manglish|manglish)$/i.test(t)) return 'manglish';
  if (/^(lang\s+all|bilingual|both)$/i.test(t)) return 'bilingual';
  return null;
}

function isGreetingOrMenu(text) {
  const t = text.trim().toLowerCase();
  return /^(hi|hello|hey|halo|namaskaram|menu|fish|fishes|rate|rates|price|list|today|start|help|മീൻ|ലിസ്റ്റ്|റേറ്റ്|മെനു|ഹായ്|ഹലോ)$/i.test(
    t
  );
}

function isCancelOrClear(text) {
  const t = text.trim().toLowerCase();
  return /^(cancel|clear|reset|empty|വേണ്ട|ക്യാൻസൽ)$/i.test(t);
}

function isCutOnlyReply(text) {
  const t = text.trim().toLowerCase();
  if (/^(whole|uncleaned|full|വൃത്തിയാക്കാതെ)$/i.test(t)) return 'whole';
  if (/^(clean|cleaned|വൃത്തിയാക്കിയത്)$/i.test(t)) return 'cleaned';
  if (/^(curry|curry cut|കറി കട്ട്)$/i.test(t)) return 'curry_cut';
  if (/^(fry|fry cut|ഫ്രൈ കട്ട്)$/i.test(t)) return 'fry_cut';
  return null;
}

function getSavedCustomerLocation(jid, phone, session) {
  if (session?.location && typeof session.location.latitude === 'number') {
    return session.location;
  }
  const cust = db
    .listCustomers()
    .find((c) => c.jid === jid || (phone && c.phone === phone));
  if (cust && typeof cust.last_lat === 'number' && typeof cust.last_lng === 'number') {
    return {
      latitude: cust.last_lat,
      longitude: cust.last_lng,
      address: cust.last_address || 'Saved GPS Location'
    };
  }
  return null;
}

function isUseSavedLocationReply(text) {
  return /^(yes|y|ok|okay|confirm|same|done|send|sheri|seri|athe|ശരി|ആം|അതെ)$/i.test(text.trim());
}

function buildAskLocationMessage(cart, lang = 'bilingual', savedLoc = null) {
  const { lines, total } = formatCartSummary(cart, lang);
  const savedHint = savedLoc
    ? lang === 'ml'
      ? '\n✅ *നിങ്ങളുടെ പഴയ Location സേവ് ആണ്!* അതേ സ്ഥലത്തേക്ക് അയക്കാൻ `yes` എന്ന് അയക്കുക (അല്ലെങ്കിൽ പുതിയ Location 📍 അയക്കുക).'
      : '\n✅ *Saved Location ready!* Reply `yes` to auto-use your saved Location 📍 (or send a new Location pin).'
    : '';

  if (lang === 'ml') {
    return [
      '🛒 *നിങ്ങളുടെ കാർട്ട്:*',
      ...lines,
      '',
      `💰 *ആകെ തുക: ₹${total}*`,
      savedHint,
      '📍 *ഇനി നിങ്ങളുടെ WhatsApp Location അയക്കുക* (അല്ലെങ്കിൽ വീട്ടുപേരും അഡ്രസ്സും ടൈപ്പ് ചെയ്യുക).',
      '_(കൂടുതൽ മീൻ ചേർക്കണമെങ്കിൽ പേരും അളവും അയക്കാം. ക്ലിയർ ചെയ്യാൻ `clear` എന്ന് അയക്കുക)_'
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (lang === 'manglish') {
    return [
      '🛒 *Ningalude Cart:*',
      ...lines,
      '',
      `💰 *Total: ₹${total}*`,
      savedHint,
      '📍 *Ini ningalude WhatsApp Location pin share cheyyu* (allenkil full address type cheyyu).',
      '_(Kooduthal fish add cheyyanamenkil name + kg ayakkam. Cancel cheyyan `clear` ayakkuka)_'
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    '🛒 *Your Cart | നിങ്ങളുടെ കാർട്ട്:*',
    ...lines,
    '',
    `💰 *Total: ₹${total}*`,
    savedHint,
    '📍 *Please share your WhatsApp Location pin now* (Attach 📎 -> Location) or type your full delivery address.',
    '_(Send more items to add, or reply `clear` to reset)_'
  ]
    .filter(Boolean)
    .join('\n');
}

function mergeCartItems(existingCart, newItems) {
  const merged = [...existingCart];
  for (const item of newItems) {
    const idx = merged.findIndex(
      (c) => c.fish_id === item.fish_id && c.cut_type === item.cut_type
    );
    if (idx >= 0) {
      merged[idx].qty_kg = Math.round((merged[idx].qty_kg + item.qty_kg) * 1000) / 1000;
      merged[idx].line_total =
        Math.round(
          (merged[idx].price_per_kg + merged[idx].cleaning_fee_per_kg) *
            merged[idx].qty_kg *
            100
        ) / 100;
    } else {
      merged.push(item);
    }
  }
  return merged;
}

/**
 * Processes an incoming 1-on-1 message payload and returns { replies: string[], order?: object }.
 * @param {object} payload
 * @param {string} payload.jid
 * @param {string} [payload.pushName]
 * @param {string} [payload.text]
 * @param {{ latitude: number, longitude: number, name?: string, address?: string }} [payload.location]
 */
async function handleIncomingPayload(payload) {
  const { jid, pushName = '', text = '', location = null, source = 'whatsapp_bot', phoneOverride = '' } = payload;
  if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast') {
    return { replies: [] };
  }

  const rawOverride = String(phoneOverride || '').replace(/\D/g, '');
  const mappedPhone = !rawOverride && jid.endsWith('@lid') ? db.getPhoneForLid(jid) : '';
  const phone = rawOverride || mappedPhone || extractPhoneFromJid(jid);
  const settings = db.getSettings();
  const session = db.getBotSession(jid);
  const lang = payload.language || session.language || settings.default_language || 'bilingual';

  if (source === 'whatsapp_bot') {
    db.upsertCustomer({ phone, jid, name: pushName, language: lang });
  }

  // 1. Handle Location Pin
  if (location && typeof location.latitude === 'number' && typeof location.longitude === 'number') {
    const locObj = {
      latitude: location.latitude,
      longitude: location.longitude,
      address: [location.name, location.address].filter(Boolean).join(', ')
    };

    if (session.cart && session.cart.length > 0) {
      const order = db.createOrder({
        source,
        customer_name: pushName || phone,
        customer_phone: phone,
        customer_jid: source === 'whatsapp_bot' ? jid : '',
        items: session.cart,
        delivery_address: locObj.address || 'GPS Location Pin',
        latitude: locObj.latitude,
        longitude: locObj.longitude
      });

      session.cart = [];
      session.step = 'idle';
      session.location = locObj;
      db.saveBotSession(session);

      const needsPhoneNote =
        source === 'whatsapp_bot' && jid.endsWith('@lid') && !db.getPhoneForLid(jid) && !rawOverride
          ? '\n\n📞 _Delivery call-നു വേണ്ടി നിങ്ങളുടെ 10-digit mobile number കൂടി അയക്കൂ (Ex: 9876543210)._'
          : '';

      return {
        replies: [formatOrderConfirmedMessage(order, lang, settings) + needsPhoneNote],
        order,
        session
      };
    }

    // Location sent before picking fish
    session.location = locObj;
    session.step = 'selecting_items';
    db.saveBotSession(session);

    const fishList = db.listFish({ onlyAvailable: true });
    const menuMsg = formatPriceListMessage(fishList, settings, lang, {
      includeOrderLink: source === 'whatsapp_bot'
    });
    const savedPrefix =
      lang === 'ml'
        ? '📍 *ലൊക്കേഷൻ സേവ് ചെയ്തു!* ഇനി വേണ്ട മീൻ താഴെ നിന്ന് തിരഞ്ഞെടുക്കുക:\n\n'
        : '📍 *Location saved!* Now reply with the fish & quantity you want:\n\n';
    return { replies: [savedPrefix + menuMsg], session };
  }

  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return { replies: [], session };
  }

  // 2. Language switch
  const newLang = detectLanguageChange(trimmed);
  if (newLang) {
    session.language = newLang;
    db.saveBotSession(session);
    if (source === 'whatsapp_bot') {
      db.upsertCustomer({ phone, jid, name: pushName, language: newLang });
    }
    const fishList = db.listFish({ onlyAvailable: true });
    return {
      replies: [formatPriceListMessage(fishList, settings, newLang, { includeOrderLink: source === 'whatsapp_bot' })],
      sendRateCard: true,
      session
    };
  }

  // 3. Cancel / Clear cart
  if (isCancelOrClear(trimmed)) {
    session.cart = [];
    session.step = 'idle';
    db.saveBotSession(session);
    const msg =
      lang === 'ml'
        ? '🗑️ കാർട്ട് ക്ലിയർ ചെയ്തു. പുതിയ ഓർഡറിനായി `menu` എന്ന് അയക്കുക.'
        : '🗑️ Cart cleared! Reply `menu` anytime to see today’s fresh fish.';
    return { replies: [msg], session };
  }

  // 4. Greeting / Menu request
  if (isGreetingOrMenu(trimmed)) {
    const fishList = db.listFish({ onlyAvailable: true });
    session.step = 'selecting_items';
    db.saveBotSession(session);
    return {
      replies: [formatPriceListMessage(fishList, settings, lang, { includeOrderLink: source === 'whatsapp_bot' })],
      sendRateCard: true,
      session
    };
  }

  // 5. Cut preference update on existing cart
  const cutReply = isCutOnlyReply(trimmed);
  if (cutReply && session.cart && session.cart.length > 0) {
    session.cart = session.cart.map((item) => {
      const fish = db.getFishById(item.fish_id);
      const fee =
        cutReply !== 'whole' && fish?.cleaning_available ? Number(fish.cleaning_fee_per_kg || 0) : 0;
      return {
        ...item,
        cut_type: fish?.cleaning_available ? cutReply : 'whole',
        cleaning_fee_per_kg: fee,
        line_total: Math.round((item.price_per_kg + fee) * item.qty_kg * 100) / 100
      };
    });
    session.step = 'awaiting_location';
    db.saveBotSession(session);
    return { replies: [buildAskLocationMessage(session.cart, lang)], session };
  }

  // 6. Try parsing fish items from text
  const allFish = db.listFish();
  const availFish = allFish.filter((f) => f.is_available);
  const parsedItems = parseOrderItemsText(trimmed, availFish);
  if (parsedItems.length > 0) {
    session.cart = mergeCartItems(session.cart || [], parsedItems);
    session.step = 'awaiting_location';
    db.saveBotSession(session);
    const savedLoc = getSavedCustomerLocation(jid, phone, session);
    return { replies: [buildAskLocationMessage(session.cart, lang, savedLoc)], parsedItems, session };
  }

  // 6b. Quick confirm using saved GPS location ("yes" / "ok" / "confirm")
  if (session.step === 'awaiting_location' && session.cart && session.cart.length > 0 && isUseSavedLocationReply(trimmed)) {
    const savedLoc = getSavedCustomerLocation(jid, phone, session);
    if (savedLoc) {
      const order = db.createOrder({
        source,
        customer_name: pushName || phone,
        customer_phone: phone,
        customer_jid: source === 'whatsapp_bot' ? jid : '',
        items: session.cart,
        delivery_address: savedLoc.address || 'Saved GPS Location Pin',
        latitude: savedLoc.latitude,
        longitude: savedLoc.longitude
      });

      session.cart = [];
      session.step = 'idle';
      session.location = savedLoc;
      db.saveBotSession(session);

      const needsPhoneNote =
        source === 'whatsapp_bot' && jid.endsWith('@lid') && !db.getPhoneForLid(jid) && !rawOverride
          ? '\n\n📞 _Delivery call-നു വേണ്ടി നിങ്ങളുടെ 10-digit mobile number കൂടി അയക്കൂ (Ex: 9876543210)._'
          : '';

      return {
        replies: [formatOrderConfirmedMessage(order, lang, settings) + needsPhoneNote],
        order,
        session
      };
    }
  }

  // 7. Smart AI Advisor (curry/fry/kids/rate/payment/delivery or Gemini AI if key configured)
  const aiReply = await getSmartAssistantReply(trimmed, allFish, settings, lang);
  if (aiReply) {
    return { replies: [aiReply], session };
  }

  // 8. If awaiting location and customer sent text address or Google Maps URL
  if (session.step === 'awaiting_location' && session.cart && session.cart.length > 0) {
    const mapsMatch = trimmed.match(/https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|www\.google\.com\/maps|maps\.google\.com)\S+/i);
    const latLngMatch = trimmed.match(/(-?\d{1,2}\.\d{4,})\s*,\s*(-?\d{1,3}\.\d{4,})/);

    const lat = latLngMatch ? Number(latLngMatch[1]) : null;
    const lng = latLngMatch ? Number(latLngMatch[2]) : null;
    const mapsUrl = mapsMatch ? mapsMatch[0] : '';

    if (trimmed.length >= 5) {
      const mobileMatch = trimmed.match(/(?:\+?91[\s-]*)?([6-9]\d{9})\b/);
      const hasMappedPhone = Boolean(rawOverride || db.getPhoneForLid(jid));
      let orderPhone = phone;
      if (mobileMatch && jid.endsWith('@lid') && !hasMappedPhone) {
        orderPhone = `91${mobileMatch[1]}`;
        db.saveLidMapping(jid, orderPhone);
      }

      const order = db.createOrder({
        source,
        customer_name: pushName || orderPhone,
        customer_phone: orderPhone,
        customer_jid: source === 'whatsapp_bot' ? jid : '',
        items: session.cart,
        delivery_address: trimmed,
        latitude: lat,
        longitude: lng,
        maps_url: mapsUrl
      });

      session.cart = [];
      session.step = 'idle';
      db.saveBotSession(session);

      const needsPhoneNote =
        source === 'whatsapp_bot' && jid.endsWith('@lid') && !hasMappedPhone && !mobileMatch
          ? '\n\n📞 _Delivery call-നു വേണ്ടി നിങ്ങളുടെ 10-digit mobile number കൂടി അയക്കൂ (Ex: 9876543210)._'
          : '';

      return {
        replies: [formatOrderConfirmedMessage(order, lang, settings) + needsPhoneNote],
        order,
        session
      };
    }
  }

  // 8b. Standalone phone number reply from a WhatsApp LID customer (for delivery call)
  const standalonePhone = trimmed.match(/^(?:\+?91[\s-]*)?([6-9]\d{9})$/);
  if (standalonePhone && jid.endsWith('@lid')) {
    const saved = db.saveLidMapping(jid, `91${standalonePhone[1]}`);
    return {
      replies: [
        `📞 *Phone number saved (${saved || `91${standalonePhone[1]}`})!* Our delivery partner can now call you directly. 🙏`
      ],
      session
    };
  }

  // 9. Fallback helpful message
  const fallback =
    lang === 'ml'
      ? 'ക്ഷമിക്കണം, എനിക്ക് മനസ്സിലായില്ല 🙏\nഇന്നത്തെ മീൻ ലിസ്റ്റ് കാണാൻ `menu` എന്ന് അയക്കുക.\nഉദാഹരണം: `1 1kg, 4 500g`'
      : 'Sorry, I didn’t catch that 🙏\nReply `menu` to see today’s fresh fish & rates, or ask "Best fish for curry?".\nExample order: `1 1kg, 4 500g`';

  return { replies: [fallback], session };
}

module.exports = {
  handleIncomingPayload,
  extractPhoneFromJid
};

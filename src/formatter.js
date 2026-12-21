function getFishDisplayName(fish, lang = 'bilingual') {
  if (lang === 'en') return fish.name_en;
  if (lang === 'ml') return fish.name_ml || fish.name_en;
  if (lang === 'manglish') return fish.name_manglish || fish.name_en;
  // bilingual
  return `${fish.name_en} (${fish.name_ml})`;
}

function formatCutLabel(cutType, lang = 'bilingual') {
  const map = {
    whole: {
      en: 'Whole (Uncleaned)',
      ml: 'വൃത്തിയാക്കാതെ (Whole)',
      manglish: 'Whole (Clean cheyyathe)',
      bilingual: 'Whole / വൃത്തിയാക്കാതെ'
    },
    cleaned: {
      en: 'Cleaned',
      ml: 'വൃത്തിയാക്കിയത്',
      manglish: 'Cleaned',
      bilingual: 'Cleaned / വൃത്തിയാക്കിയത്'
    },
    curry_cut: {
      en: 'Cleaned & Curry Cut',
      ml: 'കറി കട്ട്',
      manglish: 'Curry Cut',
      bilingual: 'Curry Cut / കറി കട്ട്'
    },
    fry_cut: {
      en: 'Cleaned & Fry Cut',
      ml: 'ഫ്രൈ കട്ട്',
      manglish: 'Fry Cut',
      bilingual: 'Fry Cut / ഫ്രൈ കട്ട്'
    }
  };
  const entry = map[cutType] || map.cleaned;
  return entry[lang] || entry.bilingual;
}

function formatPriceListMessage(fishList, settings, lang = 'bilingual', { includeOrderLink = true } = {}) {
  const available = fishList.filter((f) => f.is_available);
  const today = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  const stallTitle =
    lang === 'ml'
      ? settings.stall_name_ml || settings.stall_name
      : lang === 'bilingual'
      ? `${settings.stall_name} | ${settings.stall_name_ml || ''}`.trim()
      : settings.stall_name;

  const lines = [];
  lines.push(`🐟 *${stallTitle}*`);
  lines.push(`📅 ${today}`);
  lines.push('');

  if (available.length === 0) {
    if (lang === 'ml') {
      lines.push('ഇന്ന് സ്റ്റോക്ക് അപ്‌ഡേറ്റ് ചെയ്യുകയാണ്. ദയവായി അല്പസമയത്തിന് ശേഷം ശ്രമിക്കുക.');
    } else if (lang === 'manglish') {
      lines.push('Innu stock update cheyyukayanu. Kurachu kazhinju try cheyyu.');
    } else {
      lines.push('Today’s stock is being updated. Please check back shortly!');
    }
    return lines.join('\n');
  }

  if (lang === 'ml') {
    lines.push('*ഇന്നത്തെ ഫ്രഷ് മീൻ & നിരക്ക്:*');
  } else if (lang === 'manglish') {
    lines.push('*Innathe Fresh Fish & Rate:*');
  } else if (lang === 'en') {
    lines.push('*Today’s Fresh Fish & Rates:*');
  } else {
    lines.push('*Today’s Fresh Fish & Rates | ഇന്നത്തെ മീൻ നിരക്കുകൾ:*');
  }
  lines.push('━━━━━━━━━━━━━━━━━━');

  for (const fish of available) {
    const label = getFishDisplayName(fish, lang);
    const cleanNote =
      fish.cleaning_available && Number(fish.cleaning_fee_per_kg) > 0
        ? ` (+₹${fish.cleaning_fee_per_kg}/kg clean)`
        : fish.cleaning_available
        ? ' (Free clean)'
        : '';
    lines.push(`*${fish.code}.* ${label} — *₹${fish.price_per_kg}/kg*${cleanNote}`);
  }

  lines.push('━━━━━━━━━━━━━━━━━━');
  if (settings.delivery_note) {
    lines.push(`🚚 ${settings.delivery_note}`);
    lines.push('');
  }

  if (lang === 'ml') {
    lines.push('🛒 *ഓർഡർ ചെയ്യാൻ:*');
    lines.push('വേണ്ട മീനിന്റെ നമ്പറോ പേരോ + അളവും റിപ്ലൈ ചെയ്യുക.');
    lines.push('ഉദാ: `1 1kg, 4 500g` അല്ലെങ്കിൽ `മത്തി 1kg കറി കട്ട്`');
    lines.push('തുടർന്ന് നിങ്ങളുടെ *WhatsApp Location 📍* അയക്കുക.');
  } else if (lang === 'manglish') {
    lines.push('🛒 *Order cheyyan:*');
    lines.push('Venda fish number/name + quantity reply cheyyu.');
    lines.push('Example: `1 1kg, 4 500g` or `Ayila 1kg curry cut`');
    lines.push('Ennitt ningalude *WhatsApp Location 📍* share cheyyu.');
  } else if (lang === 'en') {
    lines.push('🛒 *How to Order:*');
    lines.push('Reply with fish number/name + weight.');
    lines.push('Example: `1 1kg, 4 500g` or `Ayila 1kg curry cut`');
    lines.push('Then share your *WhatsApp Location 📍* for delivery.');
  } else {
    lines.push('🛒 *How to Order | ഓർഡർ ചെയ്യാൻ:*');
    lines.push('Reply with fish number/name + quantity:');
    lines.push('Ex: `1 1kg, 4 500g` or `Ayila 1kg curry cut`');
    lines.push('Then send your *WhatsApp Location 📍* pin.');
  }

  if (includeOrderLink && settings.public_order_url) {
    lines.push('');
    lines.push(`🌐 *Quick Web Order Link:* ${settings.public_order_url}`);
  }

  return lines.join('\n');
}

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[\r\n]+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCutType(segment) {
  const s = segment.toLowerCase();
  if (/(whole|uncleaned|full|clean cheyyathe|വൃത്തിയാക്കാതെ)/i.test(s)) return 'whole';
  if (/(fry|ഫ്രൈ)/i.test(s)) return 'fry_cut';
  if (/(curry|slice|pieces|കറി)/i.test(s)) return 'curry_cut';
  if (/(clean|cleaned|വൃത്തിയാക്ക)/i.test(s)) return 'cleaned';
  return 'cleaned';
}

function extractAmountInr(segment) {
  const s = segment.toLowerCase();
  const m1 = s.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d+)?)/i);
  if (m1) return Number(m1[1]);
  const m2 = s.match(/(\d+(?:\.\d+)?)\s*(?:₹|rs\.?|inr|roopa|rupees?|രൂപ)\b/i);
  if (m2) return Number(m2[1]);
  return null;
}

function extractQtyKg(segment) {
  const s = segment.toLowerCase();

  // Handle "half kg" / "ara kilo" / "അര കിലോ"
  if (/(1\/2\s*(kg|kilo|കിലോ)?|\bhalf\b|\bara\b|അര)/i.test(s)) {
    return 0.5;
  }

  // Match grams first: 500g, 500 gm, 500 gram, 250 ഗ്രാം
  const gramMatch = s.match(/(\d+(?:\.\d+)?)\s*(g|gm|gms|gram|grams|ഗ്രാം)\b/i);
  if (gramMatch) {
    return Math.round((Number(gramMatch[1]) / 1000) * 1000) / 1000;
  }

  // Match kg: 1kg, 1.5 kg, 2 kilo, 1 കിലോ
  const kgMatch = s.match(/(\d+(?:\.\d+)?)\s*(kg|kgs|kilo|kilos|കിലോ)\b/i);
  if (kgMatch) {
    return Number(kgMatch[1]);
  }

  return null;
}

function matchFishInSegment(segment, fishList) {
  const s = segment.toLowerCase().trim();
  const available = fishList.filter((f) => f.is_available);

  // Strip out quantity/unit/amount/cut tokens to avoid matching numbers in "500g" or "₹200" as fish code
  const cleanedForName = s
    .replace(/(?:₹|rs\.?|inr)\s*\d+(?:\.\d+)?/gi, ' ')
    .replace(/\d+(?:\.\d+)?\s*(?:₹|rs\.?|inr|roopa|rupees?|രൂപ)\b/gi, ' ')
    .replace(/\d+(?:\.\d+)?\s*(kg|kgs|kilo|kilos|g|gm|gms|gram|grams|കിലോ|ഗ്രാം)\b/gi, ' ')
    .replace(/(whole|uncleaned|full|curry|fry|slice|clean|cleaned|cut|കറി|ഫ്രൈ)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // 1. Try matching by name or alias first (more specific)
  for (const fish of available) {
    const terms = [
      fish.name_en,
      fish.name_ml,
      fish.name_manglish,
      ...(fish.aliases ? fish.aliases.split(',') : [])
    ]
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length >= 2);

    for (const term of terms) {
      if (cleanedForName.includes(term) || s.includes(term)) {
        return fish;
      }
    }
  }

  // 2. Try matching by fish code at start of segment or standalone number (e.g., "1 1kg", "#1 500g", "1 x 2")
  const codeMatch = cleanedForName.match(/^#?(\d+)\b/) || s.match(/^#?(\d+)(?:\s*[-:x]\s*|\s+)/);
  if (codeMatch) {
    const code = codeMatch[1];
    const found = available.find((f) => String(f.code) === code);
    if (found) return found;
  }

  return null;
}

function isQuestionWithoutQty(text) {
  const s = text.toLowerCase();
  const hasExplicitQty =
    /(\d+(?:\.\d+)?\s*(kg|kgs|kilo|kilos|g|gm|gms|gram|grams|കിലോ|ഗ്രാം|₹|rs\.?|inr|roopa|rupees?|രൂപ)|(?:₹|rs\.?|inr)\s*\d+|1\/2|\bhalf\b|\bara\b|അര)/i.test(
      s
    ) || /^#?\d+\s+\d+/i.test(s);
  if (hasExplicitQty) return false;
  return /(\?|rate|price|cost|ethra|ethraya|undo|available|stock|which|best|suggest|recommend|curry|fry|boneless|kids|mullu|എത്ര|ഉണ്ടോ|ഏത്|ഏതാ|നല്ലത്|കറി|വറുക്കാൻ)/i.test(
    s
  );
}

/**
 * Parses a customer message such as:
 * "1 1kg, 4 500g"
 * "Ayila 1kg curry cut, Mathi 500g"
 * "മത്തി 1 കിലോ"
 */
function parseOrderItemsText(text, fishList) {
  const normalized = normalizeText(text);
  if (!normalized || isQuestionWithoutQty(normalized)) return [];

  // Split by comma, semicolon, newline, or "and" / "&"
  const segments = normalized
    .split(/[,;+&]+|\band\b/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const items = [];

  for (const seg of segments) {
    const fish = matchFishInSegment(seg, fishList);
    if (!fish) continue;

    const cutType = fish.cleaning_available ? extractCutType(seg) : 'whole';
    const cleaningFee = cutType !== 'whole' ? Number(fish.cleaning_fee_per_kg || 0) : 0;
    const effectiveRate = Number(fish.price_per_kg) + cleaningFee;

    const requestedAmount = extractAmountInr(seg);
    let qtyKg = extractQtyKg(seg);
    let lineTotal = 0;

    if (requestedAmount !== null && requestedAmount > 0 && effectiveRate > 0) {
      qtyKg = Math.round((requestedAmount / effectiveRate) * 1000) / 1000;
      lineTotal = Math.round(requestedAmount * 100) / 100;
    } else {
      // If user typed "1 2" or "Ayila 2" without "kg", check for trailing number after code/name
      if (qtyKg === null) {
        const stripped = seg
          .replace(new RegExp(`^#?${fish.code}\\b`, 'i'), '')
          .trim();
        const bareNum = stripped.match(/(\d+(?:\.\d+)?)/);
        if (bareNum) {
          const val = Number(bareNum[1]);
          // If >= 100 assume grams (e.g. "mathi 500"), else kg (e.g. "mathi 2")
          qtyKg = val >= 100 ? val / 1000 : val;
        } else {
          qtyKg = 1; // default 1kg if no quantity specified
        }
      }
      if (qtyKg <= 0 || Number.isNaN(qtyKg)) qtyKg = 1;
      lineTotal = Math.round(effectiveRate * qtyKg * 100) / 100;
    }

    items.push({
      fish_id: fish.id,
      code: fish.code,
      name_en: fish.name_en,
      name_ml: fish.name_ml,
      name_manglish: fish.name_manglish,
      qty_kg: qtyKg,
      cut_type: cutType,
      price_per_kg: Number(fish.price_per_kg),
      cleaning_fee_per_kg: cleaningFee,
      requested_amount: requestedAmount || null,
      line_total: lineTotal
    });
  }

  return items;
}

function formatCartSummary(items, lang = 'bilingual') {
  let total = 0;
  const lines = items.map((item, idx) => {
    total += Number(item.line_total || 0);
    const name = getFishDisplayName(item, lang);
    const cut = formatCutLabel(item.cut_type, lang);
    return `${idx + 1}. ${name} × ${item.qty_kg} kg (${cut}) — ₹${item.line_total}`;
  });
  return {
    lines,
    total: Math.round(total * 100) / 100
  };
}

function formatOrderConfirmedMessage(order, lang = 'bilingual', settings = {}) {
  const { lines, total } = formatCartSummary(order.items, lang);
  const locText = order.maps_url
    ? `📍 Map: ${order.maps_url}${order.delivery_address ? `\n🏠 ${order.delivery_address}` : ''}`
    : `🏠 ${order.delivery_address || 'Location noted'}`;

  const upiNote = order.upi_uri
    ? `\n💳 *UPI Pay / ഗൂഗിൾ പേ:* \`${settings.upi_id || ''}\` (₹${total})\n_Scan the QR code below or pay via UPI app._`
    : '';

  if (lang === 'ml') {
    return [
      `✅ *ഓർഡർ ലഭിച്ചു! (${order.order_code})*`,
      '',
      ...lines,
      '',
      `💰 *ആകെ തുക: ₹${total}*`,
      locText + upiNote,
      '',
      'ഞങ്ങൾ ഉടൻ ഓർഡർ കൺഫേം ചെയ്ത് തയ്യാറാക്കുന്നതാണ്. നന്ദി! 🙏'
    ].join('\n');
  }

  if (lang === 'manglish') {
    return [
      `✅ *Order Received! (${order.order_code})*`,
      '',
      ...lines,
      '',
      `💰 *Total Amount: ₹${total}*`,
      locText + upiNote,
      '',
      'Njangal udan order confirm cheyyunnathaanu. Nanni! 🙏'
    ].join('\n');
  }

  return [
    `✅ *Order Received! (${order.order_code}) | ഓർഡർ ലഭിച്ചു!*`,
    '',
    ...lines,
    '',
    `💰 *Total: ₹${total}*`,
    locText + upiNote,
    '',
    'We will confirm & prepare your fresh fish shortly. Thank you! 🙏'
  ].join('\n');
}

function formatStatusUpdateMessage(order, lang = 'bilingual') {
  const labels = {
    pending: '⏳ Pending / കാത്തിരിക്കുന്നു',
    confirmed: '✅ Confirmed / ഓർഡർ കൺഫേം ആയി',
    cleaning: '🔪 Cleaning & Packing / വൃത്തിയാക്കി പാക്ക് ചെയ്യുന്നു',
    out_for_delivery: '🛵 Out for Delivery / ഡെലിവറിക്ക് പുറപ്പെട്ടു',
    delivered: '🎉 Delivered / ഡെലിവറി പൂർത്തിയായി',
    cancelled: '❌ Cancelled / റദ്ദാക്കി'
  };

  const statusText = labels[order.status] || order.status;
  return [
    `🐟 *Order Update: ${order.order_code}*`,
    `Status: *${statusText}*`,
    `Total: ₹${order.total_amount}`
  ].join('\n');
}

function buildFishOrderUrl(fish, settings = {}, lang = 'bilingual') {
  try {
    const url = new URL(String(settings.public_order_url || '').trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    url.searchParams.set('fish', String(fish.code));
    url.searchParams.set('lang', ['bilingual', 'en', 'ml', 'manglish'].includes(lang) ? lang : 'bilingual');
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}

function formatSingleFishCardCaption(fish, settings = {}, lang = 'bilingual') {
  const label = getFishDisplayName(fish, lang);
  const cleanNote = fish.cleaning_available
    ? Number(fish.cleaning_fee_per_kg) > 0
      ? `+₹${fish.cleaning_fee_per_kg}/kg clean`
      : 'Free clean'
    : 'Whole';
  const itemLink = buildFishOrderUrl(fish, settings, lang);
  const copy = {
    en: ['Choose weight or ₹ amount & order', 'Open this fish’s order page', 'Or reply'],
    ml: ['അളവോ ₹ തുകയോ തിരഞ്ഞെടുത്ത് ഓർഡർ ചെയ്യാം', 'ഈ മീൻ ഓർഡർ ചെയ്യാൻ ലിങ്ക് തുറക്കുക', 'അല്ലെങ്കിൽ റിപ്ലൈ ചെയ്യാം'],
    manglish: ['Weight allenkil ₹ amount select cheythu order cheyyam', 'Ee fish order cheyyan link thurakku', 'Allenkil reply cheyyu'],
    bilingual: ['Choose weight / ₹ · അളവോ തുകയോ തിരഞ്ഞെടുക്കാം', 'Open this fish’s order page · ഓർഡർ ചെയ്യാം', 'Or reply / അല്ലെങ്കിൽ റിപ്ലൈ']
  }[lang] || ['Choose weight or ₹ amount & order', 'Open this fish’s order page', 'Or reply'];

  const lines = [
    `🐟 *${fish.code}. ${label}*`,
    `💰 *₹${fish.price_per_kg}/kg* _(${cleanNote})_`,
    fish.tag ? `✨ ${fish.tag}` : ''
  ].filter((x) => x !== '');

  if (itemLink) {
    lines.push('', `🛒 *${copy[0]}*`, `${copy[1]}:`, itemLink);
  }
  lines.push('', `${copy[2]}: \`${fish.code} 500g\` / \`${fish.code} ₹200\``);
  return lines.join('\n');
}

module.exports = {
  getFishDisplayName,
  buildFishOrderUrl,
  formatCutLabel,
  formatPriceListMessage,
  formatSingleFishCardCaption,
  parseOrderItemsText,
  formatCartSummary,
  formatOrderConfirmedMessage,
  formatStatusUpdateMessage
};

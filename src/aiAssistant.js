const { getFishDisplayName } = require('./formatter');

function findMentionedFish(text, fishList) {
  const s = text.toLowerCase();
  const matches = [];
  for (const fish of fishList) {
    const terms = [
      fish.name_en,
      fish.name_ml,
      fish.name_manglish,
      ...(fish.aliases ? fish.aliases.split(',') : [])
    ]
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length >= 2);

    if (terms.some((t) => s.includes(t))) {
      matches.push(fish);
    }
  }
  return matches;
}

function buildBuiltInAdvisorReply(text, fishList, settings, lang = 'bilingual') {
  const s = text.toLowerCase();
  const available = fishList.filter((f) => f.is_available);

  // 1. Specific fish inquiry
  const mentioned = findMentionedFish(s, fishList);
  if (mentioned.length > 0) {
    const lines = mentioned.map((f) => {
      const label = getFishDisplayName(f, lang);
      if (!f.is_available) {
        return `❌ *${label}* — Sold out today / ഇന്ന് തീർന്നുപോയി.`;
      }
      const cleanInfo = f.cleaning_available
        ? f.cleaning_fee_per_kg > 0
          ? ` (+₹${f.cleaning_fee_per_kg}/kg clean)`
          : ' (Free clean)'
        : '';
      return `✅ *${f.code}. ${label}* — *₹${f.price_per_kg}/kg*${cleanInfo}`;
    });
    const firstAvail = mentioned.find((f) => f.is_available);
    const tip = firstAvail
      ? `\n\nOrder cheyyan: \`${firstAvail.code} 1kg\` or \`${firstAvail.name_manglish} 500g curry cut\` ennu ayakkuka!`
      : '';
    return lines.join('\n') + tip;
  }

  // 2. Curry recommendations
  if (/(curry|kootan|meencurry|കറി|കൂട്ടാൻ)/i.test(s)) {
    const picks = available.filter((f) => f.category === 'curry' || f.category === 'premium').slice(0, 4);
    if (picks.length > 0) {
      const list = picks.map((f) => `• *${f.code}. ${getFishDisplayName(f, lang)}* — ₹${f.price_per_kg}/kg`).join('\n');
      return `🍛 *Best Fish for Curry Today | കറിക്ക് നല്ലത്:*\n${list}\n\nReply e.g. \`${picks[0].code} 1kg curry cut\` to order!`;
    }
  }

  // 3. Fry recommendations
  if (/(fry|varukkan|porikkan|വറുക്കാൻ|പൊരിക്കാൻ)/i.test(s)) {
    const picks = available
      .filter((f) => f.category === 'fry' || f.category === 'premium' || f.category === 'shellfish')
      .slice(0, 4);
    if (picks.length > 0) {
      const list = picks.map((f) => `• *${f.code}. ${getFishDisplayName(f, lang)}* — ₹${f.price_per_kg}/kg`).join('\n');
      return `🍳 *Best Fish for Fry Today | വറുക്കാൻ നല്ലത്:*\n${list}\n\nReply e.g. \`${picks[0].code} 1kg fry cut\` to order!`;
    }
  }

  // 4. Boneless / Kids friendly
  if (/(boneless|kids|child|children|mullu|മുള്ളില്ല|കുട്ടികൾ)/i.test(s)) {
    const picks = available.filter((f) => /neymeen|chemmeen|kanava|choora|seer|prawns|squid|tuna/i.test(`${f.name_en} ${f.aliases}`)).slice(0, 4);
    if (picks.length > 0) {
      const list = picks.map((f) => `• *${f.code}. ${getFishDisplayName(f, lang)}* — ₹${f.price_per_kg}/kg`).join('\n');
      return `👶 *Less-Bone / Kids-Friendly Catch:*\n${list}\n\nReply with fish number + weight (e.g. \`3 500g\`) to order!`;
    }
  }

  // 5. Payment / UPI QR inquiry
  if (/(pay|payment|upi|gpay|phonepe|paytm|qr|cash|cod|പേയ്മെന്റ്)/i.test(s)) {
    if (settings.upi_id) {
      return `💳 *Payment Options:*\n• *UPI QR Code* (GPay / PhonePe / Paytm) — \`${settings.upi_id}\`\n• *Cash on Delivery (COD)*\n\nOrder cheythathinu shesham automatic aayi *Payment QR Code* kittum!`;
    }
    return `💵 *Payment Options:*\n• *Cash on Delivery (COD)* & *UPI* at delivery.\nPlace your order and share your location to confirm!`;
  }

  // 6. Delivery / Timing / Cleaning inquiry
  if (/(delivery|deliver|location|timing|time|open|hours|clean|cut|ഡെലിവറി|സമയം)/i.test(s)) {
    return [
      `🚚 *Delivery & Stall Info:*`,
      settings.delivery_note ? `• ${settings.delivery_note}` : '• Fast doorstep delivery available.',
      settings.opening_hours ? `• Hours: ${settings.opening_hours}` : '',
      '• Cleaning options: Cleaned, Curry Cut, Fry Cut, or Whole fish.',
      '\nReply `menu` to see today’s fresh fish!'
    ]
      .filter(Boolean)
      .join('\n');
  }

  return null;
}

async function generateGeminiReply(text, fishList, settings) {
  const apiKey = String(settings.gemini_api_key || '').trim();
  if (!apiKey) return null;

  const availableLines = fishList
    .filter((f) => f.is_available)
    .map(
      (f) =>
        `#${f.code}: ${f.name_en} (${f.name_ml} / ${f.name_manglish}) - ₹${f.price_per_kg}/kg, clean fee ₹${f.cleaning_fee_per_kg}/kg, category: ${f.category || 'general'}`
    )
    .join('\n');

  const systemPrompt = [
    `You are the friendly AI Fish Stall Assistant for "${settings.stall_name || 'FreshCatch Harbour'}" (${settings.stall_name_ml || ''}).`,
    `Reply warmly and concisely (max 4-5 short lines) in the user's language (English, Malayalam, or Manglish).`,
    `Today's live fresh fish stock:\n${availableLines || 'Currently updating stock.'}`,
    `Delivery info: ${settings.delivery_note || 'Home delivery available'}`,
    `Hours: ${settings.opening_hours || 'Daily'}`,
    settings.upi_id ? `UPI Payment ID: ${settings.upi_id} (Dynamic QR code sent after order)` : 'Payment: Cash on Delivery / UPI',
    `Tell customers they can order directly by typing item + weight (e.g., "1 1kg, 4 500g curry cut") and sharing their location!`
  ].join('\n');

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\nCustomer: ${text}` }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 250 }
        })
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const candidate = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return candidate ? candidate.trim() : null;
  } catch {
    return null;
  }
}

async function getSmartAssistantReply(text, fishList, settings, lang = 'bilingual') {
  const gemini = await generateGeminiReply(text, fishList, settings);
  if (gemini) return gemini;
  return buildBuiltInAdvisorReply(text, fishList, settings, lang);
}

module.exports = {
  buildBuiltInAdvisorReply,
  getSmartAssistantReply
};

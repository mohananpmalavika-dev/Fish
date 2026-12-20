const fs = require('node:fs');
const path = require('node:path');
const { Resvg } = require('@resvg/resvg-js');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const DATA_DIR = process.env.FISH_DATA_DIR || path.join(__dirname, '..', 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const FONTS_DIR = path.join(__dirname, 'fonts');

function xmlEscape(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncate(str, maxLen) {
  const s = String(str || '').trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function resolveImageToDataUri(imageUrl) {
  if (!imageUrl) return '';
  let filePath = '';
  if (imageUrl.startsWith('/uploads/')) {
    filePath = path.join(UPLOAD_DIR, path.basename(imageUrl));
  } else if (imageUrl.startsWith('/')) {
    filePath = path.join(PUBLIC_DIR, imageUrl.slice(1));
  }

  if (!filePath || !fs.existsSync(filePath)) return '';
  const ext = path.extname(filePath).toLowerCase();
  const mime =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
      ? 'image/webp'
      : ext === '.svg'
      ? 'image/svg+xml'
      : 'image/jpeg';
  const buf = fs.readFileSync(filePath);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function getFontFiles() {
  const candidates = [
    path.join(FONTS_DIR, 'NotoSans.ttf'),
    path.join(FONTS_DIR, 'NotoSansMalayalam.ttf')
  ];
  return candidates.filter((p) => fs.existsSync(p));
}

function buildRateCardSvg(fishList, settings) {
  const available = fishList.filter((f) => f.is_available);
  const width = 1080;
  const cols = 3;
  const padX = 36;
  const gap = 18;
  const cardW = Math.floor((width - padX * 2 - gap * (cols - 1)) / cols); // 324
  const cardH = 228;
  const headerH = 196;
  const footerH = 148;
  const rows = Math.max(1, Math.ceil(available.length / cols));
  const gridH = rows * cardH + (rows - 1) * gap;
  const height = headerH + gridH + footerH + 34;

  const today = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  const logoDataUri = resolveImageToDataUri('/images/logo.jpg') || resolveImageToDataUri('/images/logo.svg');
  const stallName = truncate(settings.stall_name || 'FreshCatch Harbour', 28);
  const stallNameMl = truncate(settings.stall_name_ml || '', 30);
  const orderUrl = truncate(settings.public_order_url || '', 55);
  const deliveryNote = truncate(settings.delivery_note || 'Harbour-Fresh Daily Catch • Home Delivery Available', 72);

  const fontStack = 'Noto Sans, Noto Sans Malayalam, sans-serif';

  const clipDefs = [];
  const cardsSvg = [];

  available.forEach((fish, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = padX + col * (cardW + gap);
    const y = headerH + row * (cardH + gap);

    const imgUri =
      resolveImageToDataUri(fish.image_url) || resolveImageToDataUri('/images/fish/mathi.svg');
    const clipId = `clip-${idx}`;
    const imgH = 114;

    clipDefs.push(`
      <clipPath id="${clipId}">
        <rect x="${x}" y="${y}" width="${cardW}" height="${imgH}" rx="16" ry="16" />
      </clipPath>
    `);

    const nameEn = xmlEscape(truncate(fish.name_en, 22));
    const nameMl = xmlEscape(truncate(fish.name_ml || '', 22));
    const priceStr = `₹${fish.price_per_kg}/kg`;
    const cleanNote = fish.cleaning_available
      ? Number(fish.cleaning_fee_per_kg) > 0
        ? `+₹${fish.cleaning_fee_per_kg} clean`
        : 'Free clean'
      : 'Whole';

    cardsSvg.push(`
      <g>
        <rect x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="16" fill="#ffffff" stroke="#1e3a4c" stroke-width="1.5"/>
        <rect x="${x}" y="${y}" width="${cardW}" height="${imgH}" rx="16" fill="#061826"/>
        ${
          imgUri
            ? `<image href="${imgUri}" x="${x}" y="${y}" width="${cardW}" height="${imgH}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})"/>`
            : ''
        }
        <rect x="${x}" y="${y + imgH - 14}" width="${cardW}" height="14" fill="#ffffff"/>
        <rect x="${x + 10}" y="${y + 10}" width="54" height="26" rx="13" fill="#061826" fill-opacity="0.86" stroke="#fcd34d" stroke-opacity="0.55"/>
        <text x="${x + 37}" y="${y + 28}" text-anchor="middle" fill="#5eead4" font-family="${fontStack}" font-size="14" font-weight="700">#${xmlEscape(fish.code)}</text>

        <text x="${x + 14}" y="${y + 136}" fill="#061826" font-family="${fontStack}" font-size="18" font-weight="700">${nameEn}</text>
        <text x="${x + 14}" y="${y + 163}" fill="#1e293b" font-family="${fontStack}" font-size="16" font-weight="600">${nameMl}</text>

        <rect x="${x + 14}" y="${y + 176}" width="136" height="34" rx="10" fill="#061826"/>
        <text x="${x + 82}" y="${y + 199}" text-anchor="middle" fill="#fcd34d" font-family="${fontStack}" font-size="19" font-weight="800">${xmlEscape(priceStr)}</text>

        <rect x="${x + 160}" y="${y + 180}" width="148" height="26" rx="8" fill="#ecfeff"/>
        <text x="${x + 234}" y="${y + 198}" text-anchor="middle" fill="#0e7490" font-family="${fontStack}" font-size="13" font-weight="700">${xmlEscape(cleanNote)}</text>
      </g>
    `);
  });

  if (available.length === 0) {
    cardsSvg.push(`
      <rect x="${padX}" y="${headerH}" width="${width - padX * 2}" height="180" rx="18" fill="#0c2638" stroke="#1e4963"/>
      <text x="${width / 2}" y="${headerH + 98}" text-anchor="middle" fill="#cbd5e1" font-family="${fontStack}" font-size="24" font-weight="700">Stock updating shortly — Check back soon!</text>
    `);
  }

  const footerY = headerH + gridH + 20;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#061826"/>
      <stop offset="100%" stop-color="#0b283b"/>
    </linearGradient>
    <linearGradient id="goldGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#fcd34d"/>
      <stop offset="100%" stop-color="#f59e0b"/>
    </linearGradient>
    <clipPath id="logoClip">
      <rect x="40" y="34" width="124" height="124" rx="28" ry="28"/>
    </clipPath>
    ${clipDefs.join('\n')}
  </defs>

  <rect width="${width}" height="${height}" fill="url(#bgGrad)"/>

  <!-- Header -->
  ${
    logoDataUri
      ? `<rect x="38" y="32" width="128" height="128" rx="30" fill="#061826" stroke="#fcd34d" stroke-width="2.5"/>
         <image href="${logoDataUri}" x="16" y="10" width="172" height="172" preserveAspectRatio="xMidYMid slice" clip-path="url(#logoClip)"/>`
      : ''
  }
  <text x="190" y="72" fill="#ffffff" font-family="${fontStack}" font-size="38" font-weight="800">${xmlEscape(stallName)}</text>
  ${
    stallNameMl
      ? `<text x="190" y="108" fill="#5eead4" font-family="${fontStack}" font-size="22" font-weight="600">${xmlEscape(stallNameMl)}</text>`
      : ''
  }
  <rect x="190" y="124" width="380" height="36" rx="18" fill="url(#goldGrad)"/>
  <text x="380" y="148" text-anchor="middle" fill="#061826" font-family="${fontStack}" font-size="16" font-weight="800">TODAY'S FRESH CATCH &amp; RATES</text>

  <rect x="850" y="42" width="194" height="44" rx="22" fill="#0f3447" stroke="#2dd4bf" stroke-width="1.5"/>
  <text x="947" y="70" text-anchor="middle" fill="#e2e8f0" font-family="${fontStack}" font-size="18" font-weight="700">${xmlEscape(today)}</text>
  <text x="947" y="114" text-anchor="middle" fill="#94a3b8" font-family="${fontStack}" font-size="15" font-weight="600">${available.length} Fresh Varieties</text>

  <!-- Fish Grid -->
  ${cardsSvg.join('\n')}

  <!-- Footer -->
  <rect x="${padX}" y="${footerY}" width="${width - padX * 2}" height="${footerH - 12}" rx="20" fill="#092130" stroke="#2dd4bf" stroke-opacity="0.45" stroke-width="1.5"/>
  <text x="${padX + 24}" y="${footerY + 38}" fill="#fcd34d" font-family="${fontStack}" font-size="20" font-weight="800">HOW TO ORDER ON WHATSAPP:</text>
  <text x="${padX + 24}" y="${footerY + 68}" fill="#f1f5f9" font-family="${fontStack}" font-size="17" font-weight="600">Reply with Fish # + Weight (Ex: "1 1kg, 4 500g curry cut") &amp; share your Location Pin</text>
  <text x="${padX + 24}" y="${footerY + 96}" fill="#94a3b8" font-family="${fontStack}" font-size="15" font-weight="600">${xmlEscape(deliveryNote)}</text>
  ${
    orderUrl
      ? `<text x="${padX + 24}" y="${footerY + 122}" fill="#5eead4" font-family="${fontStack}" font-size="16" font-weight="700">Order Online: ${xmlEscape(orderUrl)}</text>`
      : ''
  }
</svg>`;
}

function generateRateCardPng(fishList, settings) {
  const svg = buildRateCardSvg(fishList, settings);
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1080 },
    font: {
      fontFiles: getFontFiles(),
      loadSystemFonts: false,
      defaultFontFamily: 'Noto Sans'
    }
  });
  const pngData = resvg.render();
  return pngData.asPng();
}

module.exports = {
  buildRateCardSvg,
  generateRateCardPng
};

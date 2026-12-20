const fs = require('node:fs');
const path = require('node:path');
const { MASTER_FISH_CATALOG } = require('../src/fishCatalog');

const OUT_DIR = path.join(__dirname, '..', 'public', 'images', 'fish');
fs.mkdirSync(OUT_DIR, { recursive: true });

function shapeSvg(key, category) {
  // Distinctive vector silhouettes per seafood type
  if (/chemmeen/.test(key)) {
    return `
      <g transform="translate(200,115)" fill="none" stroke="#fed7aa" stroke-width="4" stroke-linecap="round">
        <path d="M-70,25 C-65,-35 20,-55 65,-10 C45,10 15,10 -5,28 C-25,45 -50,48 -70,25 Z" fill="url(#shrimpGrad)" stroke="#fb923c" stroke-width="3"/>
        <path d="M65,-10 C85,-22 100,-18 112,-8 M62,-4 C82,2 95,12 104,24" stroke="#fdba74" stroke-width="2.5"/>
        <circle cx="48" cy="-12" r="4" fill="#0f172a"/>
      </g>`;
  }
  if (/njandu/.test(key)) {
    return `
      <g transform="translate(200,120)">
        <ellipse cx="0" cy="8" rx="52" ry="34" fill="url(#crabGrad)" stroke="#38bdf8" stroke-width="3"/>
        <path d="M-48,-8 C-78,-35 -75,-60 -52,-52 C-42,-48 -42,-28 -35,-16" fill="#0ea5e9" stroke="#7dd3fc" stroke-width="2.5"/>
        <path d="M48,-8 C78,-35 75,-60 52,-52 C42,-48 42,-28 35,-16" fill="#0ea5e9" stroke="#7dd3fc" stroke-width="2.5"/>
        <path d="M-46,16 L-78,26 M-42,26 L-72,42 M46,16 L78,26 M42,26 L72,42" stroke="#7dd3fc" stroke-width="4" stroke-linecap="round"/>
        <circle cx="-16" cy="-20" r="4" fill="#0f172a"/>
        <circle cx="16" cy="-20" r="4" fill="#0f172a"/>
      </g>`;
  }
  if (/kanava/.test(key)) {
    return `
      <g transform="translate(200,115)">
        <ellipse cx="-25" cy="0" rx="58" ry="26" fill="#f8fafc" stroke="#cbd5e1" stroke-width="3"/>
        <circle cx="58" cy="-14" r="20" fill="none" stroke="#f1f5f9" stroke-width="11"/>
        <circle cx="72" cy="18" r="16" fill="none" stroke="#e2e8f0" stroke-width="9"/>
      </g>`;
  }
  if (/kallummakkaya|kakka/.test(key)) {
    return `
      <g transform="translate(200,115)">
        <ellipse cx="-24" cy="4" rx="44" ry="24" transform="rotate(-18 -24 4)" fill="#1e293b" stroke="#4ade80" stroke-width="3"/>
        <ellipse cx="26" cy="8" rx="40" ry="22" transform="rotate(14 26 8)" fill="#0f172a" stroke="#f59e0b" stroke-width="3"/>
      </g>`;
  }
  if (/avoli|karimeen|manthal/.test(key)) {
    // Broad / flat fish (Pomfret, Pearl Spot, Sole)
    const isStriped = /karimeen/.test(key);
    const stripes = isStriped
      ? `<path d="M-25,-34 L-20,34 M0,-38 L5,38 M25,-32 L28,32" stroke="#1e293b" stroke-width="7" opacity="0.55"/>`
      : '';
    return `
      <g transform="translate(200,115)">
        <path d="M-95,0 C-55,-56 35,-56 75,0 C35,56 -55,56 -95,0 Z" fill="url(#silverGrad)" stroke="#cbd5e1" stroke-width="3"/>
        <path d="M72,0 L106,-28 L96,0 L106,28 Z" fill="#94a3b8"/>
        ${stripes}
        <circle cx="-55" cy="-8" r="5" fill="#0f172a"/>
        <circle cx="-54" cy="-9" r="1.8" fill="#fff"/>
      </g>`;
  }
  if (/neymeen|choora|vatta|sheelavu/.test(key)) {
    // Thick steak cuts + whole silhouette accent
    const steakFill = /choora/.test(key) ? '#dc2626' : '#fda4af';
    return `
      <g transform="translate(200,115)">
        <ellipse cx="-38" cy="4" rx="46" ry="34" fill="${steakFill}" stroke="#e2e8f0" stroke-width="5"/>
        <circle cx="-38" cy="4" r="9" fill="#f8fafc" opacity="0.85"/>
        <ellipse cx="42" cy="-6" rx="42" ry="30" fill="${steakFill}" stroke="#e2e8f0" stroke-width="5"/>
        <circle cx="42" cy="-6" r="8" fill="#f8fafc" opacity="0.85"/>
      </g>`;
  }
  // Classic streamlined fish (Mathi, Ayila, Natholi, Kalanji, Chempalli, Kilimeen, Rohu, Catla, etc.)
  const bodyGrad = /chempalli|kilimeen/.test(key) ? 'url(#coralGrad)' : 'url(#silverGrad)';
  return `
    <g transform="translate(200,115)">
      <path d="M-105,0 C-60,-36 30,-36 82,0 C30,36 -60,36 -105,0 Z" fill="${bodyGrad}" stroke="#e2e8f0" stroke-width="3"/>
      <path d="M-20,-26 L10,-46 L25,-22 Z" fill="#94a3b8" opacity="0.8"/>
      <path d="M78,0 L114,-26 L102,0 L114,26 Z" fill="#94a3b8"/>
      <path d="M-65,-16 C-55,0 -55,8 -65,16" fill="none" stroke="#334155" stroke-width="2.5"/>
      <circle cx="-75" cy="-6" r="5" fill="#0f172a"/>
      <circle cx="-74" cy="-7" r="1.8" fill="#fff"/>
    </g>`;
}

for (const fish of MASTER_FISH_CATALOG) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 230">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#061826"/>
      <stop offset="100%" stop-color="#0f3447"/>
    </linearGradient>
    <linearGradient id="silverGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#94a3b8"/>
      <stop offset="45%" stop-color="#f8fafc"/>
      <stop offset="100%" stop-color="#cbd5e1"/>
    </linearGradient>
    <linearGradient id="coralGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fb7185"/>
      <stop offset="60%" stop-color="#fda4af"/>
      <stop offset="100%" stop-color="#f1f5f9"/>
    </linearGradient>
    <linearGradient id="shrimpGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fdba74"/>
      <stop offset="100%" stop-color="#f97316"/>
    </linearGradient>
    <linearGradient id="crabGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#0284c7"/>
    </linearGradient>
  </defs>
  <rect width="400" height="230" fill="url(#bg)"/>
  <circle cx="55" cy="185" r="5" fill="#7dd3fc" opacity="0.25"/>
  <circle cx="80" cy="195" r="8" fill="#e0f2fe" opacity="0.16"/>
  <circle cx="330" cy="188" r="7" fill="#bae6fd" opacity="0.22"/>
  <circle cx="355" cy="176" r="4" fill="#e0f2fe" opacity="0.25"/>
  ${shapeSvg(fish.key, fish.category)}
  <text x="200" y="206" text-anchor="middle" fill="#cbd5e1" font-family="system-ui, sans-serif" font-size="13" font-weight="600" letter-spacing="1">${fish.name_en.toUpperCase()}</text>
</svg>`;

  fs.writeFileSync(path.join(OUT_DIR, `${fish.key}.svg`), svg, 'utf8');
}

console.log(`Generated ${MASTER_FISH_CATALOG.length} SVG fish visuals in ${OUT_DIR}`);

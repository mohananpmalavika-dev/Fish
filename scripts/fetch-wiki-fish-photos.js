const fs = require('node:fs');
const path = require('node:path');

const OUT_DIR = path.join(__dirname, '..', 'public', 'images', 'fish');
fs.mkdirSync(OUT_DIR, { recursive: true });

const TARGETS = [
  { key: 'natholi', queries: ['Stolephorus indicus', 'Encrasicholina', 'Engraulis encrasicolus'] },
  { key: 'njandu', queries: ['Portunus pelagicus', 'Blue swimmer crab'] },
  { key: 'kallummakkaya', queries: ['Perna viridis', 'Green mussel'] },
  { key: 'kalanji', queries: ['Lates calcarifer', 'Barramundi fish'] },
  { key: 'chempalli', queries: ['Lutjanus argentimaculatus', 'Lutjanus malabaricus', 'Red snapper fish'] },
  { key: 'kilimeen', queries: ['Nemipterus japonicus', 'Nemipterus'] },
  { key: 'vatta', queries: ['Carangoides malabaricus', 'Caranx ignobilis', 'Trevally fish'] },
  { key: 'sheelavu', queries: ['Sphyraena barracuda', 'Sphyraena jello', 'Great barracuda'] },
  { key: 'kane', queries: ['Sillago sihama', 'Sand whiting fish'] },
  { key: 'manthal', queries: ['Cynoglossus', 'Solea solea', 'Dover sole fish'] },
  { key: 'thiruthu', queries: ['Mugil cephalus', 'Flathead grey mullet'] },
  { key: 'vala', queries: ['Trichiurus lepturus', 'Largehead hairtail'] },
  { key: 'sravu', queries: ['Scoliodon laticaudus', 'Rhizoprionodon acutus', 'Milk shark'] },
  { key: 'rohu', queries: ['Labeo rohita', 'Rohu fish'] },
  { key: 'catla', queries: ['Labeo catla', 'Catla catla'] },
  { key: 'tilapia', queries: ['Oreochromis niloticus', 'Oreochromis mossambicus'] },
  { key: 'kakka', queries: ['Meretrix meretrix', 'Venerupis philippinarum', 'Clam shells edible'] }
];

async function searchWikiImage(query) {
  const url =
    'https://commons.wikimedia.org/w/api.php?' +
    new URLSearchParams({
      action: 'query',
      format: 'json',
      generator: 'search',
      gsrnamespace: '6',
      gsrlimit: '10',
      gsrsearch: query,
      prop: 'imageinfo',
      iiprop: 'url|mime|size',
      iiurlwidth: '720'
    });

  const res = await fetch(url, {
    headers: { 'User-Agent': 'FreshCatchFishStall/1.0 (https://fish.140.245.200.162.sslip.io)' }
  });
  if (!res.ok) return null;
  const data = await res.json();
  const pages = Object.values(data?.query?.pages || {});

  // Prefer real JPEG photos, skip maps/range charts/illustrations/stamps
  pages.sort((a, b) => (a.index || 99) - (b.index || 99));
  for (const p of pages) {
    const title = String(p.title || '').toLowerCase();
    if (/(map|distribution|range|stamp|logo|icon|drawing|sketch|illustration|diagram|skeleton|otolith)/.test(title)) {
      continue;
    }
    const info = p.imageinfo?.[0];
    if (!info) continue;
    if (!/image\/(jpeg|png|webp)/.test(info.mime || '')) continue;
    const downloadUrl = info.thumburl || info.url;
    if (downloadUrl) return { title: p.title, downloadUrl };
  }
  return null;
}

async function main() {
  for (const item of TARGETS) {
    const dest = path.join(OUT_DIR, `${item.key}.jpg`);
    let downloaded = false;

    for (const q of item.queries) {
      const found = await searchWikiImage(q);
      if (!found) continue;
      try {
        const imgRes = await fetch(found.downloadUrl, {
          headers: { 'User-Agent': 'FreshCatchFishStall/1.0 (https://fish.140.245.200.162.sslip.io)' }
        });
        if (!imgRes.ok) continue;
        const buf = Buffer.from(await imgRes.arrayBuffer());
        if (buf.length < 4000) continue;
        fs.writeFileSync(dest, buf);
        console.log(`OK  ${item.key}.jpg <- ${found.title} (${buf.length} bytes)`);
        downloaded = true;
        break;
      } catch {
        continue;
      }
    }

    if (!downloaded) {
      console.log(`MISS ${item.key}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

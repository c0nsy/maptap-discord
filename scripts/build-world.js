// Builds data/places-world.json: every city and town with 10,000+ people (GeoNames), merged with
// the hand-picked data/places.json. The game uses it for dailies from WORLD_FROM (server/game.js)
// and for all practice games.
//
//   node scripts/build-world.js <folder with cities5000.txt, countryInfo.txt, admin1CodesASCII.txt>
//
// Get those three files from https://download.geonames.org/export/dump/ (cities5000.zip unzipped).
// Data © GeoNames, CC BY 4.0. Rebuilding with a newer dump reshuffles future daily puzzles, so only
// rebuild together with a new WORLD_FROM date.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dump = process.argv[2];
if (!dump || !existsSync(path.join(dump, 'cities5000.txt'))) {
  console.error('Usage: node scripts/build-world.js <folder containing cities5000.txt, countryInfo.txt, admin1CodesASCII.txt>');
  process.exit(1);
}
const MIN_POP = 10000;
// Real towns and cities only: no city districts (PPLX), abandoned/historical/destroyed places,
// farms, localities or religious sites.
const KEEP = new Set(['PPL', 'PPLA', 'PPLA2', 'PPLA3', 'PPLA4', 'PPLA5', 'PPLC', 'PPLG', 'STLMT']);
// Countries whose own alphabet has macron vowels: keep them there (Jūrmala, Whangārei, Kāneʻohe…).
// Everywhere else a macron is a romanisation aid (Tōkyō, Mashhād) and the plain spelling reads better.
const MACRON_OK = new Set(['LV', 'LT', 'NZ', 'US', 'WS', 'TO', 'CK', 'PF', 'KI', 'FJ']);

// ---- countries: client/src/flags.js is the single source of names (and proves a flag exists) ----
const flagsSrc = readFileSync(path.join(root, 'client/src/flags.js'), 'utf8');
const NAME = {}; // ISO code → country name as the game spells it
for (const m of flagsSrc.matchAll(/(?:'([^']+)'|([A-Za-z]+)): '([A-Z]{2})'/g)) NAME[m[3]] = m[1] || m[2];

const tsv = (f) => readFileSync(path.join(dump, f), 'utf8').split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split('\t'));
const ADMIN1 = Object.fromEntries(tsv('admin1CodesASCII.txt').map((c) => [c[0], c[1]]));

const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function km(a, b, c, d) {
  const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

// ---- read the dump (columns per GeoNames readme: 1 name, 2 asciiname, 4 lat, 5 lon, 6 class,
//      7 feature code, 8 country code, 10 admin1 code, 14 population) ----
let towns = [];
const missing = new Set();
for (const c of tsv('cities5000.txt')) {
  const pop = +c[14];
  if (c[6] !== 'P' || !KEEP.has(c[7]) || pop < MIN_POP) continue;
  const cc = c[8];
  if (!NAME[cc]) { missing.add(cc); continue; }
  let name = c[1];
  if (/[^\u0000-ſ]/.test(name) || (!MACRON_OK.has(cc) && /[āēīōūĀĒĪŌŪ]/.test(name))) name = c[2];
  name = name.replace(/[`’‘]/g, "'");
  if (cc === 'JP') name = name.replace(/-shi$/i, '');
  if (name === c[2] && name !== c[1] && ['RU', 'UA', 'BY', 'KZ'].includes(cc)) name = name.replace(/'/g, ''); // soft-sign marks: Ryazan'
  if (/ (Estate|Province)$/.test(name)) continue; // housing estates, provinces filed as towns
  // data-entry leftovers and sub-city units that slipped through as towns
  if (/http|DUPLICATE|[/()[\]]/.test(name) || name.length > 35) continue;
  const country = NAME[cc];
  let region = ADMIN1[`${cc}.${c[10]}`] || '';
  if (norm(region) === norm(name) || norm(region) === norm(country)) region = '';
  towns.push({ id: +c[0], name, region, country, cc, lat: +(+c[4]).toFixed(4), lon: +(+c[5]).toFixed(4), pop, code: c[7], alt: c[3], fame: c[3] ? c[3].split(',').length : 0 });
}
if (missing.size) { console.error('Countries with no entry in client/src/flags.js:', [...missing].join(', ')); process.exit(1); }
for (const cc of new Set(towns.map((t) => t.cc))) {
  if (!existsSync(path.join(root, 'client/public/flags', cc.toLowerCase() + '.svg'))) { console.error('No flag SVG for', cc); process.exit(1); }
}

// ---- one town per label: the prompt shows "name, region, country", so that must be unique ----
const byLabel = new Map();
for (const t of towns) {
  const k = `${norm(t.name)}|${norm(t.region)}|${t.cc}`;
  const prev = byLabel.get(k);
  if (!prev || t.pop > prev.pop) byLabel.set(k, t);
}
const dupes = towns.length - byLabel.size;
towns = [...byLabel.values()];

// ---- merge with the hand-picked list: those entries win and keep their tier ----
const curated = JSON.parse(readFileSync(path.join(root, 'data/places.json'), 'utf8'));
const grid = new Map(); // 1° cells for neighbour lookups
const cell = (lat, lon) => `${Math.floor(lat)}|${Math.floor(lon)}`;
for (const t of towns) { const k = cell(t.lat, t.lon); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
const near = (lat, lon) => { const out = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) out.push(...(grid.get(cell(lat + a, lon + b)) || [])); return out; };
const dropped = new Set();
const unmatched = [];
for (const p of curated) {
  const n = norm(p.name);
  let hit = false, twin = null;
  for (const t of near(p.lat, p.lon)) {
    const d = km(p.lat, p.lon, t.lat, t.lon);
    const sameName = norm(t.name) === n || t.alt.split(',').some((a) => norm(a) === n);
    // same place under the same name, or the dump's spelling of the same big city right on top of it
    if (sameName && d < 60) { dropped.add(t); hit = true; }
    else if (d < 15 && t.pop >= 0.3 * (p.population || Infinity) && (!twin || t.pop > twin.pop)) twin = t;
  }
  if (twin) { dropped.add(twin); hit = true; }
  if (!hit) unmatched.push(p.name);
}
towns = towns.filter((t) => !dropped.has(t));

// ---- districts filed as cities: big, unknown, and sitting on top of a much bigger city
//      (Queens, Pudong, Ümraniye…) ----
const districts = towns.filter((t) => t.pop >= 2e5 && t.fame < 20
  && near(t.lat, t.lon).some((o) => o !== t && o.pop >= 3 * t.pop && km(t.lat, t.lon, o.lat, o.lon) < 25));
towns = towns.filter((t) => !districts.includes(t));

// ---- difficulty. Population alone is a poor guide (GeoNames often gives a whole district's
//      headcount, and a million-person city can be unknown abroad), so fame comes first: the
//      number of alternate names GeoNames holds, i.e. how many languages bother to name the place.
//      Houston 62, Florence 85, Lipetsk 44, Český Krumlov 39, Arifwala (pop 850k) 3. ----
// India, China and the ex-Soviet states get many extra names from their own languages and
// scripts, and US towns from bulk imports, so the same fame score means less there.
const MANY_SCRIPTS = new Set(['IN', 'CN', 'RU', 'UA', 'BY', 'KZ', 'US']);
function tier(t) {
  const capital = t.code === 'PPLC';
  const k = MANY_SCRIPTS.has(t.cc) ? 1.3 : 1;
  if ((t.fame >= 70 * k && t.pop >= 5e5) || (capital && t.fame >= 70)) return 2;
  if ((t.fame >= 40 * k && t.pop >= 1e5) || (t.fame >= 55 * k && t.pop >= 5e4) || (capital && t.pop >= 1e5)) return 3;
  if (t.fame >= 20 || capital || (t.pop >= 3e5 && t.fame >= 8) || (t.code === 'PPLA' && t.pop >= 1e5)) return 4;
  return 5;
}

towns.sort((a, b) => a.id - b.id); // stable order: the daily pick is an index into this list
const rows = [
  ...curated.map((p) => [p.name, 0, p.country, p.lat, p.lon, p.population || 0, p.difficulty ?? 3]),
  ...towns.map((t) => [t.name, t.region || 0, t.country, t.lat, t.lon, t.pop, tier(t)]),
];
writeFileSync(path.join(root, 'data/places-world.json'), '[\n' + rows.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n');

const count = {}; for (const r of rows) count[r[6]] = (count[r[6]] || 0) + 1;
console.log(`wrote ${rows.length} places (${curated.length} hand-picked + ${towns.length} from GeoNames)`);
console.log('per tier:', count);
console.log(`dropped: ${dupes} same-label duplicates, ${dropped.size} already hand-picked, ${districts.length} districts of bigger cities`);
console.log(`hand-picked with no GeoNames twin (landmarks, islands…): ${unmatched.length}`);
if (process.argv.includes('--verbose')) console.log(unmatched.join('; '));

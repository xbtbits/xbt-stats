// Builds every site icon from the LED letters of the logo in site/js/brand.js.
//   icons/favicon.svg + /favicon.ico                   browser tab: "XBT" in 5x7 LED letters on a dim 19-block board
//   icons/icon.svg + icon-180/192/512.png              home screen / app: "XBT" in the logo's letters on a dim 41-block
//                                                      board, square edges (the phone rounds the corners)
// Run: node scripts/make-icons.js
// After changing the home screen icon, bump ?v= on its links (site/*.html, manifest.webmanifest):
// iPhones keep an icon they have already fetched from the same address. After changing the
// favicon, bump ?v= on its two links in site/*.html (browsers cache favicons hard too).
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = (path) => fileURLToPath(new URL(`../site/${path}`, import.meta.url));
const HI = [255, 214, 110], GOLD = [234, 180, 72];
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const hex = (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const n = (v) => +v.toFixed(2);

// Same letters as brand.js ('#' = lit block, 9 rows) and the same gaps.
const GLYPHS = {
  X: ['#........#', '.#......#.', '..#....#..', '...#..#...', '....##....', '...#..#...', '..#....#..', '.#......#.', '#........#'],
  B: ['#########.', '#........#', '#........#', '#........#', '#########.', '#........#', '#........#', '#........#', '#########.'],
  T: ['#########', '....#....', '....#....', '....#....', '....#....', '....#....', '....#....', '....#....', '....#....'],
};
const LETTER_GAP = 2;

// Favicon letters: the header's 9-row glyphs are too fine for a 16 px tab, so a 5x7 set.
const SMALL = {
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
};

// "XBT" centred on a square LED board whose unlit blocks show faintly, so it reads as a sign.
// `round` rounds the corners (share of the width); 0 leaves them square.
function boardSvg({ glyphs, gap: letterGap, board, round = 0, glow }) {
  const S = 512, pitch = S / board, gap = pitch * 0.16, cell = n(pitch - gap), off = gap / 2;
  const letters = [];
  let tx = 0;
  for (const ch of 'XBT') {
    glyphs[ch].forEach((row, y) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') letters.push([tx + i, y]); });
    tx += glyphs[ch][0].length + letterGap;
  }
  const w = tx - letterGap, h = glyphs.X.length;
  const x0 = Math.floor((board - w) / 2), y0 = Math.floor((board - h) / 2);
  const lit = new Set(letters.map(([x, y]) => `${x0 + x},${y0 + y}`));
  const dim = [], on = [];
  for (let y = 0; y < board; y++) {
    for (let x = 0; x < board; x++) {
      const r = `x="${n(x * pitch + off)}" y="${n(y * pitch + off)}" width="${cell}" height="${cell}"`;
      if (lit.has(`${x},${y}`)) on.push(`<rect ${r} fill="${hex(mix(HI, GOLD, (y - y0) / h))}"/>`);
      else dim.push(`<rect ${r}/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}">
  <defs>
    <clipPath id="shape"><rect width="${S}" height="${S}" rx="${n(S * round)}"/></clipPath>
    <filter id="led" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="0" stdDeviation="${n(pitch * 0.5)}" flood-color="#eab448" flood-opacity="${glow}"/></filter>
  </defs>
  <g clip-path="url(#shape)">
    <rect width="${S}" height="${S}" fill="#0b0a06"/>
    <g fill="#eab448" fill-opacity="0.2">${dim.join('')}</g>
    <g filter="url(#led)">
      ${on.join('\n      ')}
    </g>
  </g>
</svg>
`;
}

// .ico holding PNG images (supported by every current browser).
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e); head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

writeFileSync(out('icons/favicon.svg'), boardSvg({ glyphs: SMALL, gap: 1, board: 19, round: 0.18, glow: 0.7 }));
writeFileSync(out('icons/icon.svg'), boardSvg({ glyphs: GLYPHS, gap: LETTER_GAP, board: 41, glow: 0.75 }));

const browser = await chromium.launch();
async function png(svgPath, size) {
  const svg = readFileSync(out(svgPath), 'utf8').replace('<svg ', `<svg width="${size}" height="${size}" `);
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  const data = await page.screenshot({ omitBackground: true });
  await page.close();
  return data;
}
for (const size of [180, 192, 512]) writeFileSync(out(`icons/icon-${size}.png`), await png('icons/icon.svg', size));
writeFileSync(out('favicon.ico'), ico([
  { size: 16, data: await png('icons/favicon.svg', 16) },
  { size: 32, data: await png('icons/favicon.svg', 32) },
]));
await browser.close();
console.log('icons written');

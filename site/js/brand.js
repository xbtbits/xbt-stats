// LED wordmark: "XBT STATS" in gold blocks, drawn on a canvas. The link text stays for
// screen readers and is what shows if this script fails.
(() => {
  const HI = [255, 214, 110], GOLD = [234, 180, 72];
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * Math.min(1, Math.max(0, t))));
  const LETTER_GAP = 2; // blocks between letters

  // Hand-drawn block letters (9 rows, wide like Michroma), so every glyph is crisp and
  // repeated letters are identical. '#' = lit block.
  const GLYPHS = {
    X: ['#........#', '.#......#.', '..#....#..', '...#..#...', '....##....', '...#..#...', '..#....#..', '.#......#.', '#........#'],
    B: ['#########.', '#........#', '#........#', '#........#', '#########.', '#........#', '#........#', '#........#', '#########.'],
    T: ['#########', '....#....', '....#....', '....#....', '....#....', '....#....', '....#....', '....#....', '....#....'],
    S: ['.#########', '#.........', '#.........', '#.........', '.########.', '.........#', '.........#', '.........#', '#########.'],
    A: ['....##....', '...#..#...', '...#..#...', '..#....#..', '..#....#..', '.########.', '.#......#.', '#........#', '#........#'],
    ' ': ['....', '....', '....', '....', '....', '....', '....', '....', '....'],
  };
  const CAPS = 9;

  // Lit blocks for the text, or null if a character has no glyph (the plain text logo stays).
  function letters(text) {
    const lit = [];
    let x = 0;
    for (const ch of text) {
      const rows = GLYPHS[ch];
      if (!rows) return null;
      rows.forEach((row, y) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') lit.push([x + i, y]); });
      x += rows[0].length + LETTER_GAP;
    }
    return { lit, cols: x - LETTER_GAP };
  }

  const GLOW = 4; // room for the glow around the edge blocks, in CSS px

  // Biggest block size (3px, else 2px) at which the whole logo fits the header width.
  function pickPitch(a, wBlocks) {
    const top = a.parentElement;
    const cs = getComputedStyle(top);
    const room = top.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return wBlocks * 3 + GLOW * 2 <= room ? 3 : 2;
  }

  function draw(a, label, pitch) {
    const { lit, cols } = letters(label.toUpperCase());
    const wBlocks = cols, hBlocks = CAPS;
    const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
    const cv = document.createElement('canvas');
    const cssW = wBlocks * pitch + GLOW * 2, cssH = hBlocks * pitch + GLOW * 2;
    cv.width = cssW * dpr; cv.height = cssH * dpr;
    cv.style.width = `${cssW}px`; cv.style.height = `${cssH}px`;
    cv.setAttribute('aria-hidden', 'true');
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);
    g.translate(GLOW, GLOW);
    g.shadowColor = 'rgba(234, 180, 72, 0.6)'; g.shadowBlur = pitch + 2;
    const block = (x, y, col) => { g.fillStyle = `rgb(${col})`; g.fillRect(x * pitch, y * pitch, pitch - 1, pitch - 1); };
    for (const [x, y] of lit) block(x, y, mix(HI, GOLD, y / CAPS));
    const text = document.createElement('span');
    text.className = 'sr-only';
    text.textContent = label;
    a.replaceChildren(cv, text);
    a.classList.add('led');
  }

  const a = document.querySelector('.wordmark');
  const label = a?.textContent.trim();
  const glyphs = label && letters(label.toUpperCase());
  if (!glyphs) return;
  const wBlocks = glyphs.cols;
  let pitch = pickPitch(a, wBlocks);
  draw(a, label, pitch);
  // Redraw only when a resize (e.g. turning the phone) changes which block size fits.
  window.addEventListener('resize', () => {
    const next = pickPitch(a, wBlocks);
    if (next !== pitch) { pitch = next; draw(a, label, pitch); }
  });
})();

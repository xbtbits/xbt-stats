// BITCOIN ticker: the word runs right to left across the whole screen on the page's own
// 6px LED grid, behind the XBT STATS logo row, one block at a time like a stadium sign.
// The strip is drawn once; a CSS animation (site.css .ticker) moves it in whole 6px steps,
// so no script runs per frame. Decoration only: hidden from screen readers, never takes
// clicks. With Reduce Motion the word stands still in the middle of the screen.
(() => {
  const PITCH = 6; // the body's block grid (site.css): a 1px dark line every 6px
  const STEP_MS = 90; // one block to the left every 90 ms
  const GAP = 26; // blocks between one BITCOIN and the next
  const COLOR = 'rgba(251, 204, 92, 0.2)'; // faint: the logo and tabs stay easy to read on top

  // Same 9-row, wide letters as the XBT STATS logo (brand.js).
  const GLYPHS = {
    B: ['#########.', '#........#', '#........#', '#........#', '#########.', '#........#', '#........#', '#........#', '#########.'],
    I: ['#', '#', '#', '#', '#', '#', '#', '#', '#'],
    T: ['#########', '....#....', '....#....', '....#....', '....#....', '....#....', '....#....', '....#....', '....#....'],
    C: ['.#########', '#.........', '#.........', '#.........', '#.........', '#.........', '#.........', '#.........', '.#########'],
    O: ['.########.', '#........#', '#........#', '#........#', '#........#', '#........#', '#........#', '#........#', '.########.'],
    N: ['#........#', '##.......#', '#.#......#', '#..#.....#', '#...#....#', '#....#...#', '#.....#..#', '#......#.#', '#.......##'],
  };
  const ROWS = 9;
  const cells = [];
  let width = 0;
  for (const ch of 'BITCOIN') {
    GLYPHS[ch].forEach((row, y) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') cells.push([width + i, y]); });
    width += GLYPHS[ch][0].length + 2;
  }
  width -= 2;
  const span = width + GAP; // one word plus its gap, in blocks: the animation's repeat

  const header = document.querySelector('.top');
  const logo = document.querySelector('.wordmark');
  if (!header || !logo) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  // Box (masked at both screen edges) from the page's top-left down to the header's
  // bottom, so the blocks land on the grid; the strip inside it slides left.
  const box = document.createElement('div');
  box.className = 'ticker';
  box.setAttribute('aria-hidden', 'true');
  const cv = document.createElement('canvas');
  box.append(cv);
  document.body.prepend(box);
  const g = cv.getContext('2d');
  box.style.setProperty('--ticker-shift', `${-span * PITCH}px`);
  box.style.setProperty('--ticker-steps', String(span));
  box.style.setProperty('--ticker-time', `${span * STEP_MS}ms`);

  function draw() {
    const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
    const W = document.documentElement.clientWidth;
    const H = Math.ceil(header.getBoundingClientRect().bottom + window.scrollY);
    const cols = Math.ceil(W / PITCH);
    // Moving: copies every `span` blocks, one span wider than the screen so the loop is seamless.
    const stripCols = still.matches ? cols : cols + span;
    cv.width = stripCols * PITCH * dpr; cv.height = H * dpr;
    cv.style.width = `${stripCols * PITCH}px`; cv.style.height = `${H}px`;
    box.style.height = `${H}px`;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, stripCols * PITCH, H);
    g.fillStyle = COLOR;
    const r = logo.getBoundingClientRect();
    const y0 = Math.round(((r.top + r.bottom) / 2 + window.scrollY) / PITCH - ROWS / 2); // centred on the logo row
    const starts = still.matches
      ? [Math.round((cols - width) / 2)]
      : Array.from({ length: Math.ceil(stripCols / span) }, (_, k) => k * span);
    for (const ox of starts) {
      for (const [x, y] of cells) g.fillRect((ox + x) * PITCH + 1, (y0 + y) * PITCH + 1, PITCH - 1, PITCH - 1);
    }
  }

  // Drawn once the page has loaded (fonts included), so measuring the header never forces
  // an early layout while the page is still filling in; redrawn when the header resizes.
  let last = '';
  const start = () => {
    new ResizeObserver(() => {
      const key = `${document.documentElement.clientWidth}x${header.offsetHeight}`;
      if (key !== last) { last = key; draw(); }
    }).observe(header);
    still.addEventListener('change', draw);
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
})();

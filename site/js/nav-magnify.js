// Tab magnification like the Mac Dock: with a mouse over the tabs, the one under the pointer
// grows most and its neighbours a little less, and the row spreads apart so nothing overlaps.
// Transforms only, so the page never reflows. Mouse and trackpad only (phones keep plain tabs);
// off with Reduce Motion.
(() => {
  const MAX = 1.22; // size of the tab right under the pointer
  const REACH = 80; // px: how far the growth spreads to the neighbours
  const nav = document.querySelector('.nav');
  if (!nav) return;
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const links = [...nav.querySelectorAll('a')];

  let base = null; // untransformed boxes, measured when the pointer comes in
  let frame = 0, lastX = 0;

  function measure() {
    // Layout boxes (offset*), not getBoundingClientRect: a tab may still be easing back from
    // its last transform, and the measure must be of the plain row.
    const n = nav.getBoundingClientRect();
    const boxes = links.map((a) => ({ a, l: n.left + a.offsetLeft - nav.offsetLeft, w: a.offsetWidth, top: a.offsetTop }));
    // One row only: on wrapped layouts (two rows of tabs) magnification stays off.
    if (boxes.some((b) => Math.abs(b.top - boxes[0].top) > 2)) return null;
    return boxes.sort((p, q) => p.l - q.l);
  }

  function apply() {
    frame = 0;
    if (!base) return;
    const x = lastX;
    const scale = base.map((b) => 1 + (MAX - 1) * Math.exp(-(((b.l + b.w / 2 - x) / REACH) ** 2)));
    // Lay the grown tabs out with the same gaps, then slide the row so the point under the
    // pointer stays under it (like the Dock), without passing the row's original right edge.
    const lefts = [];
    let cur = 0;
    base.forEach((b, i) => { lefts.push(cur); cur += b.w * scale[i] + (i < base.length - 1 ? base[i + 1].l - (b.l + b.w) : 0); });
    let anchorNew = null;
    for (let i = 0; i < base.length && anchorNew == null; i++) {
      const b = base[i];
      if (x <= b.l + b.w) {
        anchorNew = x < b.l && i > 0
          ? lefts[i - 1] + base[i - 1].w * scale[i - 1] + (x - (base[i - 1].l + base[i - 1].w)) // in the gap before tab i
          : lefts[i] + Math.max(0, x - b.l) * scale[i];
      }
    }
    if (anchorNew == null) anchorNew = cur;
    let offset = x - anchorNew;
    const last = base.length - 1;
    const rightEdge = base[last].l + base[last].w;
    offset = Math.min(offset, rightEdge - (lefts[last] + base[last].w * scale[last]));
    base.forEach((b, i) => {
      b.a.style.transform = `translateX(${(lefts[i] + offset - b.l).toFixed(1)}px) scale(${scale[i].toFixed(3)})`;
    });
  }

  function reset() {
    base = null;
    nav.classList.remove('magnify');
    for (const a of links) a.style.transform = '';
  }

  nav.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse' || !fine.matches || still.matches) return;
    base = measure();
    if (base) nav.classList.add('magnify');
  });
  nav.addEventListener('pointermove', (e) => {
    if (!base) return;
    lastX = e.clientX;
    if (!frame) frame = requestAnimationFrame(apply);
  });
  nav.addEventListener('pointerleave', reset);
  window.addEventListener('resize', reset);
})();

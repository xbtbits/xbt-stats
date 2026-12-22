import * as f from './format.js';
import { setText } from './dom.js';
import { firstMaturity } from './nodes-calc.js';

// The "First 180-day maturity (est.)" line on the Dashboard's Mining card and the Nodes page.
// `softFork` is from /api/nodes, `chain` from /api/snapshot (null until it arrives).
export function renderMaturity(softFork, chain) {
  const m = firstMaturity(softFork.name, softFork.startHeight, chain);
  const value = document.querySelector('[data-k="fork.maturity"]');
  value.closest('.row').hidden = !m; // a rule with no length in days has no date to show
  if (!m) return;
  value.previousElementSibling.textContent = `First ${m.days}-day maturity${m.reached ? '' : ' (est.)'}`;
  setText('fork.maturity', m.reached ? 'Reached' : f.fmtDate(m.eta));
  value.title = `The reward from block ${f.fmtInt(softFork.startHeight)} can be spent from block ${f.fmtInt(m.height)}. Each later reward unlocks ${f.fmtInt(m.height - softFork.startHeight)} blocks after its own block.`;
}

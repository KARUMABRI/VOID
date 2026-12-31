// Movement. With "reduce motion" on in Windows, or animations off in the
// settings, everything just happens.
import { prefs } from './prefs.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const GLIDE = 'cubic-bezier(.22, 1, .36, 1)';
const still = () => calm.matches || !prefs.motion || document.hidden;

/* Applies a layout change and lets elements with a view-transition-name travel
   from their old place to the new one. */
export function morph(update, className = '') {
  if (still()) { update(); return; }
  const root = document.documentElement;
  if (className) root.classList.add(className);
  const t = document.startViewTransition(update);
  t.ready.catch(() => {}); // skipped when another one starts: the update still ran
  t.finished.catch(() => {}).then(() => { if (className) root.classList.remove(className); });
}

/* Makes `box` show exactly `items`, reusing one node per key. New rows slide
   in, removed ones fade out, and the rest glide to their new places. */
export function syncList(box, items, keyOf, make, update) {
  const nodes = box.nodes ??= new Map();
  const wanted = new Map(items.map((item) => [keyOf(item), item]));
  const same = nodes.size === wanted.size && [...nodes.keys()].every((k, i) => k === keyOf(items[i]));
  if (same) { for (const [k, node] of nodes) update(node, wanted.get(k)); return; }

  const animate = !still() && box.checkVisibility();
  const before = new Map();
  if (animate) for (const [k, node] of nodes) before.set(k, node.getBoundingClientRect());
  const frame = animate && box.getBoundingClientRect();

  for (const [k, node] of nodes) if (!wanted.has(k)) { nodes.delete(k); leave(node, before.get(k), frame, box); }
  let place = box.firstElementChild;
  const skipLeaving = () => { while (place?.leaving) place = place.nextElementSibling; };
  const order = [];
  for (const [k, item] of wanted) {
    const node = nodes.get(k) ?? make(item);
    skipLeaving();
    if (node === place) place = place.nextElementSibling;
    else box.insertBefore(node, place);
    update(node, item);
    order.push([k, node]);
  }
  nodes.clear();
  for (const [k, node] of order) nodes.set(k, node);
  if (!animate) return;

  for (const [k, node] of order) {
    const was = before.get(k);
    if (!was) { node.animate([{ opacity: 0, transform: 'translateY(12px) scale(.96)' }, {}], { duration: 380, easing: GLIDE }); continue; }
    const now = node.getBoundingClientRect();
    const dx = was.x - now.x, dy = was.y - now.y;
    if (dx || dy) node.animate([{ transform: `translate(${dx}px, ${dy}px)` }, {}], { duration: 380, easing: GLIDE });
  }
}

function leave(node, rect, frame, box) {
  if (!rect) { node.remove(); return; }
  node.leaving = true;
  node.inert = true;
  Object.assign(node.style, { position: 'absolute', margin: 0, width: `${rect.width}px`, height: `${rect.height}px`, left: `${rect.x - frame.x + box.scrollLeft}px`, top: `${rect.y - frame.y + box.scrollTop}px` });
  node.animate([{}, { opacity: 0, transform: 'scale(.94)' }], { duration: 180, easing: 'ease-in' }).finished.catch(() => {}).then(() => node.remove());
}

// Plays once, restarting if it was already playing.
export function play(node, className) {
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
  node.addEventListener('animationend', () => node.classList.remove(className), { once: true });
}

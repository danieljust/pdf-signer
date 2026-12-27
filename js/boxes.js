// Signature Box geometry. A box is {cx, cy, w}: centre and width as fractions of
// the displayed page. Its height always follows the Signature's proportions.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const PLACEHOLDER_ASPECT = 3;
export const MIN_WIDTH = 0.05;

/** Box rectangle in page fractions, kept wholly on the page. */
export function rect(box, page, aspect) {
  // height as a fraction of page height, per unit of width fraction
  const k = page.width / (aspect * page.height);
  const w = clamp(box.w, Math.min(MIN_WIDTH, 1 / k), Math.min(1, 1 / k));
  const h = w * k;
  return { x: clamp(box.cx - w / 2, 0, 1 - w), y: clamp(box.cy - h / 2, 0, 1 - h), w, h };
}

/** Moves or resizes a box so that it matches a rectangle that is on the page. */
export function settle(box, page, aspect) {
  const r = rect(box, page, aspect);
  return { ...box, cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w };
}

/** Resize from the bottom-right corner, holding the top-left corner still. */
export function resize(box, page, aspect, width) {
  const from = rect(box, page, aspect);
  const k = page.width / (aspect * page.height);
  const w = clamp(width, MIN_WIDTH, Math.max(MIN_WIDTH, Math.min(1 - from.x, (1 - from.y) / k)));
  return { ...box, w, cx: from.x + w / 2, cy: from.y + (w * k) / 2 };
}

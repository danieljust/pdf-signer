// Signature Box geometry. A box is {cx, cy, w, angle}: centre and width as
// fractions of the displayed page, angle in degrees clockwise. Its height always
// follows the Signature's proportions.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const PLACEHOLDER_ASPECT = 3;
export const MIN_WIDTH = 0.05;

/** Size, in page units, of the upright rectangle around a turned one. */
function extent(w, h, angle = 0) {
  const cos = Math.abs(Math.cos((angle * Math.PI) / 180)), sin = Math.abs(Math.sin((angle * Math.PI) / 180));
  return { w: w * cos + h * sin, h: w * sin + h * cos };
}

/**
 * The box before turning, in page fractions, placed so that it stays wholly on
 * the page once turned about its centre.
 */
export function rect(box, page, aspect) {
  const around = extent(1, 1 / aspect, box.angle); // per unit of width
  const widest = Math.min(page.width / around.w, page.height / around.h, page.width, aspect * page.height);
  const px = clamp(box.w * page.width, Math.min(MIN_WIDTH * page.width, widest), widest);
  const w = px / page.width, h = px / aspect / page.height;
  const halfW = (around.w * px) / 2 / page.width, halfH = (around.h * px) / 2 / page.height;
  const cx = clamp(box.cx, halfW, Math.max(halfW, 1 - halfW));
  const cy = clamp(box.cy, halfH, Math.max(halfH, 1 - halfH));
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Moves, turns or resizes a box so that it matches a rectangle that is on the page. */
export function settle(box, page, aspect) {
  const r = rect(box, page, aspect);
  return { ...box, cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: r.w };
}

/** Resize: an upright box holds its top-left corner, a turned one its centre. */
export function resize(box, page, aspect, width) {
  const from = rect(box, page, aspect);
  const k = page.width / (aspect * page.height); // height fraction per width fraction
  if (box.angle) return settle({ ...box, w: Math.max(MIN_WIDTH, width) }, page, aspect);
  const w = clamp(width, MIN_WIDTH, Math.max(MIN_WIDTH, Math.min(1 - from.x, (1 - from.y) / k)));
  return { ...box, w, cx: from.x + w / 2, cy: from.y + (w * k) / 2 };
}

/** An angle in -180..180, caught by the nearest quarter turn when close to it. */
export function snap(angle, within = 4) {
  const quarter = Math.round(angle / 90) * 90;
  const next = Math.abs(angle - quarter) <= within ? quarter : angle;
  return ((((next + 180) % 360) + 360) % 360) - 180;
}

/** Corners of the turned box, in page units with y running down. */
export function corners(box, page, aspect) {
  const r = rect(box, page, aspect);
  const cx = (r.x + r.w / 2) * page.width, cy = (r.y + r.h / 2) * page.height;
  const hw = (r.w * page.width) / 2, hh = (r.h * page.height) / 2;
  const cos = Math.cos(((box.angle ?? 0) * Math.PI) / 180), sin = Math.sin(((box.angle ?? 0) * Math.PI) / 180);
  const at = (x, y) => [cx + x * cos - y * sin, cy + x * sin + y * cos];
  return { topLeft: at(-hw, -hh), bottomLeft: at(-hw, hh), bottomRight: at(hw, hh) };
}

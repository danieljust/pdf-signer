// Extraction: turns the pixels of a Signature Image into the Signature alone.
// Pure functions over {data, width, height} RGBA, so they run in tests too.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Brightness of every pixel, with any transparency laid over white paper. */
function flatten({ data, width, height }) {
  const n = width * height;
  const rgb = new Float32Array(n * 3);
  const value = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = data[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = data[i * 4 + c] * a + 255 * (1 - a);
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
    // Mixing in the darkest channel keeps blue ink as visible as black.
    value[i] = (Math.min(r, g, b) + 0.299 * r + 0.587 * g + 0.114 * b) / 2;
  }
  return { rgb, value };
}

/** Paper brightness under each pixel, so shadows and uneven light cancel out. */
function paper(value, width, height) {
  const cell = Math.max(8, Math.round(Math.max(width, height) / 40));
  const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell);
  const grid = new Float32Array(cols * rows);
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const hist = new Uint32Array(256);
      let count = 0;
      for (let y = gy * cell; y < Math.min(height, (gy + 1) * cell); y++) {
        for (let x = gx * cell; x < Math.min(width, (gx + 1) * cell); x++) {
          hist[value[y * width + x] | 0]++;
          count++;
        }
      }
      let seen = 0, level = 255;
      for (; level > 0; level--) {
        seen += hist[level];
        if (seen >= count * 0.1) break;
      }
      grid[gy * cols + gx] = level;
    }
  }
  // A cell filled by a thick stroke borrows the paper brightness next to it.
  const spread = new Float32Array(grid.length);
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const near = [];
      for (let y = Math.max(0, gy - 1); y <= Math.min(rows - 1, gy + 1); y++) {
        for (let x = Math.max(0, gx - 1); x <= Math.min(cols - 1, gx + 1); x++) near.push(grid[y * cols + x]);
      }
      near.sort((a, b) => a - b);
      spread[gy * cols + gx] = Math.max(grid[gy * cols + gx], near[Math.floor(near.length / 2)]);
    }
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const fy = clamp(y / cell - 0.5, 0, rows - 1), y0 = fy | 0, y1 = Math.min(rows - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = clamp(x / cell - 0.5, 0, cols - 1), x0 = fx | 0, x1 = Math.min(cols - 1, x0 + 1), tx = fx - x0;
      const top = spread[y0 * cols + x0] * (1 - tx) + spread[y0 * cols + x1] * tx;
      const bottom = spread[y1 * cols + x0] * (1 - tx) + spread[y1 * cols + x1] * tx;
      out[y * width + x] = Math.max(1, top * (1 - ty) + bottom * ty);
    }
  }
  return out;
}

/** Otsu's method: the darkness level that best separates ink from paper. */
function split(dark) {
  const hist = new Float64Array(256);
  for (let i = 0; i < dark.length; i++) hist[(dark[i] * 255) | 0]++;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let low = 0, lowSum = 0, best = 0, bestAt = 0;
  for (let i = 0; i < 256; i++) {
    low += hist[i];
    lowSum += i * hist[i];
    const high = dark.length - low;
    if (!low || !high) continue;
    const gap = lowSum / low - (sum - lowSum) / high;
    const score = low * high * gap * gap;
    if (score > best) { best = score; bestAt = i; }
  }
  return bestAt / 255;
}

/** Erases long, thin, near-horizontal printed lines, keeping strokes that cross them. */
function removeLines(alpha, width, height) {
  const need = Math.floor(width * 0.45);
  const ink = (x, y) => y >= 0 && y < height && alpha[y * width + x] > 0.3;
  for (let pass = 0; pass < 4; pass++) {
    let best = null;
    for (let step = -20; step <= 20; step++) {
      const slope = Math.tan((step * 0.25 * Math.PI) / 180);
      for (let base = -Math.ceil(Math.abs(slope) * width); base < height + Math.abs(slope) * width; base++) {
        let run = 0, gap = 0, longest = 0;
        for (let x = 0; x < width; x++) {
          const y = Math.round(base + slope * x);
          if (ink(x, y)) { run += gap + 1; gap = 0; if (run > longest) longest = run; }
          else if (run && ++gap > 6) { run = 0; gap = 0; }
        }
        if (longest >= need && (!best || longest > best.longest)) best = { slope, base, longest };
      }
    }
    if (!best) return;

    const spans = [];
    for (let x = 0; x < width; x++) {
      const y = Math.round(best.base + best.slope * x);
      let hit = null;
      for (const dy of [0, -1, 1, -2, 2]) if (ink(x, y + dy)) { hit = y + dy; break; }
      if (hit === null) continue;
      let top = hit, bottom = hit;
      while (top > 0 && alpha[(top - 1) * width + x] > 0.05) top--;
      while (bottom < height - 1 && alpha[(bottom + 1) * width + x] > 0.05) bottom++;
      spans.push({ x, top, bottom });
    }
    const sizes = spans.map((s) => s.bottom - s.top + 1).sort((a, b) => a - b);
    const typical = sizes[Math.floor(sizes.length / 2)];
    if (typical > Math.max(6, height * 0.06)) return; // too thick to be a ruled line
    for (const { x, top, bottom } of spans) {
      if (bottom - top + 1 > typical * 1.5 + 1) continue; // a pen stroke crosses here
      for (let y = top; y <= bottom; y++) alpha[y * width + x] = 0;
    }
  }
}

/** Keeps connected marks, dropping dust and dark bands along the photo's edges. */
function keepStrokes(alpha, width, height) {
  const n = width * height;
  const seen = new Uint8Array(n), keep = new Uint8Array(n);
  const stack = new Int32Array(n);
  const dust = Math.max(6, Math.round(n * 0.00002));
  for (let start = 0; start < n; start++) {
    if (seen[start] || alpha[start] <= 0.25) continue;
    const members = [];
    let size = 1, peak = 0, x0 = width, x1 = 0, y0 = height, y1 = 0;
    stack[0] = start;
    seen[start] = 1;
    while (size) {
      const i = stack[--size];
      members.push(i);
      const x = i % width, y = (i / width) | 0;
      peak = Math.max(peak, alpha[i]);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
          const j = ny * width + nx;
          if (!seen[j] && alpha[j] > 0.25) { seen[j] = 1; stack[size++] = j; }
        }
      }
    }
    const touches = x0 === 0 || y0 === 0 || x1 === width - 1 || y1 === height - 1;
    const long = x1 - x0 + 1 > width * 0.6 || y1 - y0 + 1 > height * 0.6;
    const solid = members.length / ((x1 - x0 + 1) * (y1 - y0 + 1)) > 0.3;
    if (members.length < dust || peak < 0.6 || (touches && long && solid)) continue;
    for (const i of members) keep[i] = 1;
  }
  // One pixel of soft edge around each kept stroke keeps it smooth.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (keep[i]) continue;
      const beside = (x > 0 && keep[i - 1]) || (x < width - 1 && keep[i + 1]) ||
        (y > 0 && keep[i - width]) || (y < height - 1 && keep[i + width]);
      if (!beside) alpha[i] = 0;
    }
  }
}

/**
 * @param {{data: Uint8ClampedArray, width: number, height: number}} image
 * @param {{strength?: number, lines?: boolean}} options strength 0..100 (50 is automatic)
 * @returns cropped RGBA of the Signature, or null when no pen strokes are found
 */
export function extractSignature(image, { strength = 50, lines = true } = {}) {
  const { width, height } = image;
  const { rgb, value } = flatten(image);
  const bg = paper(value, width, height);
  const dark = new Float32Array(width * height);
  for (let i = 0; i < dark.length; i++) dark[i] = clamp(1 - value[i] / bg[i], 0, 1);

  const auto = clamp(split(dark) * 0.8, 0.12, 0.45);
  const level = clamp(auto * 2 ** ((50 - strength) / 30), 0.04, 0.85);
  const alpha = new Float32Array(width * height);
  for (let i = 0; i < alpha.length; i++) {
    const t = clamp((dark[i] - level * 0.6) / (level * 0.7), 0, 1);
    alpha[i] = t * t * (3 - 2 * t);
  }
  if (lines) removeLines(alpha, width, height);
  keepStrokes(alpha, width, height);

  let x0 = width, x1 = -1, y0 = height, y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] < 0.25) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return null;
  const pad = Math.max(2, Math.round(Math.max(x1 - x0, y1 - y0) * 0.02));
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);

  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y + y0) * width + x + x0, o = (y * w + x) * 4;
      // Dividing by the paper brightness removes shade but keeps the ink colour.
      for (let c = 0; c < 3; c++) data[o + c] = (rgb[i * 3 + c] * 255) / bg[i];
      data[o + 3] = Math.round(alpha[i] * 255);
    }
  }
  return { data, width: w, height: h };
}

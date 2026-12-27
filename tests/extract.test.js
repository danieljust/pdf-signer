import test from 'node:test';
import assert from 'node:assert/strict';
import { extractSignature } from '../js/extract.js';

const W = 600, H = 240;

function canvas(shade = () => 235) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = shade(x, y);
    data.set([v, v, v, 255], (y * W + x) * 4);
  }
  return { data, width: W, height: H };
}

function dot(img, x, y, r, rgb) {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    img.data.set([...rgb, 255], ((y + dy) * W + x + dx) * 4);
  }
}

/** A wavy "signature" from x=150 to x=450. */
function scribble(img, rgb = [20, 30, 120]) {
  for (let x = 150; x <= 450; x++) dot(img, x, Math.round(110 + 45 * Math.sin(x / 18)), 2, rgb);
  return img;
}

const solid = (out) => out.data.filter((_, i) => i % 4 === 3 && out.data[i] > 128).length;

test('keeps only the strokes, cropped, in their ink colour', () => {
  const out = extractSignature(scribble(canvas()));
  assert.ok(out.width > 295 && out.width < 330, `width ${out.width}`);
  assert.ok(out.height > 90 && out.height < 115, `height ${out.height}`);
  assert.equal(out.data[3], 0, 'corner is transparent');
  const i = out.data.findIndex((v, k) => k % 4 === 3 && v === 255) - 3;
  assert.ok(out.data[i + 2] > out.data[i] + 50, 'ink stays blue');
});

test('ignores a shadow across the paper', () => {
  const lit = extractSignature(scribble(canvas()));
  const shaded = extractSignature(scribble(canvas((x) => Math.round(240 - (x / W) * 110))));
  assert.ok(Math.abs(shaded.width - lit.width) <= 4);
  assert.ok(Math.abs(solid(shaded) - solid(lit)) < solid(lit) * 0.2);
});

test('removes a slightly tilted printed line but not the strokes crossing it', () => {
  const img = canvas();
  for (let x = 20; x < 580; x++) dot(img, x, Math.round(140 + x * 0.015), 1, [60, 60, 60]);
  scribble(img);
  const out = extractSignature(img);
  assert.ok(out.width < 330, `line is gone, width ${out.width}`);
  assert.ok(solid(out) > solid(extractSignature(scribble(canvas()))) * 0.9, 'strokes survive');
  assert.ok(extractSignature(img, { lines: false }).width > 540, 'line stays when asked');
});

test('reads ink on a transparent background', () => {
  const img = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
  scribble(img, [0, 0, 0]);
  const out = extractSignature(img);
  assert.ok(out.width < 330 && solid(out) > 800);
});

test('drops a dark table edge along the side of a photo', () => {
  const out = extractSignature(scribble(canvas((x) => (x < 40 ? 70 : 235))));
  assert.ok(out.width < 330, `width ${out.width}`);
});

test('reports blank paper as no signature', () => {
  assert.equal(extractSignature(canvas()), null);
  assert.equal(extractSignature(canvas((x, y) => 225 + ((x * 7 + y * 13) % 9))), null);
});

/** A small printed "letter": a hollow block, like print seen in a photo. */
function letter(img, x, y, rgb = [30, 30, 30]) {
  for (let i = 0; i <= 14; i++) for (const [px, py] of [[x, y + i], [x + 10, y + i], [x + Math.min(i, 10), y], [x + Math.min(i, 10), y + 14]]) {
    dot(img, px, py, 1, rgb);
  }
}
const word = (img, x, y, n, rgb) => { for (let i = 0; i < n; i++) letter(img, x + i * 16, y, rgb); };
const rule = (img, x0, y0, x1, y1) => {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= n; i++) dot(img, Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), 1, [50, 50, 50]);
};

/** A signature on a form: printed words around it, ruled lines through and beside it. */
function form(ink) {
  const img = scribble(canvas(), ink);
  word(img, 40, 20, 12);
  word(img, 60, 190, 7);
  word(img, 330, 205, 8);
  rule(img, 30, 150, 570, 154);
  rule(img, 100, 180, 280, 180); // a short line
  rule(img, 560, 20, 560, 220); // a table edge
  return img;
}

for (const [name, ink] of [['blue', [20, 30, 120]], ['black', [15, 15, 15]]]) {
  test(`leaves printed text and lines behind (${name} ink)`, () => {
    const out = extractSignature(form(ink));
    const clean = extractSignature(scribble(canvas(), ink));
    assert.ok(out.width <= clean.width + 8 && out.height <= clean.height + 8, `${out.width}x${out.height} vs ${clean.width}x${clean.height}`);
    assert.ok(solid(out) > solid(clean) * 0.85 && solid(out) < solid(clean) * 1.1, `${solid(out)} vs ${solid(clean)}`);
  });
}

test('blue ink sheds black print that touches it', () => {
  const img = scribble(canvas());
  word(img, 280, 105, 6); // printed over the middle of the signature
  const out = extractSignature(img);
  let black = 0;
  for (let i = 0; i < out.data.length; i += 4) if (out.data[i + 3] > 200 && out.data[i + 2] - out.data[i] < 20) black++;
  assert.ok(black < 40, `${black} black pixels left`);
});

test('keeps a dot and a second name', () => {
  const img = scribble(canvas());
  dot(img, 240, 50, 3, [20, 30, 120]);
  for (let x = 480; x <= 570; x++) dot(img, x, Math.round(110 + 35 * Math.sin(x / 12)), 2, [20, 30, 120]);
  const out = extractSignature(img);
  assert.ok(out.width > 415, `second name kept, width ${out.width}`);
  assert.ok(out.height > extractSignature(scribble(canvas())).height, 'dot kept');
});

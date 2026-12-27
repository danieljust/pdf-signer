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

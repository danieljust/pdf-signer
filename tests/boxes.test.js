import test from 'node:test';
import assert from 'node:assert/strict';
import { rect, resize, settle } from '../js/boxes.js';

const page = { width: 600, height: 800 };

test('box keeps the signature proportions', () => {
  const r = rect({ cx: 0.5, cy: 0.5, w: 0.3 }, page, 3);
  assert.ok(Math.abs((r.w * page.width) / (r.h * page.height) - 3) < 1e-9);
});

test('a click at the edge keeps the box on the page', () => {
  const r = rect({ cx: 1, cy: 0, w: 0.3 }, page, 3);
  assert.equal(r.x, 0.7);
  assert.equal(r.y, 0);
});

test('a very tall signature still fits', () => {
  const r = rect({ cx: 0.5, cy: 0.5, w: 1 }, page, 0.2);
  assert.ok(r.h <= 1 && r.w <= 1);
});

test('resizing holds the top-left corner still', () => {
  const box = settle({ cx: 0.4, cy: 0.4, w: 0.2 }, page, 3);
  const a = rect(box, page, 3), b = rect(resize(box, page, 3, 0.4), page, 3);
  assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9);
  assert.equal(b.w, 0.4);
});

// Wires the screen together. Everything lives in these variables and nowhere
// else: closing the page discards it (docs/adr/0001).
import * as PDFLib from '../vendor/pdf-lib/pdf-lib.esm.min.js';
import { PLACEHOLDER_ASPECT, rect, resize, settle } from './boxes.js';
import { startCloud } from './cloud.js';
import { signPdf } from './export.js';
import { extractSignature } from './extract.js';
import { readImage, toPng } from './signature.js';
import { loadPdf } from './viewer.js';

const $ = (id) => document.getElementById(id);

let source = null; // {bytes, name, viewer}
let picture = null; // canvas holding the Signature Image
let crop = null; // {x, y, w, h} as fractions of the picture
let signature = null; // {bytes, url, width, height}
let boxes = [];
let selected = null;
let nextId = 1;
let openRequest = 0;
let extractRequest = 0;

const aspect = () => (signature ? signature.width / signature.height : PLACEHOLDER_ASPECT);
const nextFrame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));

// ---------- Source PDF ----------

async function openPdf(file) {
  if (!file) return;
  const request = ++openRequest;
  const error = source ? $('status') : $('start-error');
  $('start-error').textContent = '';
  const buttons = document.querySelectorAll('[data-open]');
  buttons.forEach((b) => b.setAttribute('aria-busy', 'true'));
  error.textContent = `Opening ${file.name}…`;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    // Load with the writing library first, so a PDF that cannot be signed
    // is refused now rather than at download.
    await PDFLib.PDFDocument.load(bytes);
    const viewer = await loadPdf(bytes);
    if (request !== openRequest) return;
    source = { bytes, name: file.name, viewer };
    boxes = [];
    selected = null;
    $('pages').replaceChildren();
    $('start').hidden = true;
    $('work').hidden = false;
    $('doc-actions').hidden = false;
    $('file-name').hidden = false;
    $('file-name').textContent = file.name;
    document.body.classList.remove('is-empty');
    window.scrollTo(0, 0);
    viewer.show($('pages'));
    refresh();
  } catch (problem) {
    console.error(problem);
    if (request !== openRequest) return;
    error.textContent = /encrypt|password/i.test(`${problem?.name} ${problem?.message}`)
      ? 'That PDF is password-protected. Save a copy without protection, then open it here.'
      : 'That file could not be read as a PDF. Choose another one.';
  } finally {
    buttons.forEach((b) => b.removeAttribute('aria-busy'));
  }
}

function refresh() {
  if (!source) return;
  $('download').disabled = !signature || boxes.length === 0;
  const count = boxes.length === 1 ? '1 signature box' : `${boxes.length} signature boxes`;
  $('status').textContent = boxes.length === 0
    ? 'Click a page where you want to sign.'
    : signature ? `${count}. Drag to move, or drag the lower corner to resize.` : `${count}. Upload your signature to fill ${boxes.length === 1 ? 'it' : 'them'}.`;
}

// ---------- Signature Boxes ----------

const icons = {
  delete: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg>',
  size: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 5v6H5"/></svg>',
};

function place(box) {
  const r = rect(box, source.viewer.pages[box.page], aspect());
  Object.assign(box.element.style, { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
}

function fill(box) {
  const content = box.element.querySelector('.box__content');
  if (signature) {
    const img = new Image();
    img.src = signature.url;
    img.alt = '';
    content.replaceChildren(img);
  } else {
    const text = document.createElement('span');
    text.className = 'box__empty';
    text.textContent = 'Signature';
    content.replaceChildren(text);
  }
  place(box);
}

function select(box) {
  selected?.element.classList.remove('is-selected');
  selected = box;
  box?.element.classList.add('is-selected');
}

function remove(box) {
  box.element.remove();
  boxes = boxes.filter((b) => b !== box);
  if (selected === box) selected = null;
  refresh();
}

/** Applies new geometry to a box, keeping the same object so listeners still see it. */
function update(box, changes) {
  Object.assign(box, changes);
  place(box);
}

function addBox(pageIndex, cx, cy) {
  const info = source.viewer.pages[pageIndex];
  const box = settle({ id: nextId++, page: pageIndex, cx, cy, w: 0.28 }, info, aspect());

  const element = document.createElement('div');
  element.className = 'box';
  element.tabIndex = 0;
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', `Signature box on page ${pageIndex + 1}. Arrow keys move, plus and minus resize, Delete removes.`);
  element.innerHTML = `<div class="box__content"></div>
    <button type="button" class="box__btn box__btn--delete" aria-label="Delete signature box">${icons.delete}</button>
    <button type="button" class="box__btn box__btn--size" aria-label="Resize signature box">${icons.size}</button>`;
  element.querySelector('.box__content').style.cssText = 'position:absolute;inset:0';
  box.element = element;

  element.querySelector('.box__btn--delete').addEventListener('click', () => remove(box));
  element.addEventListener('focusin', () => select(box));
  element.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.05 : 0.005;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) update(box, settle({ ...box, cx: box.cx + moves[e.key][0], cy: box.cy + moves[e.key][1] }, info, aspect()));
    else if (e.key === '+' || e.key === '=') update(box, resize(box, info, aspect(), box.w + step * 2));
    else if (e.key === '-') update(box, resize(box, info, aspect(), box.w - step * 2));
    else if (e.key === 'Delete' || e.key === 'Backspace') remove(box);
    else return;
    e.preventDefault();
  });

  element.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.box__btn--delete')) return;
    e.preventDefault();
    element.focus({ preventScroll: true });
    const sizing = Boolean(e.target.closest('.box__btn--size'));
    const bounds = info.element.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, box: { ...box } };
    element.setPointerCapture(e.pointerId);
    const move = (m) => {
      const dx = (m.clientX - start.x) / bounds.width, dy = (m.clientY - start.y) / bounds.height;
      update(box, sizing
        ? resize(start.box, info, aspect(), start.box.w + dx)
        : settle({ ...start.box, cx: start.box.cx + dx, cy: start.box.cy + dy }, info, aspect()));
    };
    const stop = () => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', stop);
      element.removeEventListener('pointercancel', stop);
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', stop);
    element.addEventListener('pointercancel', stop);
  });

  boxes.push(box);
  info.element.append(element);
  fill(box);
  select(box);
  refresh();
  return box;
}

$('pages').addEventListener('click', (e) => {
  const page = e.target.closest('.page');
  if (!page || e.target.closest('.box')) return;
  const r = page.getBoundingClientRect();
  addBox(Number(page.dataset.index), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
});

// The keyboard route: a box in the middle of what is on screen.
$('add-box').addEventListener('click', () => {
  const middle = window.innerHeight / 2;
  const distance = (info) => {
    const r = info.element.getBoundingClientRect();
    return r.top > middle ? r.top - middle : r.bottom < middle ? middle - r.bottom : 0;
  };
  const pages = source.viewer.pages;
  const index = pages.reduce((best, info, i) => (distance(info) < distance(pages[best]) ? i : best), 0);
  const r = pages[index].element.getBoundingClientRect();
  const cy = Math.min(0.95, Math.max(0.05, (middle - r.top) / r.height));
  addBox(index, 0.5, cy).element.focus({ preventScroll: true });
});

// ---------- Signature ----------

async function extract() {
  if (!picture) return;
  const request = ++extractRequest;
  $('sig-error').textContent = '';
  $('sig-hint').textContent = 'Cutting out your signature…';
  await nextFrame();
  if (request !== extractRequest) return;

  const area = crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const x = Math.floor(area.x * picture.width), y = Math.floor(area.y * picture.height);
  const w = Math.max(1, Math.round(area.w * picture.width)), h = Math.max(1, Math.round(area.h * picture.height));
  const pixels = picture.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h);
  const result = extractSignature(pixels, { strength: Number($('strength').value), lines: $('lines').checked });
  const next = result && (await toPng(result));
  if (request !== extractRequest) return;

  if (signature) URL.revokeObjectURL(signature.url);
  signature = next && { ...next, url: URL.createObjectURL(next.blob) };
  if (signature) {
    const img = new Image();
    img.id = 'sig-preview';
    img.alt = 'Your signature, cut out from the picture';
    img.src = signature.url;
    $('swatch').replaceChildren(img);
  } else {
    $('swatch').replaceChildren();
    $('sig-error').textContent = 'No pen strokes found. Raise the strength, or crop closer to the signature.';
  }
  $('sig-hint').textContent = signature ? 'Check the cut-out before downloading.' : '';
  boxes.forEach(fill);
  refresh();
}

async function openSignature(file) {
  if (!file) return;
  $('sig-error').textContent = '';
  $('sig-hint').textContent = 'Reading your picture…';
  $('sig-open').setAttribute('aria-busy', 'true');
  try {
    picture = await readImage(file);
  } catch (problem) {
    console.error(problem);
    $('sig-hint').textContent = '';
    $('sig-error').textContent = 'That picture could not be read. Try a PNG, JPG or HEIC file.';
    return;
  } finally {
    $('sig-open').removeAttribute('aria-busy');
  }
  crop = null;
  $('strength').value = 50;
  $('lines').checked = true;
  $('crop-sel').hidden = true;
  $('crop-reset').hidden = true;
  const view = $('crop-canvas');
  view.width = picture.width;
  view.height = picture.height;
  view.getContext('2d').drawImage(picture, 0, 0);
  $('sig-tools').hidden = false;
  $('sig-open').textContent = 'Change signature';
  await extract();
}

let pending = 0;
$('strength').addEventListener('input', () => { clearTimeout(pending); pending = setTimeout(extract, 150); });
$('lines').addEventListener('change', extract);

$('crop').addEventListener('pointerdown', (e) => {
  const area = $('crop-canvas').getBoundingClientRect();
  const at = (ev) => ({
    x: Math.min(1, Math.max(0, (ev.clientX - area.left) / area.width)),
    y: Math.min(1, Math.max(0, (ev.clientY - area.top) / area.height)),
  });
  const start = at(e);
  let next = null;
  e.preventDefault();
  $('crop').setPointerCapture(e.pointerId);
  const move = (m) => {
    const end = at(m);
    next = { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) };
    Object.assign($('crop-sel').style, { left: `${next.x * 100}%`, top: `${next.y * 100}%`, width: `${next.w * 100}%`, height: `${next.h * 100}%` });
    $('crop-sel').hidden = false;
  };
  const stop = () => {
    $('crop').removeEventListener('pointermove', move);
    $('crop').removeEventListener('pointerup', stop);
    $('crop').removeEventListener('pointercancel', stop);
    if (!next || next.w * area.width < 12 || next.h * area.height < 12) {
      $('crop-sel').hidden = !crop;
      return;
    }
    crop = next;
    $('crop-reset').hidden = false;
    extract();
  };
  $('crop').addEventListener('pointermove', move);
  $('crop').addEventListener('pointerup', stop);
  $('crop').addEventListener('pointercancel', stop);
});
$('crop-reset').addEventListener('click', () => {
  crop = null;
  $('crop-sel').hidden = true;
  $('crop-reset').hidden = true;
  extract();
});

// ---------- Signed PDF ----------

$('download').addEventListener('click', async () => {
  const button = $('download');
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  $('status').textContent = 'Building your signed PDF…';
  try {
    const bytes = await signPdf(PDFLib, source.bytes, signature.bytes, boxes, source.viewer.pages);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${source.name.replace(/\.pdf$/i, '')}-signed.pdf`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    refresh();
    $('status').textContent = `Downloaded ${link.download}.`;
  } catch (problem) {
    console.error(problem);
    refresh();
    $('status').textContent = 'The signed PDF could not be built. Your boxes are still here, so try again.';
  } finally {
    button.removeAttribute('aria-busy');
  }
});

// ---------- Inputs, drag and drop ----------

function choose(input) {
  input.value = ''; // so picking the same file again still counts
  input.click();
}
document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => choose($('pdf-input'))));
$('sig-open').addEventListener('click', () => choose($('sig-input')));
$('pdf-input').addEventListener('change', (e) => openPdf(e.target.files[0]));
$('sig-input').addEventListener('change', (e) => openSignature(e.target.files[0]));

const hasFiles = (e) => [...e.dataTransfer.types].includes('Files');
document.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); $('drop').hidden = false; } });
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').hidden = true; });
document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  $('drop').hidden = true;
  const file = e.dataTransfer.files[0];
  if (!file) return;
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) openPdf(file);
  else if (source) openSignature(file);
  else $('start-error').textContent = 'Open a PDF first, then add your signature.';
});

let resizing = 0;
window.addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => source?.viewer.repaint(), 200); });

startCloud($('cloud'), $('cloud-pause'));

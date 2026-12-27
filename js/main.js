// Wires the screen together. Everything lives in these variables and nowhere
// else: closing the page discards it (docs/adr/0001).
import * as PDFLib from '../vendor/pdf-lib/pdf-lib.esm.min.js';
import { PLACEHOLDER_ASPECT, rect, resize, settle, snap } from './boxes.js';
import { startCloud } from './cloud.js';
import { signPdf } from './export.js';
import { extractSignature } from './extract.js';
import { readImage, toPng } from './signature.js';
import { loadPdf } from './viewer.js';

const $ = (id) => document.getElementById(id);

let source = null; // {bytes, name, viewer}
// One per signer: {id, number, picture, crop, strength, lines, result, request}.
// `picture` holds the Signature Image; `result` the Signature, {bytes, url, width, height}.
let signers = [];
let current = null; // the signer new boxes get, and the one the tools edit
let boxes = [];
let selected = null;
let nextId = 1;
let nextSigner = 1;
let openRequest = 0;

const signerOf = (box) => signers.find((s) => s.id === box.signature);
function aspect(box) {
  const result = signerOf(box)?.result;
  return result ? result.width / result.height : PLACEHOLDER_ASPECT;
}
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
  const empty = boxes.filter((b) => !signerOf(b)?.result).length;
  $('download').disabled = boxes.length === 0 || empty > 0;
  const count = boxes.length === 1 ? '1 signature box' : `${boxes.length} signature boxes`;
  $('status').textContent = boxes.length === 0
    ? 'Click a page where you want to sign.'
    : empty
      ? `${count}, ${empty} still empty. Upload a signature, or select a box and pick one.`
      : `${count}. Drag to move. Use the corner handles to resize or rotate.`;
}

// ---------- Signature Boxes ----------

const icons = {
  delete: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg>',
  size: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 5v6H5"/></svg>',
  swap: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 5h9L8.5 2.5M12 9H3l2.5 2.5"/></svg>',
  turn: '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M11.5 7a4.5 4.5 0 1 1-1.6-3.4M10.5 1v3h-3"/></svg>',
};

function place(box) {
  const r = rect(box, source.viewer.pages[box.page], aspect(box));
  Object.assign(box.element.style, { left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%`, transform: `rotate(${box.angle}deg)` });
}

function fill(box) {
  const content = box.element.querySelector('.box__content');
  const signer = signerOf(box);
  if (signer?.result) {
    const img = new Image();
    img.src = signer.result.url;
    img.alt = '';
    content.replaceChildren(img);
  } else {
    const text = document.createElement('span');
    text.className = 'box__empty';
    text.textContent = signer ? `Signature ${signer.number}` : 'Signature';
    content.replaceChildren(text);
  }
  const who = signer ? `Signature ${signer.number}` : 'Empty signature';
  box.element.classList.toggle('can-swap', signers.length > (signer ? 1 : 0));
  box.element.setAttribute('aria-label', `${who} box on page ${box.page + 1}. Arrow keys move, plus and minus resize, square brackets rotate, Delete removes.`);
  place(box);
}

/** Selecting a box also brings its signature up in the side panel. */
function select(box) {
  selected?.element.classList.remove('is-selected');
  selected = box;
  box?.element.classList.add('is-selected');
  const signer = box && signerOf(box);
  if (signer && signer !== current) show(signer);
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
  const box = { id: nextId++, page: pageIndex, cx, cy, w: 0.28, angle: 0, signature: current?.id ?? null };
  Object.assign(box, settle(box, info, aspect(box)));

  const element = document.createElement('div');
  element.className = 'box';
  element.tabIndex = 0;
  element.setAttribute('role', 'group');
  element.innerHTML = `<div class="box__content"></div>
    <button type="button" class="box__btn box__btn--turn" aria-label="Rotate signature box">${icons.turn}</button>
    <button type="button" class="box__btn box__btn--delete" aria-label="Delete signature box">${icons.delete}</button>
    <button type="button" class="box__btn box__btn--swap" aria-label="Use the next signature in this box">${icons.swap}</button>
    <button type="button" class="box__btn box__btn--size" aria-label="Resize signature box">${icons.size}</button>`;
  box.element = element;

  element.querySelector('.box__btn--delete').addEventListener('click', () => remove(box));
  element.querySelector('.box__btn--swap').addEventListener('click', () => {
    const next = signers[(signers.indexOf(signerOf(box)) + 1) % signers.length];
    box.signature = next.id;
    Object.assign(box, settle(box, info, aspect(box)));
    fill(box);
    show(next);
    refresh();
  });
  element.addEventListener('focusin', () => select(box));
  element.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.05 : 0.005;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const turn = (by) => update(box, settle({ ...box, angle: snap(box.angle + by, 0) }, info, aspect(box)));
    if (moves[e.key]) update(box, settle({ ...box, cx: box.cx + moves[e.key][0], cy: box.cy + moves[e.key][1] }, info, aspect(box)));
    else if (e.key === '+' || e.key === '=') update(box, resize(box, info, aspect(box), box.w + step * 2));
    else if (e.key === '-') update(box, resize(box, info, aspect(box), box.w - step * 2));
    else if (e.key === ']' || e.key === '}') turn(e.shiftKey ? 90 : 5);
    else if (e.key === '[' || e.key === '{') turn(e.shiftKey ? -90 : -5);
    else if (e.key === 'Delete' || e.key === 'Backspace') remove(box);
    else return;
    e.preventDefault();
  });
  // A tap on the rotate handle turns a quarter; dragging it turns freely.
  element.querySelector('.box__btn--turn').addEventListener('click', (e) => {
    if (e.detail === 0) update(box, settle({ ...box, angle: snap(box.angle + 90, 0) }, info, aspect(box)));
  });

  element.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.box__btn--delete, .box__btn--swap')) return;
    e.preventDefault();
    element.focus({ preventScroll: true });
    const sizing = Boolean(e.target.closest('.box__btn--size'));
    const turning = Boolean(e.target.closest('.box__btn--turn'));
    const bounds = info.element.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY, box: { ...box } };
    const centre = { x: bounds.left + box.cx * bounds.width, y: bounds.top + box.cy * bounds.height };
    const bearing = (ev) => (Math.atan2(ev.clientY - centre.y, ev.clientX - centre.x) * 180) / Math.PI;
    const from = bearing(e);
    let dragged = false;
    element.setPointerCapture(e.pointerId);
    const move = (m) => {
      if (Math.hypot(m.clientX - start.x, m.clientY - start.y) > 4) dragged = true;
      const px = m.clientX - start.x, py = m.clientY - start.y;
      const dx = px / bounds.width, dy = py / bounds.height;
      let next;
      if (turning) next = settle({ ...start.box, angle: snap(start.box.angle + bearing(m) - from) }, info, aspect(box));
      else if (sizing) {
        // Drag distance along the box's own width, whichever way it is turned.
        const rad = (start.box.angle * Math.PI) / 180;
        const along = (px * Math.cos(rad) + py * Math.sin(rad)) / bounds.width;
        next = resize(start.box, info, aspect(box), start.box.w + along * (start.box.angle ? 2 : 1));
      } else next = settle({ ...start.box, cx: start.box.cx + dx, cy: start.box.cy + dy }, info, aspect(box));
      update(box, next);
    };
    const stop = (up) => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', stop);
      element.removeEventListener('pointercancel', stop);
      if (turning && !dragged && up.type === 'pointerup') {
        update(box, settle({ ...box, angle: snap(box.angle + 90, 0) }, info, aspect(box)));
      }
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

// A press that began on a box must never add one: turning a box can move it out
// from under the finger before the click arrives.
let pressedOnBox = false;
$('pages').addEventListener('pointerdown', (e) => { pressedOnBox = Boolean(e.target.closest('.box')); });
$('pages').addEventListener('click', (e) => {
  const page = e.target.closest('.page');
  if (!page || pressedOnBox || e.target.closest('.box')) return;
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

// ---------- Signatures ----------

/** The list of signers, the current one marked. */
function listSigners() {
  $('signers').replaceChildren(...signers.map((signer) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'signer';
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', String(signer === current));
    button.dataset.id = signer.id;
    const name = document.createElement('span');
    name.textContent = `Signature ${signer.number}`;
    button.append(name);
    if (signer.result) {
      const img = new Image();
      img.src = signer.result.url;
      img.alt = '';
      button.append(img);
    }
    return button;
  }));
  $('sig-add').textContent = signers.length ? 'Add another signature' : 'Upload signature';
}

/** Points the tools at one signer. */
function show(signer) {
  current = signer;
  listSigners();
  $('sig-tools').hidden = !signer;
  $('sig-error').textContent = signer && !signer.result ? 'No pen strokes found. Raise the strength, or crop closer to the signature.' : '';
  $('sig-hint').textContent = signer ? (signer.result ? 'Check the cut-out before downloading.' : '') : 'A photo of your signature on plain paper works best.';
  if (!signer) return;
  if (signer.result) {
    const img = new Image();
    img.id = 'sig-preview';
    img.alt = `Signature ${signer.number}, cut out from the picture`;
    img.src = signer.result.url;
    $('swatch').replaceChildren(img);
  } else $('swatch').replaceChildren();
  $('strength').value = signer.strength;
  $('lines').checked = signer.lines;
  const view = $('crop-canvas');
  view.width = signer.picture.width;
  view.height = signer.picture.height;
  view.getContext('2d').drawImage(signer.picture, 0, 0);
  drawCrop(signer.crop);
  $('crop-reset').hidden = !signer.crop;
}

function drawCrop(area) {
  $('crop-sel').hidden = !area;
  if (area) Object.assign($('crop-sel').style, { left: `${area.x * 100}%`, top: `${area.y * 100}%`, width: `${area.w * 100}%`, height: `${area.h * 100}%` });
}

async function extract(signer) {
  if (!signer) return;
  const request = (signer.request = (signer.request ?? 0) + 1);
  $('sig-error').textContent = '';
  $('sig-hint').textContent = 'Cutting out the signature…';
  await nextFrame();
  if (request !== signer.request) return;

  const { picture } = signer;
  const area = signer.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const x = Math.floor(area.x * picture.width), y = Math.floor(area.y * picture.height);
  const w = Math.max(1, Math.round(area.w * picture.width)), h = Math.max(1, Math.round(area.h * picture.height));
  const pixels = picture.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h);
  const result = extractSignature(pixels, { strength: signer.strength, lines: signer.lines });
  const next = result && (await toPng(result));
  if (request !== signer.request || !signers.includes(signer)) return;

  if (signer.result) URL.revokeObjectURL(signer.result.url);
  signer.result = next && { ...next, url: URL.createObjectURL(next.blob) };
  if (signer === current) show(signer);
  else listSigners();
  boxes.filter((box) => box.signature === signer.id).forEach(fill);
  refresh();
}

let replacing = null; // the signer whose picture the next file replaces

async function openSignature(file) {
  if (!file) return;
  const target = replacing;
  replacing = null;
  $('sig-error').textContent = '';
  $('sig-hint').textContent = 'Reading your picture…';
  $('sig-add').setAttribute('aria-busy', 'true');
  let picture;
  try {
    picture = await readImage(file);
  } catch (problem) {
    console.error(problem);
    $('sig-hint').textContent = '';
    $('sig-error').textContent = 'That picture could not be read. Try a PNG, JPG or HEIC file.';
    return;
  } finally {
    $('sig-add').removeAttribute('aria-busy');
  }
  const signer = target ?? { id: nextSigner, number: nextSigner++, result: null };
  Object.assign(signer, { picture, crop: null, strength: 50, lines: true });
  if (!target) signers.push(signer);
  // Boxes placed before any upload wait for the first signature.
  boxes.filter((box) => box.signature === null).forEach((box) => { box.signature = signer.id; });
  current = signer;
  show(signer);
  boxes.forEach(fill);
  await extract(signer);
}

// Choosing here sets the signature for new boxes; a box keeps its own.
$('signers').addEventListener('click', (e) => {
  const button = e.target.closest('.signer');
  if (!button) return;
  select(null);
  show(signers.find((s) => s.id === Number(button.dataset.id)));
});
// Pressing anywhere in the document outside a box lets go of the selected one.
$('pages').addEventListener('pointerdown', (e) => { if (!e.target.closest('.box')) select(null); });

$('sig-remove').addEventListener('click', () => {
  const gone = current;
  if (!gone) return;
  if (gone.result) URL.revokeObjectURL(gone.result.url);
  signers = signers.filter((s) => s !== gone);
  boxes.filter((box) => box.signature === gone.id).forEach((box) => { box.signature = null; });
  show(signers[0] ?? null);
  boxes.forEach(fill);
  refresh();
});

let pending = 0;
$('strength').addEventListener('input', () => {
  const signer = current;
  signer.strength = Number($('strength').value);
  clearTimeout(pending);
  pending = setTimeout(() => extract(signer), 150);
});
$('lines').addEventListener('change', () => { current.lines = $('lines').checked; extract(current); });

$('crop').addEventListener('pointerdown', (e) => {
  const area = $('crop-canvas').getBoundingClientRect();
  const at = (ev) => ({
    x: Math.min(1, Math.max(0, (ev.clientX - area.left) / area.width)),
    y: Math.min(1, Math.max(0, (ev.clientY - area.top) / area.height)),
  });
  const start = at(e);
  const signer = current;
  let next = null;
  e.preventDefault();
  $('crop').setPointerCapture(e.pointerId);
  const move = (m) => {
    const end = at(m);
    next = { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) };
    drawCrop(next);
  };
  const stop = () => {
    $('crop').removeEventListener('pointermove', move);
    $('crop').removeEventListener('pointerup', stop);
    $('crop').removeEventListener('pointercancel', stop);
    if (!next || next.w * area.width < 12 || next.h * area.height < 12) {
      drawCrop(signer.crop);
      return;
    }
    signer.crop = next;
    $('crop-reset').hidden = false;
    extract(signer);
  };
  $('crop').addEventListener('pointermove', move);
  $('crop').addEventListener('pointerup', stop);
  $('crop').addEventListener('pointercancel', stop);
});
$('crop-reset').addEventListener('click', () => {
  current.crop = null;
  drawCrop(null);
  $('crop-reset').hidden = true;
  extract(current);
});

// ---------- Signed PDF ----------

$('download').addEventListener('click', async () => {
  const button = $('download');
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  $('status').textContent = 'Building your signed PDF…';
  try {
    const bytes = await signPdf(PDFLib, source.bytes, new Map(signers.filter((s) => s.result).map((s) => [s.id, s.result.bytes])), boxes, source.viewer.pages);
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
$('sig-add').addEventListener('click', () => { replacing = null; choose($('sig-input')); });
$('sig-replace').addEventListener('click', () => { replacing = current; choose($('sig-input')); });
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

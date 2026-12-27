// Shows the Source PDF, rendering each page only while it is near the screen.
import * as pdfjs from '../vendor/pdfjs/pdf.min.mjs';

const at = (path) => new URL(`../vendor/pdfjs/${path}`, import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = at('pdf.worker.min.mjs');

let current = null;

/**
 * @returns {pages: [{width, height, toPdf, element}], show(container), close()}
 */
export async function loadPdf(bytes) {
  const task = pdfjs.getDocument({
    data: bytes.slice(), // pdf.js takes ownership of the buffer it is given
    cMapUrl: at('cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: at('standard_fonts/'),
    wasmUrl: at('wasm/'),
    isEvalSupported: false,
  });
  const doc = await task.promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const view = page.getViewport({ scale: 1 });
    pages.push({ page, width: view.width, height: view.height, toPdf: (x, y) => view.convertToPdfPoint(x, y) });
  }

  let observer = null;
  async function paint(info) {
    const { element, page } = info;
    const cssWidth = element.clientWidth;
    if (!cssWidth || info.painted === cssWidth) return;
    info.painted = cssWidth;
    info.render?.cancel();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const viewport = page.getViewport({ scale: (cssWidth * ratio) / info.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    info.render = page.render({ canvas, viewport });
    try {
      await info.render.promise;
    } catch (error) {
      if (error?.name !== 'RenderingCancelledException') { info.painted = 0; console.error(error); }
      return;
    }
    element.querySelector('canvas')?.remove();
    element.prepend(canvas);
  }

  const api = {
    pages,
    show(container) {
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const info = pages[entry.target.dataset.index];
          info.near = entry.isIntersecting;
          if (info.near) paint(info);
          else { info.render?.cancel(); info.painted = 0; entry.target.querySelector('canvas')?.remove(); }
        }
      }, { rootMargin: '100% 0px' });
      pages.forEach((info, i) => {
        const element = document.createElement('div');
        element.className = 'page';
        element.dataset.index = i;
        element.style.aspectRatio = `${info.width} / ${info.height}`;
        info.element = element;
        const label = document.createElement('p');
        label.className = 'page__number';
        label.textContent = `Page ${i + 1} of ${pages.length}`;
        container.append(element, label);
        observer.observe(element);
      });
    },
    repaint() { pages.forEach((info) => info.near && paint(info)); },
    close() { observer?.disconnect(); task.destroy(); },
  };
  current?.close();
  current = api;
  return api;
}

// Builds the Signed PDF. `lib` is pdf-lib, passed in so tests can use the same code.
import { rect } from './boxes.js';

/**
 * @param pages per page: {width, height, toPdf(x, y)} for the page as displayed
 */
export async function signPdf(lib, source, png, boxes, pages) {
  const doc = await lib.PDFDocument.load(source);
  const image = await doc.embedPng(png);
  const aspect = image.width / image.height;
  for (const box of boxes) {
    const view = pages[box.page];
    const r = rect(box, view, aspect);
    const left = r.x * view.width, right = (r.x + r.w) * view.width;
    const top = r.y * view.height, bottom = (r.y + r.h) * view.height;
    // Mapping three corners covers page rotation, crop offsets and user units.
    const bl = view.toPdf(left, bottom), br = view.toPdf(right, bottom), tl = view.toPdf(left, top);
    doc.getPage(box.page).drawImage(image, {
      x: bl[0],
      y: bl[1],
      width: Math.hypot(br[0] - bl[0], br[1] - bl[1]),
      height: Math.hypot(tl[0] - bl[0], tl[1] - bl[1]),
      rotate: lib.degrees((Math.atan2(br[1] - bl[1], br[0] - bl[0]) * 180) / Math.PI),
    });
  }
  return doc.save();
}

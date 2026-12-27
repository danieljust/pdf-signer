// Builds the Signed PDF. `lib` is pdf-lib, passed in so tests can use the same code.
import { corners } from './boxes.js';

/**
 * @param signatures Map of id to PNG bytes
 * @param boxes each with the `signature` id it shows
 * @param pages per page: {width, height, toPdf(x, y)} for the page as displayed
 */
export async function signPdf(lib, source, signatures, boxes, pages) {
  const doc = await lib.PDFDocument.load(source);
  const images = new Map();
  for (const box of boxes) {
    if (!images.has(box.signature)) images.set(box.signature, await doc.embedPng(signatures.get(box.signature)));
    const image = images.get(box.signature);
    const view = pages[box.page];
    const c = corners(box, view, image.width / image.height);
    // Mapping three corners covers turned boxes, page rotation, crop offsets and user units.
    const bl = view.toPdf(...c.bottomLeft), br = view.toPdf(...c.bottomRight), tl = view.toPdf(...c.topLeft);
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

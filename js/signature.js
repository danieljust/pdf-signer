// Reads any picture into a canvas, and turns Signature pixels back into a PNG.

const LIMIT = 1800;

function toCanvas(source, width, height) {
  const scale = Math.min(1, LIMIT / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function viaElement(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // An SVG without its own size reports zero.
    return toCanvas(img, img.naturalWidth || 1200, img.naturalHeight || 600);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readImage(file) {
  try {
    const bitmap = await createImageBitmap(file); // honours the photo's rotation tag
    const canvas = toCanvas(bitmap, bitmap.width, bitmap.height);
    bitmap.close();
    return canvas;
  } catch { /* not a format createImageBitmap reads */ }
  try {
    return await viaElement(file);
  } catch { /* perhaps HEIC, which only Safari reads itself */ }
  const { heicTo, isHeic } = await import('../vendor/heic-to/heic-to.js');
  if (!(await isHeic(file))) throw new Error('unreadable');
  const bitmap = await heicTo({ blob: file, type: 'bitmap' });
  return toCanvas(bitmap, bitmap.width, bitmap.height);
}

export async function toPng({ data, width, height }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
  return { blob, bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
}

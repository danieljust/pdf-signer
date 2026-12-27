# pdf-signer

Put a picture of your handwritten signature on a PDF, in the browser. Nothing is uploaded and nothing is stored.

1. Open a PDF.
2. Click where you want to sign. Drag, resize, rotate or delete the boxes.
3. Upload a photo of a signature (PNG, JPG, HEIC and more). Only the pen strokes are kept. Add one for each person signing; select a box, then pick whose signature it shows.
4. Download the signed PDF.

This places a visual signature. It is not a certificate-based digital signature.

## Run it

```bash
npm start   # or: python3 -m http.server 8000
```

Then open http://localhost:8000. Opening `index.html` by double-clicking does not work. There is no build step and nothing to install; `npm test` needs Node 20 or later.

## Publish on GitHub Pages

Merge into the default branch, then in **Settings → Pages** choose **Deploy from a branch**, that branch, folder `/ (root)`. Pages on a private repository needs a paid GitHub plan.

## Third-party code

Copied into the repository, each with its licence beside it: [pdf.js](https://github.com/mozilla/pdf.js) 6.5.438 (Apache-2.0), [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 (MIT), [heic-to](https://github.com/hoppergee/heic-to) 1.6.7 (LGPL-3.0) and the Geologica font (OFL-1.1).

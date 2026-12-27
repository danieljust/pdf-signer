# Everything stays in the browser and nothing is stored

PDFs and signatures are sensitive, so the app has no backend, keeps no cookies, local storage or database, and loads no third-party resources: libraries and the font are copied into the repo, and a Content Security Policy limits the page to its own origin. Closing the page discards everything. The cost is that large files are limited by the device, and library updates are manual.

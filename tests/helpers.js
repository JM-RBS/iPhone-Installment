// Loads index.html in headless Chromium with all network blocked.
// SweetAlert2 is injected from node_modules (set NODE_PATH or SWAL_JS) because the CDN is blocked.
const path = require('path');
const { chromium } = require('playwright');

function swalPath() {
  if (process.env.SWAL_JS) return process.env.SWAL_JS;
  return require.resolve('sweetalert2/dist/sweetalert2.all.min.js');
}

async function openApp(query = '', preload) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.route(/^(?!file:)/, r => r.abort());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (preload) await page.addInitScript(preload);
  await page.goto('file://' + path.resolve(__dirname, '..', 'index.html') + query, { waitUntil: 'domcontentloaded' });
  await page.addScriptTag({ path: swalPath() });
  await page.waitForTimeout(300);
  // Swal.fire returns a promise that only settles on close; keep page.evaluate from awaiting it.
  await page.evaluate(() => { const f = Swal.fire.bind(Swal); Swal.fire = (...a) => { f(...a); return 0; }; });
  return { page, errors, close: () => browser.close() };
}

module.exports = { openApp };

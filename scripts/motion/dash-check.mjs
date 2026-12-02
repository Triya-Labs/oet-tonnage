// Cross-browser check of the sketch draw-in (ADR-0103): a `non-scaling-stroke` line in a scaled viewBox is drawn by a
// dash of its screen length. Freezes the animation at 25 / 50 / 75 % and counts the ink on the line in Chromium,
// Firefox and WebKit. Findings: without `pathLength` all three agree (this script asserts it); with
// `pathLength="1"` the dash is measured in screen px but scaled by the path-length ratio, so the dash that draws
// the line differs by engine (printed for information, not asserted).
//
//   pnpm exec playwright install firefox webkit      # once, plus `playwright install-deps` on a bare machine
//   node scripts/motion/dash-check.mjs               # PLAYWRIGHT_CHROMIUM_EXECUTABLE=<path> for a preinstalled Chromium
/* global Image, document -- used inside page.evaluate, which runs in the browser */
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(fileURLToPath(new URL('../../apps/web/package.json', import.meta.url)));
const { chromium, firefox, webkit } = require('@playwright/test');
const fixture = pathToFileURL(fileURLToPath(new URL('./dash.html', import.meta.url))).href;
const LINE_PX = 540; // 90 user units × 6
const STEPS = [0.25, 0.5, 0.75];

async function ink(page) {
  const buf = await page.screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const row = ctx.getImageData(0, 150, img.width, 1).data;
    let n = 0;
    for (let i = 0; i < img.width; i++) if (row[i * 4] < 128) n++;
    return n;
  }, buf.toString('base64'));
}

let failed = false;
for (const [name, type] of Object.entries({ chromium, firefox, webkit })) {
  const exe = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  let browser;
  try {
    browser = await type.launch(name === 'chromium' && exe ? { executablePath: exe } : {});
  } catch (e) {
    console.log(`${name}: not installed, skipped (${String(e.message).split('\n')[0]})`);
    continue;
  }
  for (const variant of ['', '?pathLength']) {
    const page = await browser.newPage({ viewport: { width: 600, height: 300 }, deviceScaleFactor: 1 });
    await page.goto(fixture + variant);
    const counts = [];
    for (const p of STEPS) {
      await page.evaluate((p) => {
        const a = document.getAnimations()[0];
        a.pause();
        a.currentTime = p * 1000 * 1000;
      }, p);
      await page.waitForTimeout(50);
      counts.push(await ink(page));
    }
    const ok = counts.every((n, i) => Math.abs(n - STEPS[i] * LINE_PX) <= 4);
    console.log(
      `${name}${variant}: ink px at 25/50/75 % = ${counts.join(' / ')} (expect ≈ 135 / 270 / 405) ${ok ? 'ok' : 'differs'}`,
    );
    if (!variant && !ok) failed = true;
    await page.close();
  }
  await browser.close();
}
process.exit(failed ? 1 : 0);

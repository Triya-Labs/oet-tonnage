// Builds are served by `vite preview`; each variant runs in a fresh page, 5 page loads × (1 mount, 30 edits, 10 pastes).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { spawn } from 'node:child_process';
const server = spawn('npx', ['vite', 'preview', '--port', '4300', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch();
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const p95 = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length * 0.95)]; };
const out = {};
for (const v of ['react-plain', 'react-tanstack', 'svelte']) {
  const r = { mount: [], edit: [], paste: [] };
  for (let run = 0; run < 5; run++) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(`http://localhost:4300/${v}.html`);
    await page.waitForFunction(() => window.bench);
    const res = await page.evaluate(() => {
      const o = { mount: [window.bench.mount()], edit: [], paste: [] };
      for (let i = 0; i < 30; i++) o.edit.push(window.bench.edit(i));
      for (let i = 0; i < 10; i++) o.paste.push(window.bench.paste(i));
      return o;
    });
    for (const k of Object.keys(r)) r[k].push(...res[k]);
    await page.close();
  }
  out[v] = Object.fromEntries(Object.entries(r).map(([k, a]) => [k, { median: +med(a).toFixed(1), p95: +p95(a).toFixed(1) }]));
}
console.log(JSON.stringify(out, null, 2));
await browser.close();
server.kill();

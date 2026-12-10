// Smoke test for the Windows app: launch the packaged exe with a CAD file and check it opens.
// usage: node windows.mjs <path-to-exe> <model-file> <out-dir> <label>
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';

const [exe, model, out, label] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const report = [];
const log = (s) => { console.log(s); report.push(s); };
const errors = [];
let ok = false;
try {
  const t0 = Date.now();
  const app = await electron.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', model], timeout: 60000 });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(String(e)));
  win.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await win.locator('body.has-model').waitFor({ state: 'attached', timeout: 120000 });
  await win.locator('#loading').waitFor({ state: 'hidden', timeout: 120000 });
  await win.waitForTimeout(800);
  log(`${label}: opened in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  log(`${label}: status = ${await win.locator('#status-msg').innerText()}`);
  log(`${label}: edition = ${await win.locator('#edition').innerText()}`);
  await win.screenshot({ path: `${out}/${label}.png` });
  ok = true;
  await app.close();
} catch (e) {
  log(`${label}: FAILED ${e.message}`);
}
log(`${label}: page errors = ${JSON.stringify(errors)}`);
fs.appendFileSync(`${out}/report.md`, report.map((l) => `- ${l}`).join('\n') + '\n');
process.exit(ok ? 0 : 1);

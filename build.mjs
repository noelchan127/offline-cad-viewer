import { build } from 'esbuild';
import fs from 'node:fs';
import zlib from 'node:zlib';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const VERSION = pkg.version;
const nm = (p) => fs.readFileSync('node_modules/' + p, 'utf8');
const html = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const safeScript = (s) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

const app = await build({
  entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false,
  target: ['chrome100', 'firefox110', 'safari16'], define: { __APP_VERSION__: JSON.stringify(VERSION) }, legalComments: 'none',
});
const edges = fs.readFileSync('src/edges.js', 'utf8');
const min = async (code) => (await import('esbuild')).transform(code, { minify: true, target: 'es2020' }).then((r) => r.code);
const wOcct = await min(nm('occt-import-js/dist/occt-import-js.js') + '\n' + edges + '\n' + fs.readFileSync('src/occt-worker.js', 'utf8'));
const wGeo = await min(edges + '\n' + fs.readFileSync('src/geo-worker.js', 'utf8'));
const wasmGz = zlib.gzipSync(fs.readFileSync('node_modules/occt-import-js/dist/occt-import-js.wasm'), { level: 9 });
const ver = (p) => JSON.parse(nm(p + '/package.json')).version;

const subs = {
  __VERSION__: VERSION,
  __GPL3__: html(fs.readFileSync('LICENSE', 'utf8')),
  __THREE_VER__: ver('three'), __THREE_LIC__: html(nm('three/LICENSE')),
  __BVH_VER__: ver('three-mesh-bvh'), __BVH_LIC__: html(nm('three-mesh-bvh/LICENSE')),
  __OCCTJS_VER__: ver('occt-import-js'), __OCCTJS_LIC__: html(nm('occt-import-js/dist/license.occt-import-js.txt')),
  __OCCT_LIC__: html(nm('occt-import-js/dist/license.occt.txt')),
  __W_OCCT__: safeScript(wOcct), __W_GEO__: safeScript(wGeo),
  __WASM__: wasmGz.toString('base64'),
  __APP__: safeScript(app.outputFiles[0].text),
};
let out = fs.readFileSync('src/index.html', 'utf8');
// Order matters: the large payloads go in last so placeholders inside them are never touched.
for (const [k, v] of Object.entries(subs)) out = out.split(k).join(v);
fs.mkdirSync('dist', { recursive: true });
const file = `dist/offline-cad-viewer-v${VERSION}.html`;
fs.writeFileSync(file, out);
console.log(file, (out.length / 1048576).toFixed(2) + ' MB', '| app', (app.outputFiles[0].text.length / 1024).toFixed(0) + ' KB', '| wasm.gz', (wasmGz.length / 1048576).toFixed(2) + ' MB');

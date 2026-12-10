// Mesh worker: STL parsing and feature-edge extraction. Appended after edges.js at build time.
const COS30 = Math.cos(30 * Math.PI / 180);

function parseSTL(buf) {
  const dv = new DataView(buf);
  let binary = false;
  if (buf.byteLength >= 84) {
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === buf.byteLength) binary = true;
  }
  if (!binary) {
    const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(512, buf.byteLength))).trimStart().toLowerCase();
    if (!(head.startsWith('solid') && /facet|endsolid/.test(new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(4096, buf.byteLength))).toLowerCase()))) binary = buf.byteLength >= 84;
  }
  let pos;
  if (binary) {
    const n = dv.getUint32(80, true);
    const count = Math.min(n, Math.floor((buf.byteLength - 84) / 50));
    pos = new Float32Array(count * 9);
    let o = 84, p = 0;
    for (let i = 0; i < count; i++) {
      o += 12; // skip stored normal (often wrong) - recomputed below
      for (let k = 0; k < 9; k++) { pos[p++] = dv.getFloat32(o, true); o += 4; }
      o += 2;
    }
  } else {
    const text = new TextDecoder().decode(new Uint8Array(buf));
    const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/gi;
    let out = new Float32Array(Math.max(9, Math.floor(text.length / 25))); // grows if needed
    let n = 0, m;
    while ((m = re.exec(text))) {
      if (n + 3 > out.length) { const bigger = new Float32Array(out.length * 2); bigger.set(out); out = bigger; }
      out[n++] = +m[1]; out[n++] = +m[2]; out[n++] = +m[3];
    }
    pos = out.slice(0, n - (n % 9));
  }
  // Flat (facet) normals, as an STL is a faceted surface.
  const nrm = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 9) {
    const ux = pos[i + 3] - pos[i], uy = pos[i + 4] - pos[i + 1], uz = pos[i + 5] - pos[i + 2];
    const vx = pos[i + 6] - pos[i], vy = pos[i + 7] - pos[i + 1], vz = pos[i + 8] - pos[i + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (let k = 0; k < 9; k += 3) { nrm[i + k] = nx; nrm[i + k + 1] = ny; nrm[i + k + 2] = nz; }
  }
  return { pos, nrm };
}

self.onmessage = (ev) => {
  const msg = ev.data;
  try {
    if (msg.type === 'stl') {
      const { pos, nrm } = parseSTL(msg.buffer);
      if (!pos.length) { self.postMessage({ type: 'error', id: msg.id, error: 'No triangles were found in this STL file.' }); return; }
      const copy = new Float32Array(pos); // keep a copy for edge extraction
      self.postMessage({ type: 'mesh', id: msg.id, pos, nrm }, [pos.buffer, nrm.buffer]);
      const edges = computeEdges(copy, null, null, COS30);
      self.postMessage({ type: 'edges', id: msg.id, part: 0, edges }, [edges.buffer]);
    } else if (msg.type === 'edges') {
      const edges = computeEdges(msg.pos, msg.idx || null, null, COS30);
      self.postMessage({ type: 'edges', id: msg.id, part: msg.part, edges }, [edges.buffer]);
    }
  } catch (e) {
    self.postMessage({ type: 'error', id: msg.id, error: String(e && e.message ? e.message : e) });
  }
};

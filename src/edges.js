// Fast edge extraction on typed arrays (runs inside Web Workers).
// pos: Float32Array (xyz), idx: Uint32Array|null (null = triangle soup),
// triFace: Int32Array|null (B-rep face id per triangle -> exact CAD edges),
// cosThresh: feature-edge threshold used when triFace is null.
function computeEdges(pos, idx, triFace, cosThresh) {
  const nv = pos.length / 3;
  const ntri = idx ? idx.length / 3 : nv / 3;
  if (!ntri) return new Float32Array(0);
  let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (x < mnx) mnx = x; if (x > mxx) mxx = x;
    if (y < mny) mny = y; if (y > mxy) mxy = y;
    if (z < mnz) mnz = z; if (z > mxz) mxz = z;
  }
  const diag = Math.hypot(mxx - mnx, mxy - mny, mxz - mnz) || 1;
  const inv = 1 / (diag * 1e-6);

  // 1. Weld coincident vertices (open-addressing hash on quantised coords).
  let cap = 1; while (cap < nv * 1.25) cap <<= 1; // > vertex count, so probing always ends
  let mask = cap - 1;
  const table = new Int32Array(cap).fill(-1);
  const q = new Int32Array(nv * 3);
  const rep = new Int32Array(nv);
  const remap = new Int32Array(nv);
  let nu = 0;
  for (let i = 0; i < nv; i++) {
    const qx = Math.round((pos[3 * i] - mnx) * inv) | 0;
    const qy = Math.round((pos[3 * i + 1] - mny) * inv) | 0;
    const qz = Math.round((pos[3 * i + 2] - mnz) * inv) | 0;
    let h = (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791)) & mask;
    for (;;) {
      const u = table[h];
      if (u === -1) {
        table[h] = nu; q[3 * nu] = qx; q[3 * nu + 1] = qy; q[3 * nu + 2] = qz; rep[nu] = i; remap[i] = nu++; break;
      }
      if (q[3 * u] === qx && q[3 * u + 1] === qy && q[3 * u + 2] === qz) { remap[i] = u; break; }
      h = (h + 1) & mask;
    }
  }

  // 2. Face normals (only needed for angle-based feature edges).
  let fn = null;
  if (!triFace) {
    fn = new Float32Array(ntri * 3);
    for (let t = 0; t < ntri; t++) {
      const a = idx ? idx[3 * t] : 3 * t, b = idx ? idx[3 * t + 1] : 3 * t + 1, c = idx ? idx[3 * t + 2] : 3 * t + 2;
      const ax = pos[3 * a], ay = pos[3 * a + 1], az = pos[3 * a + 2];
      const ux = pos[3 * b] - ax, uy = pos[3 * b + 1] - ay, uz = pos[3 * b + 2] - az;
      const vx = pos[3 * c] - ax, vy = pos[3 * c + 1] - ay, vz = pos[3 * c + 2] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz);
      const il = l > 0 ? 1 / l : NaN; // degenerate -> NaN -> never emits
      fn[3 * t] = nx * il; fn[3 * t + 1] = ny * il; fn[3 * t + 2] = nz * il;
    }
  }

  // 3. Edge table.
  const ne = ntri * 3;
  let cap2 = 1; while (cap2 < ne * 1.25) cap2 <<= 1; // > edge count, so probing always ends
  const mask2 = cap2 - 1;
  const ea = new Int32Array(cap2).fill(-1);
  const eb = new Int32Array(cap2);
  const ef = new Int32Array(cap2);
  const ec = new Uint8Array(cap2);
  const emit = new Uint8Array(cap2);
  for (let t = 0; t < ntri; t++) {
    for (let j = 0; j < 3; j++) {
      const i0 = idx ? idx[3 * t + j] : 3 * t + j;
      const i1 = idx ? idx[3 * t + (j + 1) % 3] : 3 * t + (j + 1) % 3;
      let a = remap[i0], b = remap[i1];
      if (a === b) continue;
      if (a > b) { const s = a; a = b; b = s; }
      let h = (Math.imul(a, 0x9E3779B1) ^ Math.imul(b, 0x85EBCA77)) & mask2;
      for (;;) {
        const s = ea[h];
        if (s === -1) { ea[h] = a; eb[h] = b; ef[h] = t; ec[h] = 1; break; }
        if (s === a && eb[h] === b) {
          if (ec[h] === 1) {
            ec[h] = 2;
            const f = ef[h];
            if (triFace) { if (triFace[f] !== triFace[t]) emit[h] = 1; }
            else if (fn[3 * f] * fn[3 * t] + fn[3 * f + 1] * fn[3 * t + 1] + fn[3 * f + 2] * fn[3 * t + 2] < cosThresh) emit[h] = 1;
          } else { if (ec[h] < 255) ec[h]++; emit[h] = 1; } // 3+ triangles on one edge (non-manifold): always an edge
          break;
        }
        h = (h + 1) & mask2;
      }
    }
  }
  let n = 0;
  for (let h = 0; h < cap2; h++) if (ea[h] !== -1 && (emit[h] || ec[h] === 1)) n++;
  const out = new Float32Array(n * 6);
  let o = 0;
  for (let h = 0; h < cap2; h++) {
    if (ea[h] === -1 || !(emit[h] || ec[h] === 1)) continue;
    const pa = rep[ea[h]] * 3, pb = rep[eb[h]] * 3;
    out[o++] = pos[pa]; out[o++] = pos[pa + 1]; out[o++] = pos[pa + 2];
    out[o++] = pos[pb]; out[o++] = pos[pb + 1]; out[o++] = pos[pb + 2];
  }
  return out;
}

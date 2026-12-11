/*
 * Offline CAD Viewer: volume, area, centre of mass and enclosed-air volume from triangle meshes.
 * Copyright (C) 2026 Noel Chan. GPL-3.0-or-later (see LICENSE).
 *
 * Everything here works on the displayed (tessellated) mesh, so curved surfaces read very slightly low
 * (chords cut inside arcs). Parts are expected to be closed solids; partProps() reports open edges so the
 * interface can warn when that is not the case.
 */

// Triangle accessor: calls fn(ax, ay, az, bx, by, bz, cx, cy, cz) for every triangle of a part.
function eachTri(p, fn) {
  const P = p.pos, I = p.idx;
  if (I) {
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
      fn(P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2]);
    }
  } else {
    for (let a = 0; a + 8 < P.length; a += 9) fn(P[a], P[a + 1], P[a + 2], P[a + 3], P[a + 4], P[a + 5], P[a + 6], P[a + 7], P[a + 8]);
  }
}

// Open-addressing hash table with integer-triple / integer-pair keys (no string keys: fast on big meshes).
class TripleIndex {
  constructor(n) {
    let cap = 16; while (cap < n * 2) cap <<= 1;
    this.mask = cap - 1; this.k = new Int32Array(cap * 3); this.v = new Int32Array(cap).fill(-1); this.n = 0;
  }
  id(x, y, z) {
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & this.mask;
    for (;;) {
      const v = this.v[h];
      if (v < 0) { this.v[h] = this.n; this.k[h * 3] = x; this.k[h * 3 + 1] = y; this.k[h * 3 + 2] = z; return this.n++; }
      if (this.k[h * 3] === x && this.k[h * 3 + 1] === y && this.k[h * 3 + 2] === z) return v;
      h = (h + 1) & this.mask;
    }
  }
}
class EdgeCount {
  constructor(n) {
    let cap = 16; while (cap < n * 2) cap <<= 1;
    this.mask = cap - 1; this.a = new Int32Array(cap).fill(-1); this.b = new Int32Array(cap); this.c = new Int32Array(cap);
  }
  // Directed edge a->b adds +1 to the undirected edge {min,max} when a<b, else -1.
  add(a, b) {
    const lo = a < b ? a : b, hi = a < b ? b : a, s = a < b ? 1 : -1;
    let h = (Math.imul(lo, 0x9e3779b1) ^ Math.imul(hi, 0x85ebca6b)) & this.mask;
    for (;;) {
      if (this.a[h] < 0) { this.a[h] = lo; this.b[h] = hi; this.c[h] = s; return; }
      if (this.a[h] === lo && this.b[h] === hi) { this.c[h] += s; return; }
      h = (h + 1) & this.mask;
    }
  }
  // Edges whose uses do not cancel: boundary (open) edges, or faces with flipped orientation.
  unmatched() { let n = 0; for (let i = 0; i < this.a.length; i++) if (this.a[i] >= 0 && this.c[i] !== 0) n++; return n; }
}

// Signed volume, area, first moments and open-edge count for one part. Cached on the part.
export function partProps(p) {
  if (p.mp) return p.mp;
  let v6 = 0, area = 0, mx = 0, my = 0, mz = 0;
  eachTri(p, (ax, ay, az, bx, by, bz, cx, cy, cz) => {
    const d = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    v6 += d; mx += d * (ax + bx + cx); my += d * (ay + by + cy); mz += d * (az + bz + cz);
    const ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
    area += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx);
  });
  // Closedness: weld coincident vertices (faces of a STEP solid are meshed separately), then every edge
  // must be used once in each direction.
  const b = p.bbox, diag = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z, 1e-9);
  const q = diag * 2e-6;
  const ntri = p.idx ? p.idx.length / 3 : p.pos.length / 9;
  const verts = new TripleIndex(Math.min(ntri * 3, p.pos.length / 3 + 16));
  const P = p.pos, I = p.idx, ox = b.min.x, oy = b.min.y, oz = b.min.z;
  const vid = (k) => verts.id(Math.round((P[k] - ox) / q), Math.round((P[k + 1] - oy) / q), Math.round((P[k + 2] - oz) / q));
  let map = null;
  if (I) { map = new Int32Array(P.length / 3); for (let i = 0; i < map.length; i++) map[i] = vid(i * 3); }
  const edges = new EdgeCount(ntri * 2);
  for (let t = 0; t < ntri; t++) {
    let a, bb, c;
    if (I) { a = map[I[t * 3]]; bb = map[I[t * 3 + 1]]; c = map[I[t * 3 + 2]]; } else { a = vid(t * 9); bb = vid(t * 9 + 3); c = vid(t * 9 + 6); }
    if (a === bb || bb === c || a === c) continue;
    edges.add(a, bb); edges.add(bb, c); edges.add(c, a);
  }
  const vol = v6 / 6;
  p.mp = { vol, area: area / 2, m: [mx / 24, my / 24, mz / 24], openEdges: edges.unmatched() };
  return p.mp;
}

// Combined properties of several parts. Inside-out parts (mirrored instances) are counted positive.
export function combinedProps(list) {
  let vol = 0, area = 0, mx = 0, my = 0, mz = 0, open = 0, openParts = 0;
  for (const p of list) {
    const r = partProps(p), s = r.vol < 0 ? -1 : 1;
    vol += s * r.vol; area += r.area; mx += s * r.m[0]; my += s * r.m[1]; mz += s * r.m[2];
    if (r.openEdges) { open += r.openEdges; openParts++; }
  }
  return { vol, area, com: vol > 0 ? [mx / vol, my / vol, mz / vol] : null, openEdges: open, openParts };
}

// ------------------------------------------------------------------ enclosed air
// Separable box dilation of a 0/1 voxel grid by k voxels along every axis.
function dilate(src, nx, ny, nz, k) {
  if (k <= 0) return src;
  let cur = src;
  const pass = (n, stride, bases) => {
    const out = new Uint8Array(cur.length);
    for (const base of bases) {
      let run = -1e9; // last set voxel seen going forward
      for (let i = 0; i < n; i++) { const o = base + i * stride; if (cur[o]) run = i; if (i - run <= k) out[o] = 1; }
      run = 1e9; // ... and going backward
      for (let i = n - 1; i >= 0; i--) { const o = base + i * stride; if (cur[o]) run = i; if (run - i <= k) out[o] = 1; }
    }
    cur = out;
  };
  const bx = [], by = [], bz = [];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) bx.push((z * ny + y) * nx);
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) by.push(z * ny * nx + x);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) bz.push(y * nx + x);
  pass(nx, 1, bx); pass(ny, nx, by); pass(nz, nx * ny, bz);
  return cur;
}

// Marks every non-blocked voxel reachable from the grid boundary (6-connected).
function floodOutside(blocked, nx, ny, nz) {
  const out = new Uint8Array(blocked.length), q = new Int32Array(blocked.length);
  let head = 0, tail = 0;
  const push = (o) => { if (!blocked[o] && !out[o]) { out[o] = 1; q[tail++] = o; } };
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) push((z * ny + y) * nx + x);
  }
  const sy = nx, sz = nx * ny;
  while (head < tail) {
    const o = q[head++], x = o % nx, y = ((o - x) / nx) % ny, z = (o - x - y * nx) / sz;
    if (x > 0) push(o - 1); if (x < nx - 1) push(o + 1);
    if (y > 0) push(o - sy); if (y < ny - 1) push(o + sy);
    if (z > 0) push(o - sz); if (z < nz - 1) push(o + sz);
  }
  return out;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

/*
 * Free (air) volume enclosed by the given closed parts, minus the parts themselves.
 *   opts.res  : voxels across the longest side (used only to decide what is inside / outside)
 *   opts.seal : openings up to this width (model units) are treated as closed
 * Volumes are integrated exactly along parallel rays (S x S rays per voxel column), so the voxel size
 * only matters for classifying air as enclosed or outside, not for the measured lengths.
 */
export async function enclosedAir(list, opts = {}, progress = () => {}, cancelled = () => false) {
  try { return await enclosedAirImpl(list, opts, progress, cancelled); } catch (e) { if (e && e.message === 'cancelled') return null; throw e; }
}
async function enclosedAirImpl(list, opts, progress, cancelled) {
  const res = opts.res || 300, seal = Math.max(0, opts.seal || 0), rayTarget = opts.rays || 1.2e6;
  // bounds
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const p of list) { const b = p.bbox; mn[0] = Math.min(mn[0], b.min.x); mn[1] = Math.min(mn[1], b.min.y); mn[2] = Math.min(mn[2], b.min.z); mx[0] = Math.max(mx[0], b.max.x); mx[1] = Math.max(mx[1], b.max.y); mx[2] = Math.max(mx[2], b.max.z); }
  const L = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
  // rays run along the longest axis (fewest rays); (ra, ua, va) is a cyclic permutation of (x, y, z)
  const ra = L[0] >= L[1] && L[0] >= L[2] ? 0 : L[1] >= L[2] ? 1 : 2, ua = (ra + 1) % 3, va = (ra + 2) % 3;
  // Voxel budget keeps memory reasonable (several byte grids plus a flood-fill queue): boxy models at high
  // detail get a coarser grid instead of failing. Only the inside/outside decision uses the grid.
  const BUDGET = 20e6;
  let h = Math.max(...L) / res, k, pad, nx, nu, nv, reduced = false;
  for (;;) {
    k = seal > 0 ? Math.ceil(seal / (2 * h) - 1e-9) : 0;
    pad = k + 2;
    nx = Math.ceil(L[ra] / h) + 2 * pad; nu = Math.ceil(L[ua] / h) + 2 * pad; nv = Math.ceil(L[va] / h) + 2 * pad;
    if (nx * nu * nv <= BUDGET) break;
    h *= Math.cbrt(nx * nu * nv / BUDGET) * 1.02; reduced = true;
  }
  const o = [mn[0] - pad * h, mn[1] - pad * h, mn[2] - pad * h];
  // rays per voxel side: measured lengths along rays are exact, so the error comes from ray spacing
  // (faces parallel to the rays). Aim for about rayTarget rays in total.
  const S = Math.max(2, Math.min(64, Math.round(h / Math.sqrt((L[ua] * L[va] || h * h) / rayTarget))));
  const NU = nu * S, NV = nv * S, hs = h / S;
  // Stratified sampling: each ray sits at a fixed pseudo-random spot inside its cell, so faces that line up
  // with the ray grid do not bias the result (errors average out instead of adding up).
  const jit = (r, salt) => { let x = Math.imul(r ^ salt, 0x9e3779b1); x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; return ((x >>> 0) / 4294967296 - 0.5) * 0.98; };
  const ru = (j, kk) => o[ua] + (j + 0.5 + jit(kk * NU + j, 0x51ed27)) * hs;
  const rv = (j, kk) => o[va] + (kk + 0.5 + jit(kk * NU + j, 0x2f6b9c3)) * hs;

  // part orientation (inside-out parts flip their crossing signs)
  const orient = list.map((p) => (partProps(p).vol < 0 ? -1 : 1));

  // two passes over all triangles: count crossings per ray, then record them
  const count = new Int32Array(NU * NV + 1);
  let tArr = null, sArr = null, fill = null;
  for (let pass = 0; pass < 2; pass++) {
    progress(pass === 0 ? 'Scanning triangles…' : 'Tracing rays…');
    for (let pi = 0; pi < list.length; pi++) {
      if (cancelled()) return null;
      const so = orient[pi];
      let n = 0;
      eachTri(list[pi], (ax, ay, az, bx, by, bz, cx, cy, cz) => {
        const A = [ax, ay, az], B = [bx, by, bz], C = [cx, cy, cz];
        const au = A[ua], av = A[va], bu = B[ua], bv = B[va], cu = C[ua], cv = C[va];
        const d = (bu - au) * (cv - av) - (bv - av) * (cu - au); // normal component along the ray axis
        if (d === 0) return;
        const j0 = Math.max(0, Math.floor((Math.min(au, bu, cu) - o[ua]) / hs));
        const j1 = Math.min(NU - 1, Math.floor((Math.max(au, bu, cu) - o[ua]) / hs));
        const k0 = Math.max(0, Math.floor((Math.min(av, bv, cv) - o[va]) / hs));
        const k1 = Math.min(NV - 1, Math.floor((Math.max(av, bv, cv) - o[va]) / hs));
        if (j0 > j1 || k0 > k1) return;
        // plane: n . X = n . A, with n = (B-A) x (C-A) in (ray, u, v) coordinates; n_ray = d
        const e1 = [B[ra] - A[ra], bu - au, bv - av], e2 = [C[ra] - A[ra], cu - au, cv - av];
        const nu_ = e1[2] * e2[0] - e1[0] * e2[2], nv_ = e1[0] * e2[1] - e1[1] * e2[0];
        const sg = d > 0 ? -so : so; // entering the solid when the outward normal opposes the ray
        for (let kk = k0; kk <= k1; kk++) {
          for (let jj = j0; jj <= j1; jj++) {
            const pu = ru(jj, kk), pv = rv(jj, kk);
            const w0 = (bu - au) * (pv - av) - (bv - av) * (pu - au);
            const w1 = (cu - bu) * (pv - bv) - (cv - bv) * (pu - bu);
            const w2 = (au - cu) * (pv - cv) - (av - cv) * (pu - cu);
            if (d > 0 ? (w0 < 0 || w1 < 0 || w2 < 0) : (w0 > 0 || w1 > 0 || w2 > 0)) continue;
            const r = kk * NU + jj;
            if (pass === 0) count[r + 1]++;
            else {
              const t = A[ra] - (nu_ * (pu - au) + nv_ * (pv - av)) / d;
              const at = fill[r]++; tArr[at] = t; sArr[at] = sg;
            }
          }
        }
        if ((++n & 0xffff) === 0 && cancelled()) throw new Error('cancelled');
      });
      if (pi % 20 === 19) await tick();
    }
    if (pass === 0) {
      for (let r = 0; r < NU * NV; r++) count[r + 1] += count[r];
      const total = count[NU * NV];
      if (total > 40e6) throw new Error('This model is too large for the air calculation at this detail.');
      tArr = new Float64Array(total); sArr = new Int8Array(total); fill = count.slice(0, NU * NV);
    }
  }

  // per ray: sort crossings, find material intervals (winding > 0); mark solid voxels
  progress('Finding the enclosed space…');
  await tick();
  const NX = nx, solid = new Uint8Array(nx * nu * nv);
  const ivStart = new Int32Array(NU * NV + 1);
  const allIv = new Float64Array(tArr.length); // material intervals (start, end) for all rays
  let nIv = 0;
  let material = 0;
  const ord = [];
  for (let r = 0; r < NU * NV; r++) {
    if ((r & 0x3ffff) === 0 && r) { if (cancelled()) return null; await tick(); }
    const a = count[r], b = count[r + 1];
    ivStart[r] = nIv;
    if (b - a < 2) continue;
    ord.length = 0; for (let i = a; i < b; i++) ord.push(i);
    ord.sort((x, y) => tArr[x] - tArr[y]);
    let w = 0, start = 0;
    const col = (Math.floor((r % NU) / S) + nu * Math.floor(r / NU / S)) * NX;
    for (const i of ord) {
      const wn = w + sArr[i];
      if (w <= 0 && wn > 0) start = tArr[i];
      else if (w > 0 && wn <= 0) {
        const end = tArr[i];
        if (end > start) {
          allIv[nIv++] = start; allIv[nIv++] = end; material += end - start;
          const i0 = Math.max(0, Math.floor((start - o[ra]) / h)), i1 = Math.min(NX - 1, Math.floor((end - o[ra]) / h));
          for (let x = i0; x <= i1; x++) solid[col + x] = 1;
        }
      }
      w = wn;
    }
  }
  ivStart[NU * NV] = nIv;
  if (cancelled()) return null;

  // close openings up to `seal` (dilate solid, flood the outside, grow the outside back)
  await tick();
  const solidD = dilate(solid, nx, nu, nv, k);
  let outside = floodOutside(solidD, nx, nu, nv);
  if (k > 0) outside = dilate(outside, nx, nu, nv, k);
  const touch = dilate(outside, nx, nu, nv, 1);
  if (cancelled()) return null;

  // integrate air gaps between material intervals that lie in enclosed voxels
  progress('Adding up the volume…');
  await tick();
  let air = 0, enclosedVoxels = 0;
  for (let v = 0; v < solid.length; v++) if (!solid[v] && !outside[v]) enclosedVoxels++;
  const tMin = o[ra], tMax = o[ra] + nx * h;
  const addGap = (col, g0, g1) => {
    if (g1 <= g0) return;
    const x0 = Math.max(0, Math.floor((g0 - o[ra]) / h)), x1 = Math.min(nx - 1, Math.floor((g1 - o[ra]) / h));
    for (let x = x0; x <= x1; x++) {
      const lo = Math.max(g0, o[ra] + x * h), hi = Math.min(g1, o[ra] + (x + 1) * h);
      if (hi <= lo) continue;
      const vx = col + x;
      if (solid[vx] ? !touch[vx] : !outside[vx]) air += hi - lo;
    }
  };
  for (let r = 0; r < NU * NV; r++) {
    const a = ivStart[r], b = ivStart[r + 1];
    const col = (Math.floor((r % NU) / S) + nu * Math.floor(r / NU / S)) * NX;
    // every air stretch along the ray, including the ends (air can leave through an opening that was sealed)
    let prev = tMin;
    for (let i = a; i < b; i += 2) { addGap(col, prev, allIv[i]); prev = allIv[i + 1]; }
    addGap(col, prev, tMax);
  }
  const cell = hs * hs;
  return { air: air * cell, material: material * cell, voxel: h, reduced, sealed: k > 0 ? 2 * k * h : 0, enclosedVoxels, rays: NU * NV };
}

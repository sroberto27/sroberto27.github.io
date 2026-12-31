// The guide: a rough mesh from phone depth, what of it is filmed well, and warnings. Runs in a worker; no page or camera code in here.
"use strict";
const P2S_CFG = {
  voxel: 0.08, front: 0.20, behind: 0.11, near: 0.25, far: 4.0, reach: 5.5, keep: 24, show: 0.4, solid: 1.2, // mesh, meters
  cell: 0.16, maxDist: 3.5, goodDist: 2.8, minCos: 0.26, apart: 0.12, green: 3, angle: 10, maxPos: 8, hits: 3, // filmed well: close, not grazing, several positions
  coarse: 26, sharp: 0.309, mild: 0.92, dark: 45, blank: 14, close: 0.45, turn: 55, move: 1.1, // picture and speed limits
  tilesX: 9, tilesY: 16, link: 12, linkCos: 0.82, linkScale: 2, looseAfter: 1.0, settled: 12, minLoose: 2.0, // parts that hang together
};
class P2SGuide {
  constructor(o) { this.c = { ...P2S_CFG, ...o }; this.B = new Map(); this.dirty = new Set(); this.sum = [0, 0, 0]; this.calm = []; this.fresh(); }
  // a new recording: the mesh stays, what counts as filmed starts again
  fresh() { this.cells = new Map(); this.up = []; this.size = []; this.span = []; this.cur = -1; this.main = -1; this.last = null; this.log = []; this.hold = {}; for (const k of this.B.keys()) this.dirty.add(k); }
  root(i) { while (this.up[i] !== i) { this.up[i] = this.up[this.up[i]]; i = this.up[i]; } return i; }
  static bk(x, y, z) { return ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512); }
  static ck(x, y, z, a) { return (((x + 2048) * 4096 + (y + 2048)) * 4096 + (z + 2048)) * 6 + a; }
  view(v) {
    const c = this.c, w = v.w, h = v.h, Z = v.z, R = v.R, C = v.p, [fx, fy, cx, cy] = v.K, n = w * h;
    if (!this.P || this.P.length !== n * 3) { this.P = new Float32Array(n * 3); this.N = new Float32Array(n * 3); this.I = new Float32Array(n); }
    const { P, N, I } = this; // points, normals towards the camera, cosine to the viewing ray (0 = no use)
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const z = Z[i], a = ((x + .5) / w - cx) / fx * z, b = -((y + .5) / h - cy) / fy * z;
      P[i * 3] = R[0] * a + R[1] * b - R[2] * z + C[0]; P[i * 3 + 1] = R[3] * a + R[4] * b - R[5] * z + C[1]; P[i * 3 + 2] = R[6] * a + R[7] * b - R[8] * z + C[2];
    }
    const s = 2;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      I[i] = 0; const z = Z[i]; if (!(z > c.near && z < c.reach) || x < s || y < s || x >= w - s || y >= h - s) continue;
      const l = i - s, r = i + s, u = i - s * w, d = i + s * w, t = .05 + .08 * z; if (!(Z[l] > 0 && Z[r] > 0 && Z[u] > 0 && Z[d] > 0) || Math.abs(Z[l] - z) > t || Math.abs(Z[r] - z) > t || Math.abs(Z[u] - z) > t || Math.abs(Z[d] - z) > t) continue;
      const ax = P[r * 3] - P[l * 3], ay = P[r * 3 + 1] - P[l * 3 + 1], az = P[r * 3 + 2] - P[l * 3 + 2], bx = P[u * 3] - P[d * 3], by = P[u * 3 + 1] - P[d * 3 + 1], bz = P[u * 3 + 2] - P[d * 3 + 2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const q = Math.hypot(nx, ny, nz) || 1; nx /= q; ny /= q; nz /= q;
      const ex = C[0] - P[i * 3], ey = C[1] - P[i * 3 + 1], ez = C[2] - P[i * 3 + 2], e = Math.hypot(ex, ey, ez); let k = (nx * ex + ny * ey + nz * ez) / e; if (k < 0) { nx = -nx; ny = -ny; nz = -nz; k = -k; }
      N[i * 3] = nx; N[i * 3 + 1] = ny; N[i * 3 + 2] = nz; I[i] = Math.max(k, .02);
    }
    this.fuse(v); const seen = this.judge(v); return { warn: seen.warn, m: seen.m, blocks: this.mesh(v.budget || 150), sum: this.sum };
  }
  fuse(v) {
    const c = this.c, w = v.w, h = v.h, Z = v.z, R = v.R, C = v.p, [fx, fy, cx, cy] = v.K, { P, N, I, B } = this, S = c.voxel * 8, bk = P2SGuide.bk, go = new Set();
    for (let y = 1; y < h; y += 2) for (let x = 1; x < w; x += 2) { const i = y * w + x; if (I[i] < .15 || Z[i] > c.far) continue; for (let e = -1; e < 2; e++) { const a = Math.floor((P[i * 3] + N[i * 3] * e * c.voxel) / S), b = Math.floor((P[i * 3 + 1] + N[i * 3 + 1] * e * c.voxel) / S), d = Math.floor((P[i * 3 + 2] + N[i * 3 + 2] * e * c.voxel) / S), k = bk(a, b, d); if (go.has(k)) continue; go.add(k); if (!B.has(k)) B.set(k, { a, b, d, s: new Float32Array(512).fill(1), w: new Float32Array(512), n: [0, 0, 0] }); } }
    for (const [k, b] of B) { // blocks in view: refresh and carve away what is no longer there
      if (go.has(k)) continue; const x = (b.a + .5) * S - C[0], y = (b.b + .5) * S - C[1], z = (b.d + .5) * S - C[2], f = -(R[2] * x + R[5] * y + R[8] * z); if (f < .1 || f > c.far) continue; const u = cx + fx * (R[0] * x + R[3] * y + R[6] * z) / f, t = cy - fy * (R[1] * x + R[4] * y + R[7] * z) / f; if (u > -.1 && u < 1.1 && t > -.1 && t < 1.1) go.add(k);
    }
    for (const k of go) {
      const b = B.get(k); let hit = false;
      for (let i = 0; i < 512; i++) {
        const x = (b.a * 8 + (i & 7) + .5) * c.voxel - C[0], y = (b.b * 8 + (i >> 3 & 7) + .5) * c.voxel - C[1], z = (b.d * 8 + (i >> 6) + .5) * c.voxel - C[2], f = -(R[2] * x + R[5] * y + R[8] * z); if (f < .1) continue;
        const u = (cx + fx * (R[0] * x + R[3] * y + R[6] * z) / f) * w, t = (cy - fy * (R[1] * x + R[4] * y + R[7] * z) / f) * h; if (u < 0 || t < 0 || u >= w || t >= h) continue;
        const j = (t | 0) * w + (u | 0), m = Z[j]; if (!(m > c.near && m < c.far)) continue; const along = (m - f) / f * Math.hypot(x, y, z), q = I[j]; let sd, wt;
        if (q >= .15) { sd = along * q; if (sd < -c.behind) continue; wt = q * Math.min(1, 1.5 / (m * m)); if (sd > c.front) { if (!b.w[i]) { if (sd > c.front * 2) continue; } sd = c.front; } }
        else { if (along < c.front * 1.5 || !b.w[i]) continue; sd = c.front; wt = .3; }
        b.s[i] = (b.s[i] * b.w[i] + sd * wt) / (b.w[i] + wt); b.w[i] = Math.min(c.keep, b.w[i] + wt); hit = true;
      }
      if (hit) for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) { const m = bk(b.a + x, b.b + y, b.d + z); if (B.has(m)) this.dirty.add(m); }
    }
  }
  axes(x, y, z, f) { const m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)), t = Math.min(.5, m - 1e-6); if (Math.abs(x) > t) f(x > 0 ? 0 : 1); if (Math.abs(y) > t) f(y > 0 ? 2 : 3); if (Math.abs(z) > t) f(z > 0 ? 4 : 5); }
  // picture quality, coverage, does this part hang together with the rest, warnings
  judge(v) {
    const c = this.c, { w, h, z: Z, tex: T, t } = v, { P, N, I } = this, C = v.p, n = w * h, ck = P2SGuide.ck; let light = 0, tex = 0, zs = []; const A = [[], []]; // T: light, coarse detail, sharpness across, sharpness down (0 = nothing to judge)
    for (let i = 0; i < n; i += 3) { light += T[i * 4]; if (T[i * 4 + 1] > c.coarse) tex++; for (let k = 0; k < 2; k++) if (T[i * 4 + 2 + k]) A[k].push(T[i * 4 + 2 + k]); if (Z[i] > 0) zs.push(Z[i]); }
    const N3 = Math.ceil(n / 3), at = (a, q) => a.length ? a.sort((x, y) => x - y)[Math.floor(a.length * q)] : 0, sh = A.filter((a) => a.length > 30).map((a) => at(a, .9) / 255), // motion smears one direction only: the worse one counts
      m = { light: light / N3, tex: 100 * tex / N3, sharp: sh.length ? Math.min(...sh) : 1, z: at(zs, .5), turn: v.turn || 0, move: v.move || 0, tiles: 0, link: 0, loose: 0 };
    if (sh.length && m.turn < 15 && m.move < .25 && m.light > c.dark && this.calm.length < 40) this.calm.push(m.sharp);
    const soft = this.calm.length < 12 ? c.sharp : Math.min(c.sharp, .9 * at([...this.calm], .25)), blurred = m.sharp < soft, smeared = m.sharp < soft * c.mild, dark = m.light < c.dark, usable = !blurred && !dark;
    if (v.rec) {
      const [tx, ty] = w > h ? [c.tilesY, c.tilesX] : [c.tilesX, c.tilesY], votes = new Map(), pw = w / tx, ph = h / ty; let known = 0; // tiles with detail whose place was filmed before from a similar side
      for (let y = 0; y < ty; y++) for (let x = 0; x < tx; x++) {
        let q = 0, a = 0; for (let j = Math.floor(y * ph); j < (y + 1) * ph; j++) for (let i = Math.floor(x * pw); i < (x + 1) * pw; i++) { q++; if (T[(j * w + i) * 4 + 1] > c.coarse) a++; }
        const i = Math.floor((y + .5) * ph) * w + Math.floor((x + .5) * pw); if (I[i]) known++; if (a < q * .12 || !I[i] || smeared) continue; m.tiles++;
        const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2], ex = C[0] - px, ey = C[1] - py, ez = C[2] - pz, e = Math.hypot(ex, ey, ez), got = new Set();
        this.axes(N[i * 3], N[i * 3 + 1], N[i * 3 + 2], (A) => { const r = this.cells.get(ck(Math.floor(px / c.cell), Math.floor(py / c.cell), Math.floor(pz / c.cell), A)); if (!r) return; for (let k = 0; k < r.g.length; k++) { const X = r.p[k * 3] - px, Y = r.p[k * 3 + 1] - py, Q = r.p[k * 3 + 2] - pz, d = Math.hypot(X, Y, Q); if ((X * ex + Y * ey + Q * ez) / (d * e) > c.linkCos && d / e < c.linkScale && e / d < c.linkScale) got.add(this.root(r.g[k])); } });
        for (const g of got) votes.set(g, (votes.get(g) || 0) + 1);
      }
      if (smeared || known < tx * ty * .3) { if (this.lost != null) m.loose = this.lostFor; } else {
      let best = -1, bn = 0; for (const [g, k] of votes) if (k > bn) { bn = k; best = g; } m.link = bn;
      let seg; if (best >= 0 && bn >= c.link) { seg = best; for (const [g, k] of votes) if (g !== best && k >= c.link) { const a = this.root(g), b = this.root(seg); if (a !== b) { const [x, y] = this.size[a] > this.size[b] ? [a, b] : [b, a]; this.up[y] = x; this.size[x] += this.size[y]; this.span[x].push(...this.span[y]); seg = x; this.redo = true; } } seg = this.root(seg); }
      else { seg = this.up.length; this.up.push(seg); this.size.push(0); this.span.push([]); }
      this.size[seg]++; this.cur = seg; const L = this.span[seg], e = L[L.length - 1]; if (e && t - e[1] < 1.5) { e[1] = t; e[2]++; } else L.push([t, t, 1]);
      const old = this.main; if (this.main < 0) this.main = seg; else { this.main = this.root(this.main); if (this.size[seg] > this.size[this.main]) this.main = seg; } if (old >= 0 && this.main !== this.root(old)) this.redo = true;
      if (seg !== this.main && this.size[this.main] >= c.settled) { if (this.lost == null) this.lost = t; m.loose = this.lostFor = t - this.lost; } else this.lost = null;
      this.credit(v, seg, usable); // soft pictures still connect, but do not count as filmed
      if (this.redo) { this.redo = false; this.recolor(); for (const k of this.B.keys()) this.dirty.add(k); }
      }
    } else this.lost = null;
    const quick = this.hold.fast != null ? .75 : 1; let a = "", since = (k, on, s) => { if (!on) { this.hold[k] = null; return false; } if (this.hold[k] == null) this.hold[k] = t; return t - this.hold[k] >= s; };
    const W = [["loose", v.rec && m.loose > 0, c.looseAfter], ["fast", m.turn > c.turn * quick || m.move > c.move * quick, .25], ["blur", blurred, .4], ["dark", dark, .8], ["close", m.z > 0 && m.z < c.close, .8], ["blank", !dark && m.tex < c.blank, .8]];
    for (const [k, on, s] of W) if (since(k, on, s) && !a) a = k;
    if (v.rec) { const e = this.log[this.log.length - 1]; if (a) { if (e && e[0] === a && t - e[2] < 1) e[2] = t; else this.log.push([a, t, t]); } }
    return { warn: a, m };
  }
  credit(v, seg, good) {
    const c = this.c, { w, h, z: Z } = v, { P, N, I } = this, C = v.p, ck = P2SGuide.ck, S = c.cell, tally = new Map();
    for (let y = 1; y < h; y += 2) for (let x = 1; x < w; x += 2) {
      const i = y * w + x, z = Z[i]; if (I[i] < c.minCos) continue; const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2], nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2]; let o = -1;
      for (let e = -1; e < 2; e++) { const a = Math.floor((px + nx * e * .05) / S), b = Math.floor((py + ny * e * .05) / S), d = Math.floor((pz + nz * e * .05) / S), id = ck(a, b, d, 0); if (id === o) continue; o = id; this.axes(nx, ny, nz, (A) => { const k = id + A, r = tally.get(k); if (r) r[0]++; else tally.set(k, [1, a, b, d]); }); }
    }
    for (const [k, [n, a, b, d]] of tally) {
      if (n < c.hits) continue; let r = this.cells.get(k); if (!r) this.cells.set(k, r = { p: [], g: [], fit: [], best: 99, s: 0 });
      const X = (a + .5) * S, Y = (b + .5) * S, Q = (d + .5) * S, dist = Math.hypot(C[0] - X, C[1] - Y, C[2] - Q); if (good) r.best = Math.min(r.best, dist); let far = true; for (let i = 0; i < r.g.length; i++) if (Math.hypot(r.p[i * 3] - C[0], r.p[i * 3 + 1] - C[1], r.p[i * 3 + 2] - C[2]) < c.apart) { far = false; if (this.root(r.g[i]) !== this.main && seg === this.main) r.g[i] = seg; if (good) r.fit[i] = true; break; }
      if (far) { if (r.g.length < c.maxPos) { r.p.push(...C); r.g.push(seg); r.fit.push(good); } else { const i = r.j = ((r.j || 0) + 1) % c.maxPos; r.p[i * 3] = C[0]; r.p[i * 3 + 1] = C[1]; r.p[i * 3 + 2] = C[2]; r.g[i] = seg; r.fit[i] = good; } }
      const s = this.state(r, X, Y, Q); if (s !== r.s) { r.s = s; const T = c.voxel * 8; for (let x = -1; x < 2; x += 2) for (let y = -1; y < 2; y += 2) for (let z = -1; z < 2; z += 2) { const m = P2SGuide.bk(Math.floor((X + x * S) / T), Math.floor((Y + y * S) / T), Math.floor((Q + z * S) / T)); if (this.B.has(m)) this.dirty.add(m); } }
    }
  }
  // 1 = filmed, 2 = filmed well. A cell that once was filmed well stays so (the list of positions is short).
  state(r, X, Y, Q) {
    if (r.ok && this.root(r.ok - 1) === this.main) return 2; const c = this.c, u = []; for (let i = 0; i < r.g.length; i++) if (r.fit[i] && this.root(r.g[i]) === this.main) { const x = r.p[i * 3] - X, y = r.p[i * 3 + 1] - Y, z = r.p[i * 3 + 2] - Q, d = Math.hypot(x, y, z); u.push([x / d, y / d, z / d]); }
    if (r.best > c.maxDist) return 0; if (u.length < c.green || r.best > c.goodDist) return 1; let m = 1; for (let i = 0; i < u.length; i++) for (let j = 0; j < i; j++) m = Math.min(m, u[i][0] * u[j][0] + u[i][1] * u[j][1] + u[i][2] * u[j][2]); if (m > Math.cos(c.angle * Math.PI / 180)) return 1; r.ok = this.main + 1; return 2;
  }
  look(x, y, z, nx, ny, nz) { const S = this.c.cell, a = Math.floor(x / S), b = Math.floor(y / S), d = Math.floor(z / S); let s = 0; this.axes(nx, ny, nz, (A) => { const r = this.cells.get(P2SGuide.ck(a, b, d, A)); if (r) s = Math.max(s, r.s); }); return s; }
  // surface net of every changed block: x, y, z, state per corner
  mesh(budget) {
    const c = this.c, V = c.voxel, out = [], s = new Float32Array(1000), w = new Float32Array(1000), id = new Int32Array(1000), bk = P2SGuide.bk;
    for (const k of this.dirty) {
      if (out.length >= budget) break; this.dirty.delete(k); const b = this.B.get(k), nb = []; for (let i = 0; i < 27; i++) nb.push(this.B.get(bk(b.a + i % 3 - 1, b.b + (i / 3 | 0) % 3 - 1, b.d + (i / 9 | 0) - 1)));
      for (let z = 0, i = 0; z < 10; z++) for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++, i++) { const X = x + 7, Y = y + 7, Q = z + 7, q = nb[(X >> 3) + 3 * (Y >> 3) + 9 * (Q >> 3)], j = (X & 7) + 8 * (Y & 7) + 64 * (Q & 7); if (q) { s[i] = q.s[j]; w[i] = q.w[j]; } else w[i] = 0; }
      id.fill(-1); const vs = [], ix = [], cnt = [0, 0, 0], st = [1, 10, 100];
      const corner = (i) => { // vertex of the cell whose lowest corner is i
        if (id[i] >= 0) return id[i]; let X = 0, Y = 0, Q = 0, m = 0, gx = 0, gy = 0, gz = 0;
        for (let a = 0; a < 3; a++) for (let e = 0; e < 4; e++) { const u = st[(a + 1) % 3], t = st[(a + 2) % 3], p = i + (e & 1) * u + (e >> 1) * t, q = p + st[a]; if (w[p] < c.show || w[q] < c.show) continue; const g = s[q] - s[p]; if (a === 0) gx += g; else if (a === 1) gy += g; else gz += g; if (s[p] > 0 === s[q] > 0) continue; const f = s[p] / (s[p] - s[q]), x = p % 10 + (a === 0 ? f : 0), y = (p / 10 | 0) % 10 + (a === 1 ? f : 0), z = (p / 100 | 0) + (a === 2 ? f : 0); X += x; Y += y; Q += z; m++; }
        X = (b.a * 8 + X / m - .5) * V; Y = (b.b * 8 + Y / m - .5) * V; Q = (b.d * 8 + Q / m - .5) * V; const l = Math.hypot(gx, gy, gz) || 1, S = this.look(X, Y, Q, gx / l, gy / l, gz / l); vs.push(X, Y, Q, S); return id[i] = vs.length / 4 - 1;
      };
      for (let z = 1; z < 9; z++) for (let y = 1; y < 9; y++) for (let x = 1; x < 9; x++) { const i = x + 10 * y + 100 * z; if (w[i] < c.show) continue; for (let a = 0; a < 3; a++) { const j = i + st[a]; if (w[j] < c.show || s[i] > 0 === s[j] > 0) continue; const u = st[(a + 1) % 3], t = st[(a + 2) % 3], A = corner(i - u - t), D = corner(i - t), E = corner(i), F = corner(i - u); ix.push(A, D, E, A, E, F); if (w[i] >= c.solid && w[j] >= c.solid) cnt[Math.min(vs[A * 4 + 3], vs[D * 4 + 3], vs[E * 4 + 3], vs[F * 4 + 3])]++; } }
      for (let i = 0; i < 3; i++) { this.sum[i] += cnt[i] - b.n[i]; } b.n = cnt; if (!ix.length && !b.shown) continue; b.shown = ix.length > 0; out.push({ k, at: [b.a, b.b, b.d], v: new Float32Array(vs), i: new Uint16Array(ix) });
    }
    return out;
  }
  // states of cells after parts were joined
  recolor() { for (const [k, r] of this.cells) { const q = Math.floor(k / 6), S = this.c.cell, z = q % 4096 - 2048, y = Math.floor(q / 4096) % 4096 - 2048, x = Math.floor(q / 16777216) - 2048; r.s = this.state(r, (x + .5) * S, (y + .5) * S, (z + .5) * S); } }
  loose() { const L = []; for (let i = 0; i < this.up.length; i++) if (this.up[i] === i && i !== this.main) for (const s of this.span[i]) if (s[1] - s[0] >= this.c.minLoose && s[2] >= 6) L.push([s[0], s[1]]); return L.sort((a, b) => a[0] - b[0]); }
  report() { const n = this.sum[0] + this.sum[1] + this.sum[2] || 1; return { settings: this.c, share: this.sum.map((x) => +(x / n).toFixed(3)), area_m2: +(n * this.c.voxel ** 2).toFixed(1), warnings: this.log.map(([k, a, b]) => [k, +a.toFixed(1), +b.toFixed(1)]), loose: this.loose().map((x) => x.map((y) => +y.toFixed(1))) }; }
}
// phone depth buffer -> grid in the picture's own orientation (meters along the viewing axis)
function p2sDepth(d, w, h) {
  const z = new Float32Array(w * h); if (!d) return z; if (d.grid) return new Float32Array(d.grid); const a = d.f === "float32" ? new Float32Array(d.data) : new Uint16Array(d.data), U = d.u;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const u = (x + .5) / w, v = (y + .5) / h, X = Math.min(d.w - 1, Math.max(0, Math.trunc((U[0] * u + U[4] * v + U[12]) * d.w))), Y = Math.min(d.h - 1, Math.max(0, Math.trunc((U[1] * u + U[5] * v + U[13]) * d.h))), q = a[Y * d.w + X] * d.m; z[i] = q > 0 && q < 60 ? q : 0; }
  return z;
}
function p2sView(m) {
  const [x, y, z, w] = m.q, P = m.P, R = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  return { t: m.t, w: m.w, h: m.h, z: p2sDepth(m.d, m.w, m.h), tex: new Uint8Array(m.tex), R, p: m.p, K: [P[0] / 2, P[5] / 2, (1 - P[8]) / 2, (1 + P[9]) / 2], turn: m.turn, move: m.move, rec: m.rec };
}
if (typeof WorkerGlobalScope === "undefined") Object.assign(globalThis, { P2SGuide, p2sView });
else {
  let G = new P2SGuide(), rows = [];
  onmessage = (e) => {
    const m = e.data;
    try {
      if (m.op === "clear") { G = new P2SGuide(); rows = []; } else if (m.op === "fresh") { G.fresh(); rows = []; }
      else if (m.op === "view") {
        const t = performance.now(), r = G.view(p2sView(m)), k = r.m; if (m.rec) rows.push([+m.t.toFixed(2), r.warn, k.link, k.tiles, +k.tex.toFixed(1), +k.sharp.toFixed(3), Math.round(k.light), Math.round(k.turn), +k.z.toFixed(2)]);
        postMessage({ op: "view", ep: m.ep, warn: r.warn, sum: r.sum, blocks: r.blocks, ms: performance.now() - t }, r.blocks.flatMap((b) => [b.v.buffer, b.i.buffer]));
      } else if (m.op === "end") {
        G.recolor(); for (const k of G.B.keys()) G.dirty.add(k); const B = G.mesh(1e9), nv = B.reduce((s, b) => s + b.v.length / 4, 0), nf = B.reduce((s, b) => s + b.i.length / 3, 0);
        const head = new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\nelement vertex ${nv}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face ${nf}\nproperty list uchar int vertex_indices\nend_header\n`), u = new Uint8Array(head.length + nv * 15 + nf * 13), d = new DataView(u.buffer), C = [[214, 69, 65], [240, 190, 60], [60, 180, 110]]; u.set(head); let o = head.length, f = o + nv * 15, at = 0;
        for (const b of B) { for (let i = 0; i < b.v.length; i += 4, o += 15) { for (let k = 0; k < 3; k++) { d.setFloat32(o + 4 * k, b.v[i + k], true); u[o + 12 + k] = C[b.v[i + 3]][k]; } } for (let i = 0; i < b.i.length; i += 3, f += 13) { u[f] = 3; for (let k = 0; k < 3; k++) d.setInt32(f + 1 + 4 * k, b.i[i + k] + at, true); } at += b.v.length / 4; }
        postMessage({ op: "end", report: { ...G.report(), columns: ["seconds", "warning", "linked", "tiles", "detail", "sharp", "light", "turn", "distance"], rows }, ply: u }, [u.buffer]);
      }
    } catch (x) { postMessage({ op: "error", text: String(x && x.stack || x) }); }
  };
}

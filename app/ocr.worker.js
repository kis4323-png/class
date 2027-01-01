// 만화 한 쪽에서 글자를 찾고, 말풍선별로 묶고, 읽는 순서를 정한다.
import * as ort from './lib/ort.wasm.min.mjs';
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('./lib/', import.meta.url).href;
let det, rec, chars;
async function init() {
  const get = async u => new Uint8Array(await (await ok(fetch(new URL(u, import.meta.url)))).arrayBuffer());
  const [d, r, c] = await Promise.all([get('./model/det.onnx'), get('./model/rec.onnx'), ok(fetch(new URL('./model/chars.json', import.meta.url))).then(x => x.json())]);
  det = await ort.InferenceSession.create(d, { logSeverityLevel: 3 }); rec = await ort.InferenceSession.create(r, { logSeverityLevel: 3 }); chars = ['', ...c, ' '];
}
async function ok(p) { const r = await p; if (!r.ok) throw Error('파일을 받지 못했어요 (' + r.status + ')'); return r; }
const canvas = (w, h) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return [c, g]; };
function tensor(px, w, h, mean, std) {
  const n = w * h, a = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) a[k * n + i] = (px[4 * i + 2 - k] / 255 - mean[k]) / std[k];
  return new ort.Tensor('float32', a, [1, 3, h, w]);
}
const run = async (s, t) => (await s.run({ [s.inputNames[0]]: t }))[s.outputNames[0]];

// 글자 줄 찾기: 기울어진 줄은 각도까지 구한다
async function findLines(bmp, W, H) {
  const k = 1280 / Math.max(W, H), w = Math.max(32, Math.round(W * k / 32) * 32), h = Math.max(32, Math.round(H * k / 32) * 32);
  const [, g] = canvas(w, h); g.drawImage(bmp, 0, 0, w, h);
  const p = (await run(det, tensor(g.getImageData(0, 0, w, h).data, w, h, [.485, .456, .406], [.229, .224, .225]))).data;
  const seen = new Uint8Array(w * h), out = [], st = new Int32Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || p[s] <= .3) continue;
    let n = 0, top = 0, sum = 0, mx = 0, my = 0, xx = 0, yy = 0, xy = 0; const pts = []; st[top++] = s; seen[s] = 1;
    while (top) { const i = st[--top], x = i % w, y = (i - x) / w; pts.push(x, y); n++; sum += p[i]; mx += x; my += y; xx += x * x; yy += y * y; xy += x * y;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !seen[j] && p[j] > .3) { seen[j] = 1; st[top++] = j; } }
    if (n < 12 || sum / n < .6) continue;
    mx /= n; my /= n;
    let a = .5 * Math.atan2(2 * (xy / n - mx * my), xx / n - mx * mx - yy / n + my * my);
    const ext = a => { const c = Math.cos(a), s = Math.sin(a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (let i = 0; i < pts.length; i += 2) { const X = pts[i] - mx, Y = pts[i + 1] - my, u = X * c + Y * s, v = Y * c - X * s; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; } return [u0, u1 + 1, v0, v1 + 1]; };
    let e = ext(a); if ((e[1] - e[0]) < 2.5 * (e[3] - e[2]) || Math.abs(a) > .5 || Math.abs(a) < .025) { a = 0; e = ext(0); }
    let lw = e[1] - e[0], lh = e[3] - e[2]; const d = lw * lh * 1.6 / (2 * (lw + lh)), cu = (e[0] + e[1]) / 2, cv = (e[2] + e[3]) / 2;
    const cx = mx + cu * Math.cos(a) - cv * Math.sin(a), cy = my + cu * Math.sin(a) + cv * Math.cos(a); lw += 2 * d; lh += 2 * d;
    const bw = lw * Math.cos(a) + lh * Math.abs(Math.sin(a)), bh = lh * Math.cos(a) + lw * Math.abs(Math.sin(a)), sx = W / w, sy = H / h;
    out.push({ cx: cx * sx, cy: cy * sy, w: lw * sx, h: lh * sy, a, box: [Math.max(0, (cx - bw / 2) * sx), Math.max(0, (cy - bh / 2) * sy), Math.min(W, (cx + bw / 2) * sx), Math.min(H, (cy + bh / 2) * sy)] });
  }
  return out;
}
async function read(bmp, l) {
  const w = Math.max(48, Math.min(2400, Math.round(48 * l.w / l.h))), [, g] = canvas(w, 48);
  g.translate(w / 2, 24); g.scale(w / l.w, 48 / l.h); g.rotate(-l.a); g.drawImage(bmp, -l.cx, -l.cy);
  const px = g.getImageData(0, 0, w, 48).data, t = await run(rec, tensor(px, w, 48, [.5, .5, .5], [.5, .5, .5])), [, T, C] = t.dims, d = t.data, hit = [];
  let last = 0, sc = 0, n = 0;
  for (let i = 0; i < T; i++) { let b = 0, v = -1; for (let c = 0; c < C; c++) if (d[i * C + c] > v) { v = d[i * C + c]; b = c; } if (b && b !== last) { hit.push([chars[b] ?? '', (i + .5) * w / T]); sc += v; n++; } last = b; }
  return { text: spacing(hit, px, w), conf: n ? sc / n : 0 };
}

// 글자 사이 빈틈이 넓으면 띄어쓴다 (읽기 모델이 띄어쓰기를 자주 빠뜨린다)
function spacing(hit, px, w) {
  const hist = new Map(); for (let i = 0; i < px.length; i += 12) { const k = (px[i] >> 4) << 8 | (px[i + 1] >> 4) << 4 | px[i + 2] >> 4; hist.set(k, (hist.get(k) || 0) + 1); }
  const key = [...hist].sort((a, b) => b[1] - a[1])[0][0], bg = [key >> 8, key >> 4 & 15, key & 15].map(v => v * 16 + 8), ink = new Uint8Array(w);
  for (let x = 0; x < w; x++) for (let y = 8; y < 40; y++) { const i = 4 * (y * w + x); if (Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]) > 150) { ink[x] = 1; break; } }
  let s = '', prev = null;
  for (const [c, x] of hit) {
    if (c === ' ') { if (s && !s.endsWith(' ')) s += ' '; prev = x; continue; }
    if (prev != null && !s.endsWith(' ')) { let run = 0, best = 0; for (let i = Math.round(prev); i < x; i++) { run = ink[i] ? 0 : run + 1; if (run > best) best = run; } if (best >= GAP && /[가-힣0-9?!.,a-zA-Z)'’:%]$/.test(s) && /[가-힣0-9a-zA-Z('‘]/.test(c) && !(/\d$/.test(s) && /\d/.test(c))) s += ' '; }
    s += c; prev = x;
  }
  return s.replace(/([가-힣])([,?!])(?=[가-힣0-9])/g, '$1$2 ').replace(/['‘’]{2,}/g, "'").replace(/감글/g, '감귤').replace(/받일/g, '밭일').replace(/페기/g, '폐기').replace(/햇갈/g, '헷갈').trim();
}
let GAP = 6;

// 글자 뒤 바탕색을 따라 번져 나가며 말풍선 모양을 찾는다
function bubbles(px, W, H, lines) {
  const label = new Int32Array(W * H), list = [], st = new Int32Array(W * H);
  for (const l of lines) {
    const [x0, y0, x1, y1] = l.box.map(Math.round), hist = new Map();
    for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const i = 4 * (y * W + x), k = (px[i] >> 4) << 8 | (px[i + 1] >> 4) << 4 | px[i + 2] >> 4; hist.set(k, (hist.get(k) || 0) + 1); }
    const key = [...hist].sort((a, b) => b[1] - a[1])[0]?.[0]; if (key == null) continue;
    let seed = -1, done = 0;
    for (let y = y0; y < y1 && seed < 0; y++) for (let x = x0; x < x1; x++) { const j = y * W + x, i = 4 * j; if (((px[i] >> 4) << 8 | (px[i + 1] >> 4) << 4 | px[i + 2] >> 4) === key) { if (label[j]) done = label[j]; seed = j; break; } }
    if (seed < 0) continue;
    if (done) { l.b = done; continue; }
    const id = list.length + 1, R = px[4 * seed], G = px[4 * seed + 1], B = px[4 * seed + 2], lo = new Int32Array(H).fill(W), hi = new Int32Array(H).fill(-1);
    let top = 0, n = 0, bx0 = W, by0 = H, bx1 = 0, by1 = 0; st[top++] = seed; label[seed] = id;
    while (top) { const j = st[--top], x = j % W, y = (j - x) / W; n++; if (x < lo[y]) lo[y] = x; if (x > hi[y]) hi[y] = x; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
      for (const q of [x > 0 ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W]) if (q >= 0 && q < W * H && !label[q]) { const i = 4 * q; if (Math.abs(px[i] - R) < 26 && Math.abs(px[i + 1] - G) < 26 && Math.abs(px[i + 2] - B) < 26) { label[q] = id; st[top++] = q; } } }
    let span = 0; for (let y = by0; y <= by1; y++) if (hi[y] >= 0) span += hi[y] - lo[y] + 1;
    const area = (bx1 - bx0 + 1) * (by1 - by0 + 1), lum = .3 * R + .59 * G + .11 * B;
    list.push({ box: [bx0, by0, bx1 + 1, by1 + 1], fill: span / area, ok: area < W * H * .22 && n > area * .25 && lum > 130 }); l.b = id;
  }
  return list;
}
// 칸 사이 흰 여백을 따라 쪽을 나눈다
function panels(px, W, H) {
  const white = (x, y) => { const i = 4 * (y * W + x); return px[i] > 246 && px[i + 1] > 246 && px[i + 2] > 244; }, out = [];
  (function cut(x0, y0, x1, y1, deep) {
    const bands = (len, other, at) => { const runs = []; let s = -1; for (let i = 0; i <= len; i++) { let c = 0, n = 0; if (i < len) for (let j = 0; j < other; j += 3) { n++; c += at(i, j); } const g = i < len && c / n > .86; if (g && s < 0) s = i; if (!g && s >= 0) { if (i - s >= 5) runs.push([s, i]); s = -1; } } return runs.filter(r => r[0] > len * .1 && r[1] < len * .9); };
    if (deep < 6) {
      const r = bands(y1 - y0, x1 - x0, (i, j) => white(x0 + j, y0 + i)); if (r.length) { let p = y0; for (const [a, b] of r) { cut(x0, p, x1, y0 + a, deep + 1); p = y0 + b; } return cut(x0, p, x1, y1, deep + 1); }
      const c = bands(x1 - x0, y1 - y0, (i, j) => white(x0 + i, y0 + j)); if (c.length) { let p = x0; for (const [a, b] of c) { cut(p, y0, x0 + a, y1, deep + 1); p = x0 + b; } return cut(p, y0, x1, y1, deep + 1); }
    }
    out.push([x0, y0, x1, y1]);
  })(0, 0, W, H, 0);
  return out;
}
const join = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
function near(a, b) { // 말풍선이 없는 글자: 바로 아랫줄이면 같은 말로 본다
  const h = Math.min(a.h, b.h), gap = Math.max(a.box[1], b.box[1]) - Math.min(a.box[3], b.box[3]), over = Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]);
  return Math.max(a.h, b.h) / h < 1.5 && gap < h * .8 && over > Math.min(a.w, b.w) * .5;
}
const rows = ls => { ls.sort((a, b) => a.cy - b.cy); const r = []; for (const l of ls) { const q = r.at(-1); if (q && l.cy - q[0].cy < Math.min(l.h, q[0].h) * .5) q.push(l); else r.push([l]); } return r.flatMap(q => q.sort((a, b) => a.cx - b.cx)); };

async function page(bmp) {
  const W = bmp.width, H = bmp.height, [, g] = canvas(W, H); g.drawImage(bmp, 0, 0); const px = g.getImageData(0, 0, W, H).data;
  let lines = await findLines(bmp, W, H);
  for (const l of lines) Object.assign(l, await read(bmp, l));
  lines = lines.filter(l => l.conf > .55 && /[가-힣]/.test(l.text) || l.conf > .8 && /[0-9]/.test(l.text));
  const bs = bubbles(px, W, H, lines), groups = [];
  for (const l of lines) {
    const b = bs[l.b - 1]; let gr = b?.ok && groups.filter(q => q.b === l.b);
    if (b?.ok) { gr = gr.find(q => q.ls.some(o => near2(o, l))); if (gr) gr.ls.push(l); else groups.push({ b: l.b, bubble: b, ls: [l] }); }
    else { const hit = groups.filter(q => !q.bubble && q.ls.some(o => near(o, l))); if (hit.length) { hit[0].ls.push(l); for (const q of hit.slice(1)) { hit[0].ls.push(...q.ls); groups.splice(groups.indexOf(q), 1); } } else groups.push({ ls: [l] }); }
  }
  for (let i = 0; i < groups.length; i++) for (let j = groups.length - 1; j > i; j--) if (groups[i].b && groups[i].b === groups[j].b && groups[i].ls.some(a => groups[j].ls.some(b => near2(a, b)))) { groups[i].ls.push(...groups[j].ls); groups.splice(j, 1); j = groups.length; }
  for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) { const a = groups[i], b = groups[j];
    if (a.bubble && b.bubble || a.ls.length + b.ls.length > 5 || ![...a.ls].some(x => b.ls.some(y => near(x, y)))) continue;
    if ((a.bubble || b.bubble) && (a.bubble ? a : b).ls.length > 1) continue;
    a.ls.push(...b.ls); a.bubble = null; a.b = 0; groups.splice(j, 1); j = i; }
  const ps = panels(px, W, H), sizes = groups.filter(q => q.bubble).flatMap(q => q.ls.map(l => l.h)).sort((a, b) => a - b), talk = groups.filter(q => q.bubble && q.bubble.fill < .9 && q.ls.length > 1).flatMap(q => q.ls.map(l => l.h)).sort((a, b) => a - b), mid = talk[talk.length >> 1] || sizes[sizes.length >> 1] || 0, _ = sizes[sizes.length >> 1] || 0;
  const res = groups.filter(q => q.ls.some(l => /[가-힣]/.test(l.text))).map(q => {
    const ls = rows(q.ls), tb = ls.map(l => l.box).reduce(join), solo = q.bubble && groups.filter(o => o.b === q.b).length === 1, box = solo ? q.bubble.box : tb;
    const h = ls.map(l => l.h).sort((a, b) => a - b)[ls.length >> 1], cx = (tb[0] + tb[2]) / 2, cy = (tb[1] + tb[3]) / 2, far = p => Math.max(p[0] - cx, 0, cx - p[2]) + Math.max(p[1] - cy, 0, cy - p[3]), pi = ps.reduce((m, p, i) => far(p) < far(ps[m]) ? i : m, 0);
    return { text: ls.map((l, i) => l.text + (i < ls.length - 1 && /(요|니다)$/.test(l.text) ? '.' : '')).join(' '), box: [box[0] / W, box[1] / H, box[2] / W, box[3] / H], narr: !!(solo && q.bubble.fill > .9), use: wanted(q, ls, solo, h / (mid || h)), conf: Math.min(...ls.map(l => l.conf)), k: pi * 1e5 + cy + cx * .6 };
  });
  return res.sort((a, b) => a.k - b.k).map(({ k, ...r }) => r);
}
function near2(a, b) { const gap = Math.max(a.box[1], b.box[1]) - Math.min(a.box[3], b.box[3]), side = Math.max(a.box[0], b.box[0]) - Math.min(a.box[2], b.box[2]); return gap < Math.max(a.h, b.h) * 1.1 && side < Math.max(a.h, b.h) * 1.5; }
// 처음부터 읽을 대사로 켜 둘지 고른다. 틀려도 화면에서 켜고 끌 수 있다
function wanted(q, ls, solo, size) {
  const t = ls.map(l => l.text).join(' '), n = (t.match(/[가-힣]/g) || []).length, end = /[.?!~…요다네지)♪]$/.test(t.trim());
  if (/0000|[○ㅇO]{2}/.test(t)) return false;
  if (solo && q.bubble.fill <= .9) return size > .75 && n >= 2;
  if (solo) return size > .82 && n >= 9;
  return size > .82 && n >= 2 && /[.?!~…]$/.test(t.trim());
}
let ready;
self.onmessage = async ({ data }) => {
  try { ready ??= init(); await ready; if (data.gap) GAP = data.gap; postMessage({ id: data.id, result: data.bmp ? await page(data.bmp) : true }); }
  catch (e) { ready = null; postMessage({ id: data.id, error: String(e.message || e) }); }
  finally { data.bmp?.close(); }
};

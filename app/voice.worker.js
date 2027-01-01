// 글을 목소리(mp3)로 바꾼다. 무음이면 다시 만들고, 그래도 안 되면 엔진을 안전한 방식으로 바꿔 한 번 더 한다.
import * as ort from './lib/ort.wasm.min.mjs';
ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = new URL('./lib/', import.meta.url).href;
const HUB = 'https://huggingface.co/Supertone/supertonic-2/resolve/main/', RATE = 44100, STEPS = 6;
const FILES = { index: ['onnx/unicode_indexer.json', 262196], dur: ['onnx/duration_predictor.onnx', 1521526], text: ['onnx/text_encoder.onnx', 27431318], vec: ['onnx/vector_estimator.onnx', 132471364], voc: ['onnx/vocoder.onnx', 101405066] };
const VOICES = ['M1', 'F1', 'M2', 'F2', 'M3'];
let blobs = {}, net = {}, index, style = {}, mp3, safe = false;
async function fetchAll() {
  const list = [...Object.entries(FILES).map(([k, [p, n]]) => [k, p, n]), ...VOICES.map(v => [v, `voice_styles/${v}.json`, 420500])], total = list.reduce((a, x) => a + x[2], 0), got = {};
  let cache = null; try { cache = await caches.open('comic-voice-v1'); } catch {}
  const tell = () => postMessage({ load: Math.min(1, Object.values(got).reduce((a, b) => a + b, 0) / total), total });
  for (const [k, p, size] of list) {
    const big = k in FILES; let b = null; try { b = await (await cache?.match(HUB + p))?.blob(); } catch {}
    if (b && (big ? b.size !== size : b.size < 1e5)) b = null;
    for (let t = 0; !b && t < 3; t++) try {
      const r = await fetch(HUB + p, { credentials: 'omit' }); if (!r.ok) throw Error('서버 응답 ' + r.status);
      const rd = r.body.getReader(), parts = []; got[k] = 0; let last = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got[k] += value.length; if (Date.now() - last > 200) { last = Date.now(); tell(); } }
      const x = new Blob(parts); if (big && x.size !== size) throw Error('파일이 덜 받아졌어요'); b = x; try { await cache?.put(HUB + p, new Response(x)); } catch { postMessage({ nocache: true }); }
    } catch (e) { if (t === 2) throw Error('목소리 파일을 받지 못했어요. 인터넷을 확인하고 다시 눌러 주세요. (' + e.message + ')'); await new Promise(r => setTimeout(r, 1500)); }
    got[k] = size; blobs[k] = b; tell();
  }
}
async function open() {
  for (const k of ['dur', 'text', 'vec', 'voc']) { try { await net[k]?.release(); } catch {} net[k] = await ort.InferenceSession.create(new Uint8Array(await blobs[k].arrayBuffer()), { executionProviders: ['wasm'], logSeverityLevel: 3, graphOptimizationLevel: safe ? 'disabled' : 'basic' }); }
}
async function init() {
  await fetchAll(); postMessage({ opening: true }); index = JSON.parse(await blobs.index.text());
  for (const v of VOICES) { const d = JSON.parse(await blobs[v].text()); style[v] = [d.style_ttl, d.style_dp].map(x => new ort.Tensor('float32', new Float32Array(x.data.flat(9)), x.dims)); }
  mp3 = (0, eval)((await (await fetch(new URL('./lib/lamejs.iife.js', import.meta.url))).text()) + ';lamejs'); await open();
}
const f32 = (a, d) => new ort.Tensor('float32', a, d), ones = n => f32(new Float32Array(n).fill(1), [1, 1, n]);
const run = async (k, i) => Object.values(await net[k].run(i))[0];
async function one(text, voice) {
  const code = [...`<ko>${text.normalize('NFKD')}</ko>`].map(c => index[c.codePointAt(0)]).filter(i => i >= 0), ids = new ort.Tensor('int64', BigInt64Array.from(code, BigInt), [1, code.length]), tm = ones(code.length), [ttl, dp] = style[voice];
  const sec = (await run('dur', { text_ids: ids, text_mask: tm, style_dp: dp })).data[0] / 1.05; if (!(sec > 0 && sec < 60)) throw Error('길이 계산 실패');
  const n = Math.ceil(sec * RATE / 3072), lm = ones(n), emb = await run('text', { text_ids: ids, text_mask: tm, style_ttl: ttl });
  let x = f32(Float32Array.from({ length: 144 * n }, () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())), [1, 144, n]);
  for (let i = 0; i < STEPS; i++) x = await run('vec', { noisy_latent: x, text_emb: emb, style_ttl: ttl, text_mask: tm, latent_mask: lm, current_step: f32(new Float32Array([i]), [1]), total_step: f32(new Float32Array([STEPS]), [1]) });
  return (await run('voc', { latent: x })).data.slice(0, Math.floor(sec * RATE));
}
function split(t) {
  const out = []; for (let s of t.match(/[^.!?]+[.!?]*/g) || []) { s = s.trim(); while (s.length > 110) { let c = s.lastIndexOf(' ', 100); if (c < 30) c = 100; out.push(s.slice(0, c)); s = s.slice(c).trim(); } if (!s) continue; if (out.length && out.at(-1).length + s.length < 70) out[out.length - 1] += ' ' + s; else out.push(s); } return out.map(s => /[.!?]$/.test(s) ? s : s + '.');
}
async function say(text, voice) {
  const gap = new Float32Array(RATE * .18), all = [];
  for (const p of split(text)) {
    let good = null, why = '', turned = false;
    for (let t = 0; t < 5 && !good; t++) {
      if (t === 3 && !safe) { safe = turned = true; await open(); }
      try { const a = await one(p, voice); let m = 0, bad = false; for (const v of a) { if (!Number.isFinite(v)) { bad = true; break; } if (Math.abs(v) > m) m = Math.abs(v); } if (!bad && m > .05) good = a; else why = bad ? '계산 오류' : '무음'; } catch (e) { why = e.message; }
    }
    if (!good && turned) { safe = false; await open(); }
    if (!good) throw Error(why); if (all.length) all.push(gap); all.push(good);
  }
  if (!all.length) throw Error('읽을 글자가 없어요');
  let n = 0, e = 0, c = 0; for (const a of all) { n += a.length; for (const v of a) if (Math.abs(v) > .01) { e += v * v; c++; } }
  const k = 10 ** (-18 / 20) / Math.sqrt(e / c), pcm = new Int16Array(n); let o = 0; for (const a of all) for (const v of a) pcm[o++] = Math.tanh(v * k * 1.05) * .92 * 32767;
  const enc = new mp3.Mp3Encoder(1, RATE, 80), out = []; for (let i = 0; i < n; i += 1152) { const b = enc.encodeBuffer(pcm.subarray(i, i + 1152)); if (b.length) out.push(new Uint8Array(b)); } const z = enc.flush(); if (z.length) out.push(new Uint8Array(z));
  return { mp3: new Blob(out, { type: 'audio/mpeg' }), sec: n / RATE };
}
let ready;
self.onmessage = async ({ data }) => { try { ready ??= init(); await ready; postMessage({ id: data.id, result: data.text ? await say(data.text, data.voice) : true, safe }); } catch (e) { if (!data.text) ready = null; postMessage({ id: data.id, error: String(e.message || e) }); } };

import * as pdfjs from './lib/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./lib/pdf.worker.min.mjs', import.meta.url).href;
// 파일(PDF 또는 그림)을 너비 1600 안팎의 쪽 그림으로 바꾼다
export async function openPages(files, tell = () => {}) {
  const out = [], make = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };
  for (const f of files) {
    if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
      const doc = await pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/cmaps/', cMapPacked: true, wasmUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/wasm/' }).promise;
      for (let i = 1; i <= doc.numPages; i++) { tell(i, doc.numPages); const p = await doc.getPage(i), v0 = p.getViewport({ scale: 1 }), v = p.getViewport({ scale: 1600 / Math.max(v0.width, v0.height * .8) }), c = make(v.width, v.height); await p.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: v }).promise; out.push(c); p.cleanup(); }
      doc.loadingTask?.destroy?.();
    } else { const b = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(b.width, b.height * .8)), c = make(b.width * k, b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close(); out.push(c); }
  }
  return out;
}

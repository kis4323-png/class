import { toSpeech } from './speak.js';
const $ = i => document.getElementById(i), el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; };
const ROLES = [['남자', 'M1'], ['여자', 'F1'], ['남자 2', 'M3'], ['여자 2', 'F2'], ['해설', 'M2']];
let pages = [], names = [], key = '', cur = 0, sel = -1, busy = false, audio = new Map(), result = null, job = 0, sound = new Audio();

/* 일꾼(워커)에게 부탁하고 답 기다리기 */
function helper(file, hear) {
  let w = null, n = 0; const wait = new Map();
  const die = m => { w?.terminate(); w = null; for (const [, x] of wait) x[1](Error(m)); wait.clear(); };
  return { stop: () => die('중단'), call(m, t = []) { if (!w) { w = new Worker(new URL(file, import.meta.url), { type: 'module' }); w.onmessage = ({ data: d }) => { if (!d.id) return hear?.(d); const x = wait.get(d.id); wait.delete(d.id); x && (d.error ? x[1](Error(d.error)) : x[0](d.result)); }; w.onerror = e => die(e.message || '프로그램을 시작하지 못했어요'); } return new Promise((a, b) => { wait.set(++n, [a, b]); w.postMessage({ ...m, id: n }, t); }); } };
}
const eyes = helper('./ocr.worker.js'), mouth = helper('./voice.worker.js', d => { if (d.load != null) progress(d.load < 1 ? `목소리 파일을 준비하고 있어요. ${Math.round(d.load * d.total / 1e6)} / ${Math.round(d.total / 1e6)}MB (처음 한 번만 받아요)` : '목소리를 켜고 있어요.', d.load); if (d.opening) progress('목소리를 켜고 있어요. 조금만 기다려 주세요.'); });
const show = id => { for (const x of ['home', 'edit', 'done']) $(x).hidden = x !== id; [...$('steps').children].forEach((e, i) => e.classList.toggle('on', i === ['home', 'edit', 'done'].indexOf(id))); $('again').hidden = id === 'home'; scrollTo(0, 0); };
function progress(t, v) { $('stat').textContent = t; if (v == null) $('prog').removeAttribute('value'); else $('prog').value = v; }
function work(on) { busy = on; $('prog').hidden = $('stop').hidden = !on; $('make').disabled = on; if (!on) $('prog').value = 0; }
const confirmBox = t => new Promise(r => { $('askText').textContent = t; const d = $('ask'); d.returnValue = ''; d.onclose = () => r(d.returnValue === 'yes'); d.showModal(); });
$('ask').querySelectorAll('button').forEach(b => b.onclick = () => $('ask').close(b.value));

/* 1. 만화 열기 */
async function start(files) {
  files = [...files].filter(f => /pdf$|^image\//i.test(f.type) || /\.(pdf|png|jpe?g|webp)$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
  if (!files.length) return $('homeMsg').textContent = 'PDF나 그림 파일을 골라 주세요.';
  if (busy) return; const me = ++job; $('homeMsg').textContent = '만화를 여는 중이에요.'; $('drop').disabled = true;
  try {
    const { openPages } = await import('./pdf.js'), cs = await openPages(files, (i, n) => $('homeMsg').textContent = `만화를 여는 중이에요. ${i} / ${n}쪽`); if (!cs.length) throw Error('쪽이 없어요');
    pages = cs.map(c => ({ c, img: c.toDataURL('image/jpeg', .86), w: c.width, h: c.height, lines: null })); names = ROLES.map(r => r[0]); audio = new Map(); result = null; cur = 0; sel = -1;
    key = 'comic1:' + files.map(f => f.name + f.size).join('|'); $('title').value = files[0].name.replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim();
    try { const s = JSON.parse(localStorage.getItem(key)); if (s?.pages?.length === pages.length) { s.pages.forEach((l, i) => pages[i].lines = l); names = s.names; $('title').value = s.title; } } catch {}
    $('homeMsg').textContent = ''; show('edit'); cast(); draw(); await scan(me);
  } catch (e) { if (me === job) { show('home'); $('homeMsg').textContent = /password/i.test(e.name + e.message) ? '비밀번호가 걸린 PDF예요. 비밀번호를 푼 파일로 넣어 주세요.' : '파일을 열지 못했어요. 다른 파일로 해 보세요. (' + e.message + ')'; } }
  finally { $('drop').disabled = false; $('file').value = ''; }
}
async function scan(me) {
  const todo = pages.filter(p => !p.lines); if (!todo.length) return progress('지난번에 고친 대사를 불러왔어요.');
  work(true); let bad = 0;
  for (const p of todo) {
    const i = pages.indexOf(p); progress(`${i + 1}쪽 대사를 읽고 있어요. (${todo.indexOf(p) + 1} / ${todo.length})`, todo.indexOf(p) / todo.length);
    try { const b = await createImageBitmap(p.c), r = await eyes.call({ bmp: b }, [b]); if (me !== job) return; p.lines = r.map(x => ({ text: x.text, who: x.narr ? 4 : (x.box[0] + x.box[2]) / 2 < .5 ? 0 : 1, use: x.use, box: x.box })); }
    catch (e) { if (me !== job) return; if (e.message === '중단') break; bad++; p.lines = []; console.warn(e); }
    keep(); if (i === cur) draw();
  }
  for (const p of pages) p.lines ??= []; work(false); draw();
  const n = pages.reduce((a, p) => a + p.lines.filter(l => l.use).length, 0); progress(bad ? `${bad}쪽은 대사를 읽지 못했어요. '대사 추가'로 넣어 주세요.` : `대사 ${n}개를 찾았어요. 쪽마다 확인한 뒤 목소리를 만들어 주세요.`);
}
const keep = () => { result = null; try { if (pages.every(p => p.lines)) localStorage.setItem(key, JSON.stringify({ title: $('title').value, names, pages: pages.map(p => p.lines.map(({ err, ...l }) => l)) })); } catch {} };

/* 2. 대사 확인 */
function cast() { $('names').replaceChildren(...ROLES.map(([r], i) => el('label', {}, r + ' 목소리', el('input', { value: names[i], maxLength: 20, oninput: e => { names[i] = e.target.value.trim() || r; keep(); document.querySelectorAll('.who').forEach(s => s.options[i].textContent = names[i]); } })))); }
function draw() {
  const p = pages[cur], st = $('stage'); st.style.setProperty('--r', p.w / p.h); const im = new Image(); im.src = p.img; im.alt = cur + 1 + '쪽'; im.draggable = false; st.replaceChildren(im);
  $('num').textContent = `${cur + 1} / ${pages.length}`; $('prev').disabled = !cur; $('next').disabled = cur === pages.length - 1;
  if (!p.lines) return $('list').replaceChildren(el('p', { className: 'soft', textContent: '이 쪽의 대사를 읽고 있어요.' }));
  p.lines.forEach((l, i) => { const b = el('button', { className: 'b' + (l.use ? '' : ' off') + (i === sel ? ' sel' : ''), onclick: () => pick(i, true) }, el('i', { textContent: i + 1 })); b.setAttribute('aria-label', i + 1 + '번 대사'); b.style.cssText = `left:${l.box[0] * 100}%;top:${l.box[1] * 100}%;width:${(l.box[2] - l.box[0]) * 100}%;height:${(l.box[3] - l.box[1]) * 100}%`; st.append(b); });
  $('list').replaceChildren(...(p.lines.length ? p.lines.map(row) : [el('p', { className: 'soft', textContent: "이 쪽에서는 대사를 찾지 못했어요. '대사 추가'를 누르고 그림 위에 네모를 그려 주세요." })]));
}
function pick(i, go) { sel = i; document.querySelectorAll('.b').forEach((e, j) => e.classList.toggle('sel', j === i)); const r = document.querySelectorAll('.ln'); r.forEach((e, j) => e.classList.toggle('sel', j === i)); if (go) r[i]?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
function row(l, i) {
  const L = pages[cur].lines, re = f => () => { if (busy) return; f(); keep(); draw(); }, swap = d => re(() => { [L[i], L[i + d]] = [L[i + d], L[i]]; sel = i + d; });
  const ck = el('input', { type: 'checkbox', checked: l.use, onchange: e => { l.use = e.target.checked; keep(); draw(); } }); ck.setAttribute('aria-label', i + 1 + '번 읽기');
  const tx = el('textarea', { value: l.text, rows: 1, oninput: () => { l.text = tx.value; l.err = ''; keep(); } }); tx.setAttribute('aria-label', i + 1 + '번 대사');
  const who = el('select', { className: 'who', onchange: () => { l.who = +who.value; keep(); } }, ...names.map((n, k) => el('option', { value: k, textContent: n, selected: k === l.who }))); who.setAttribute('aria-label', '말하는 사람');
  const pr = el('input', { className: 'pr', value: l.say ?? toSpeech(l.text), hidden: l.say == null, oninput: () => { l.say = pr.value; keep(); } }); pr.setAttribute('aria-label', '소리 나는 대로 쓰기');
  const t = el('div', { className: 'tools' }, who, el('button', { textContent: '들어 보기', onclick: e => hear(l, e.target) }), el('button', { textContent: '발음 고치기', onclick: () => { if (pr.hidden) { pr.value = l.say = toSpeech(l.text); pr.hidden = false; pr.focus(); } else { delete l.say; pr.hidden = true; } keep(); } }));
  const b = (x, name, f, ok = true) => { const e = el('button', { textContent: x, title: name, disabled: !ok, onclick: f }); t.append(e); };
  b('위로', '위로 옮기기', swap(-1), i > 0); b('아래로', '아래로 옮기기', swap(1), i < L.length - 1);
  b('합치기', '아래 대사와 합치기', re(() => { const n = L[i + 1], j = (f, k) => f(l.box[k], n.box[k]); L.splice(i, 2, { text: (l.text + ' ' + n.text).trim(), who: l.who, use: true, box: [j(Math.min, 0), j(Math.min, 1), j(Math.max, 2), j(Math.max, 3)] }); sel = i; }), i < L.length - 1);
  const d = el('div', { className: 'ln' + (l.use ? '' : ' off') + (i === sel ? ' sel' : '') + (l.err ? ' bad' : ''), onfocusin: () => pick(i) }, el('div', { className: 'ck' }, i + 1 + '', ck), tx, t, pr); if (l.err) d.append(el('p', { className: 'er', textContent: '목소리를 만들지 못했어요. 글을 조금 바꾸거나 다시 눌러 보세요.' + (/[가-힣]/.test(l.err) ? ' (' + l.err + ')' : '') })); return d;
}
$('title').oninput = keep; const turn = d => { cur += d; sel = -1; drawing(false); draw(); }; $('prev').onclick = () => turn(-1); $('next').onclick = () => turn(1);
let mode = false; const drawing = on => { mode = on; $('stage').classList.toggle('draw', on); $('add').setAttribute('aria-pressed', on); $('tip').textContent = on ? '그림에서 빠진 대사를 네모로 둘러 주세요. 손가락이나 마우스로 끌면 돼요.' : '틀린 글자를 고치고, 누가 말하는지 골라 주세요. 읽지 않을 줄은 체크를 끄세요.'; };
$('add').onclick = () => { if (!busy) drawing(!mode); };
$('stage').addEventListener('pointerdown', e => {
  if (!mode) return; e.preventDefault(); const r = $('stage').getBoundingClientRect(), at = e => [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))], a = at(e), n = el('div', { className: 'new' }); $('stage').append(n); $('stage').setPointerCapture(e.pointerId); let bx = [...a, ...a];
  const mv = e => { const q = at(e); bx = [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[0], q[0]), Math.max(a[1], q[1])]; n.style.cssText = `left:${bx[0] * 100}%;top:${bx[1] * 100}%;width:${(bx[2] - bx[0]) * 100}%;height:${(bx[3] - bx[1]) * 100}%`; };
  const up = async () => { $('stage').removeEventListener('pointermove', mv); drawing(false); const p = pages[cur]; if (bx[2] - bx[0] < .01 || bx[3] - bx[1] < .01) return draw(); const l = { text: '', who: 0, use: true, box: bx }; let at = p.lines.findIndex(o => o.box[1] > bx[1]); if (at < 0) at = p.lines.length; p.lines.splice(at, 0, l); sel = at; draw(); work(true); progress('고른 곳을 읽고 있어요.');
    try { const b = await createImageBitmap(p.c, bx[0] * p.w | 0, bx[1] * p.h | 0, Math.max(8, (bx[2] - bx[0]) * p.w | 0), Math.max(8, (bx[3] - bx[1]) * p.h | 0)), r = await eyes.call({ bmp: b }, [b]); if (!l.text) l.text = r.map(x => x.text).join(' '); } catch {} work(false); if (!pages.includes(p)) return; progress(l.text ? '대사를 넣었어요. 글자를 확인해 주세요.' : '글자를 읽지 못했어요. 직접 적어 주세요.'); keep(); if (pages[cur] === p) { draw(); pick(p.lines.indexOf(l), true); } };
  $('stage').addEventListener('pointermove', mv); $('stage').addEventListener('pointerup', up, { once: true });
});

/* 3. 목소리 */
const spoken = l => (l.say ?? toSpeech(l.text)).trim(), id = l => ROLES[l.who][1] + '|' + spoken(l);
async function voice(l) { const k = id(l); if (!audio.has(k)) audio.set(k, (await mouth.call({ text: spoken(l), voice: ROLES[l.who][1] })).mp3); return audio.get(k); }
async function hear(l, b) {
  if (busy) return; if (!spoken(l)) return progress('읽을 글자가 없어요.'); sound.pause(); if (!await allow()) return; work(true); progress('이 대사의 목소리를 만들고 있어요.'); const old = sound.src;
  try { const m = await voice(l); l.err = ''; sound.src = URL.createObjectURL(m); if (old) URL.revokeObjectURL(old); await sound.play(); progress(''); } catch (e) { progress(e.message === '중단' ? '멈췄어요.' : '이 대사는 만들지 못했어요. ' + e.message); } finally { work(false); }
}
async function allow() { try { if (localStorage.getItem('comicVoiceOk') || await (await caches.open('comic-voice-v1')).match('https://huggingface.co/Supertone/supertonic-2/resolve/main/onnx/vocoder.onnx')) return true; } catch {} const y = await confirmBox('목소리를 처음 만들 때 파일 265MB를 받습니다. 이 브라우저에 저장되어 다음부터는 바로 만들 수 있어요.\n\n지금 받을까요?'); if (y) try { localStorage.setItem('comicVoiceOk', 1); } catch {} return y; }
$('make').onclick = async () => {
  if (busy) return; const todo = pages.flatMap((p, i) => p.lines.map((l, j) => ({ l, i, j }))).filter(x => x.l.use && spoken(x.l)); if (!todo.length) return progress('읽을 대사가 없어요. 체크를 켜거나 대사를 추가해 주세요.');
  sound.pause(); drawing(false); if (!await allow()) return; work(true); const me = job, bad = []; let n = 0, stop = false, t0 = 0, made = 0; const left = () => { if (made < 3) return ''; const s = (performance.now() - t0) / made * (todo.length - n + 1) / 1000; return s < 60 ? ' 1분 안에 끝나요.' : ` 약 ${Math.ceil(s / 60)}분 남았어요.`; };
  try { await mouth.call({}); t0 = performance.now(); for (const x of todo) { progress(`목소리를 만들고 있어요. ${++n} / ${todo.length}.${left()} 이 창을 앞에 띄워 두면 더 빨라요.`, (n - 1) / todo.length); const had = audio.has(id(x.l)); try { await voice(x.l); if (!had) made++; x.l.err = ''; } catch (e) { if (e.message === '중단') { stop = true; break; } x.l.err = e.message; bad.push(x); } if (me !== job) return; } }
  catch (e) { stop = true; progress(e.message === '중단' ? '' : e.message); if (e.message !== '중단') { work(false); return; } }
  work(false); if (stop) return progress('멈췄어요. 다시 누르면 이어서 만들어요.');
  if (bad.length === todo.length) { draw(); return progress('이 브라우저에서는 목소리를 만들지 못했어요. 다른 브라우저(크롬이나 엣지)로 열어 주세요. 고친 대사가 걱정되면 이 창은 닫지 마세요.'); }
  if (bad.length) { cur = bad[0].i; sel = bad[0].j; draw(); pick(sel, true); progress(`${bad.map(x => `${x.i + 1}쪽 ${x.j + 1}번`).join(', ')} 대사를 만들지 못했어요.`); if (!await confirmBox(`대사 ${bad.length}개를 만들지 못했어요.\n(${bad.map(x => `${x.i + 1}쪽 ${x.j + 1}번`).join(', ')})\n\n그 대사만 빼고 음성책을 만들까요?`)) return; }
  await build(new Set(bad.map(x => x.l)));
};
const dataUrl = b => new Promise((r, j) => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = j; f.readAsDataURL(b); });
async function build(skip) {
  const title = $('title').value.trim() || '만화 음성책', out = []; let n = 0;
  for (const p of pages) { const lines = []; for (const l of p.lines) if (l.use && spoken(l) && !skip.has(l)) { lines.push({ who: names[l.who], text: l.text, box: l.box, narr: l.who === 4, audio: await dataUrl(audio.get(id(l))) }); n++; } out.push({ img: p.img, w: p.w, h: p.h, lines }); }
  const esc = title.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), t = await (await fetch(new URL('./player.html', import.meta.url))).text();
  result = new Blob([t.replaceAll('__제목__', () => esc).replace('__자료__', () => JSON.stringify({ title, pages: out }).replace(/</g, '\\u003c'))], { type: 'text/html;charset=utf-8' });
  if ($('view').src.startsWith('blob:')) URL.revokeObjectURL($('view').src); $('view').src = URL.createObjectURL(result); $('doneMsg').textContent = `대사 ${n}개, ${(result.size / 1e6).toFixed(1)}MB. 저장한 파일은 인터넷 없이도 열려요.`; progress('음성책을 만들었어요.'); show('done');
}
$('save').onclick = () => { const a = el('a', { href: URL.createObjectURL(result), download: ($('title').value.trim() || '만화').replace(/[\\/:*?"<>|]/g, ' ') + '-음성책.html' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); };
$('stop').onclick = () => { eyes.stop(); mouth.stop(); }; $('back').onclick = () => { $('view').src = 'about:blank'; show('edit'); draw(); };
$('again').onclick = async () => { if (busy && !await confirmBox('지금 만드는 것을 멈추고 다른 만화를 넣을까요?')) return; job++; eyes.stop(); if (busy) mouth.stop(); work(false); sound.pause(); $('view').src = 'about:blank'; progress(''); show('home'); };
$('drop').onclick = () => $('file').click(); $('file').onchange = e => start(e.target.files);
addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('over'); }); addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').classList.remove('over'); }); addEventListener('drop', e => { e.preventDefault(); $('drop').classList.remove('over'); if (!$('home').hidden) start(e.dataTransfer.files); });
addEventListener('beforeunload', e => { if (busy || audio.size && !result) e.preventDefault(); });
show('home');

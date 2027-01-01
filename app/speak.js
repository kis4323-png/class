// 화면의 글을 소리 내어 읽을 말로 바꾼다: 60세 -> 육십 세, 2시간 -> 두 시간
const D = '영일이삼사오육칠팔구';
export function sino(n) {
  n = String(n).replace(/^0+(?=\d)/, ''); if (n === '0') return '영'; if (n.length > 12) return digits(n);
  let out = ''; const big = ['', '만', '억'], g = []; while (n) { g.push(n.slice(-4)); n = n.slice(0, -4); }
  for (let i = g.length - 1; i >= 0; i--) { let s = ''; const q = g[i].padStart(4, '0'); for (let j = 0; j < 4; j++) { const d = +q[j]; if (d) s += (d === 1 && j < 3 ? '' : D[d]) + ['천', '백', '십', ''][j]; } if (s) out += (s === '일' && i === 1 && !out ? '' : s) + big[i] + (i ? ' ' : ''); }
  return out.trim();
}
const digits = s => [...s].map(c => c === '0' ? '공' : D[+c] ?? ' ').join('');
function native(n) { n = +n; if (n < 1 || n > 99) return sino(n); const t = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'][n / 10 | 0], o = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'][n % 10]; return n === 20 ? '스무' : t + o; }
const L = { A: '에이', B: '비', C: '씨', D: '디', E: '이', F: '에프', G: '지', H: '에이치', I: '아이', J: '제이', K: '케이', L: '엘', M: '엠', N: '엔', O: '오', P: '피', Q: '큐', R: '알', S: '에스', T: '티', U: '유', V: '브이', W: '더블유', X: '엑스', Y: '와이', Z: '제트' };
const clock = (h, m) => { h = +h; const a = h >= 13 ? '오후 ' : h < 12 ? '오전 ' : ''; return a + native(h > 12 ? h - 12 : h || 12) + ' 시' + (+m ? ' ' + sino(m) + ' 분' : ''); };
export function toSpeech(t) {
  return t.replace(/[‘’“”"'「」『』<>]/g, '').replace(/[\u3400-\u9fff]+[,，、]?\s*/g, '').replace(/\(\s*:?\s*/g, ', ').replace(/\)/g, ', ')
    .replace(/(\d{4})\.(\d{1,2})\.(\d{1,2})\.?/g, (_, y, m, d) => `${sino(y)}년 ${+m === 6 ? '유' : +m === 10 ? '시' : sino(m)}월 ${sino(d)}일`)
    .replace(/0\d{1,2}-\d{3,4}-\d{4}/g, s => s.split('-').map(digits).join(', '))
    .replace(/(\d{1,2}):(\d{2})\s*[~-]\s*(\d{1,2}):(\d{2})/g, (_, a, b, c, d) => clock(a, b) + '부터 ' + clock(c, d) + '까지').replace(/(\d{1,2}):(\d{2})/g, (_, a, b) => clock(a, b))
    .replace(/(\d),(?=\d{3})/g, '$1').replace(/(\d)\s*[~∼]\s*(?=\d)/g, '$1에서 ').replace(/(\d)\s*[→➜]\s*(?=\d)/g, '$1에서 ').replace(/(\d[가-힣]*)\s*[→➜]\s*(?=\d)/g, '$1에서 ').replace(/\s*[→➜]\s*/g, ', ')
    .replace(/(\d)\s*%/g, '$1 퍼센트').replace(/(\d)\s*kg/gi, '$1 킬로그램').replace(/(\d)\s*km/gi, '$1 킬로미터').replace(/(\d)\s*cm/gi, '$1 센티미터').replace(/(\d)\s*mm/gi, '$1 밀리미터').replace(/(\d)\s*g\b/g, '$1 그램').replace(/(\d)\s*(?:℃|°C)/g, '$1 도').replace(/\bvs\.?\b/gi, '대')
    .replace(/(\d+)\.(\d+)/g, (_, a, b) => sino(a) + ' 점 ' + [...b].map(c => D[+c]).join(''))
    .replace(/(\d{1,2})\s*(시간|시(?![가-힣])|시(?=에|까|부|쯤|의|는)|개(?!월|년)|가지|명(?!소)|마리|번(?!지|호|길)|살|박스|상자|잔|장(?![가-힣]*소)|곳|권|달|사람|병|그루|송이|줄|군데|켤레|벌)/g, (_, n, u) => native(n) + ' ' + u)
    .replace(/\d+/g, (s, i, all) => sino(s) + (/^[가-힣]/.test(all.slice(i + s.length)) ? ' ' : ''))
    .replace(/[A-Z]{2,5}(?![a-z])/g, s => [...s].map(c => L[c]).join('')).replace(/[·ㆍ•]/g, ', ').replace(/[…]+|\.{2,}/g, '.').replace(/[;:/|]/g, ', ').replace(/[^가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9 .,!?~-]/g, ' ')
    .replace(/[~-]+/g, ' ').replace(/\s+/g, ' ').replace(/(\s*,)+/g, ',').replace(/,\s*(?=[.!?])|([.!?]),/g, '$1').replace(/^[\s,.]+|[\s,]+$/g, '').replace(/,(?=\S)/g, ', ').trim();
}

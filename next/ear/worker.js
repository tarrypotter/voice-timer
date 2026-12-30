/* 보이스 타이머 — 앱이 직접 듣는 귀(일꾼). 소리는 이 안에서만 쓰고 어디로도 보내지 않는다. */
import * as ort from './ort.mjs?v=2.3.0c';
import { Ear, Gate, To16k } from './core.js?v=2.3.0c';
import { WORDS, tidy } from './words.js?v=2.3.0c';

let ear = null, vad = null, cur = null, chain = Promise.resolve(), waiting = [];
/* 엔진은 메모리를 4GB까지 예약하려 드는데 아이폰은 이를 거절한다(WebKit 255103).
   실제로 쓰는 양은 200MB쯤이라 512MB로 줄이고, 그것도 안 되면 더 줄여 본다 */
const Mem = WebAssembly.Memory;
WebAssembly.Memory = function (o) {
  if (!(o && o.shared && o.maximum > 8192)) return new Mem(o);
  for (const p of [8192, 6144, 4608]) { try { return new Mem(Object.assign({}, o, { maximum: p })); } catch (e) { if (p === 4608) throw e; } }
};
WebAssembly.Memory.prototype = Mem.prototype;
const post = (t, o) => self.postMessage(Object.assign({ t: t }, o));
const queue = f => { chain = chain.then(f).catch(e => { post('fail', { id: cur && cur.id, why: String(e && e.message || e).slice(0, 160) }); cur = null; }); };

async function load(m) {
  const box = await caches.open(m.box), get = async n => {
    const r = await box.match(m.base + n); if (!r) throw new Error('없음 ' + n); return new Uint8Array(await r.arrayBuffer());
  };
  ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false; ort.env.logLevel = 'error';
  ort.env.wasm.wasmBinary = (await get('ort.wasm')).buffer;
  const o = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableMemPattern: false };
  const make = async n => ort.InferenceSession.create(await get(n), o);
  vad = await make('vad.onnx');
  /* 큰 파일은 조각을 바로 한 덩어리에 옮겨 담아 메모리를 아낀다 */
  let big = new Uint8Array(m.enc.reduce((a, x) => a + x[1], 0)), at = 0;
  for (const x of m.enc) { const p = await get(x[0]); if (p.length !== x[1]) throw new Error('깨짐 ' + x[0]); big.set(p, at); at += p.length; }
  const enc = await ort.InferenceSession.create(big, o); big = null;
  const dec = await make('dec.onnx'), join = await make('join.onnx');
  const e = new Ear(ort, { enc: enc, dec: dec, join: join }, new TextDecoder().decode(await get('tokens.txt')));
  e.words(WORDS.concat(m.words || []), 2);
  await e.read(new Float32Array(8000));           /* 첫 계산은 느려서 미리 한 번 */
  ear = e; post('ready');
}
const say = r => ({ text: tidy(r.text), alts: Array.from(new Set((r.alts || [r.text]).map(tidy).filter(Boolean))) });

async function hear(s, x) {
  if (cur !== s) return;
  const ev = await s.gate.push(s.rs.push(x));
  for (const k of ev) {
    if (cur !== s) return;
    if (k === 'start') { s.early = null; post('speech', { id: s.id }); }
    else if (k === 'pause') {              /* 말이 잠깐 멎으면 미리 알아들어 둔다 */
      s.early = null; const r = await ear.read(s.gate.done || s.gate.take()); if (cur !== s) return;
      s.early = say(r); if (s.early.text && s.gate.talk) post('mid', { id: s.id, text: s.early.text, alts: s.early.alts });
    } else if (k === 'more') s.early = null;       /* 이어서 말하면 미리 들은 것은 버린다 */
    else if (k === 'stop') {
      const pcm = s.gate.done; s.gate.done = null;
      const r = s.early || say(await ear.read(pcm)); s.early = null; if (cur !== s) return;
      post('final', { id: s.id, text: r.text, alts: r.alts });
      if (!s.more && r.text) { cur = null; return; }
    }
  }
}
self.onmessage = e => {
  const m = e.data;
  if (m.t === 'load') queue(async () => { try { await load(m); } catch (x) { post('broken', { why: String(x && x.message || x).slice(0, 200) }); } });
  else if (m.t === 'words') queue(() => { if (ear) ear.words(WORDS.concat(m.list || []), 2); });
  else if (m.t === 'begin') {
    /* 여는 동안 들어온 소리도 줄을 서서 기다리므로 첫마디를 놓치지 않는다 */
    const s = { id: m.id, more: m.more, rs: new To16k(m.rate), gate: null, early: null }; waiting[0] = s;
    queue(() => { if (!ear || waiting[0] !== s) return; s.gate = new Gate(ort, vad); cur = s; });
  } else if (m.t === 'pcm') { const s = waiting[0]; if (s && s.id === m.id) queue(() => hear(s, m.x)); }
  else if (m.t === 'drop') { if (waiting[0] && (!m.id || waiting[0].id === m.id)) { waiting[0] = null; cur = null; } }
};

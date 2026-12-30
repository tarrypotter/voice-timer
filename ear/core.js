/* 보이스 타이머 — 앱이 직접 듣는 귀(핵심 계산)
   소리(16kHz) → 멜 특징 80개 → 인코더 → 낱말 조각 찾기(빔 탐색 + 타이머 낱말 가산점).
   브라우저와 Node 어느 쪽에서도 돌고, 바깥으로 아무것도 보내지 않는다. */
const RATE = 16000, WIN = 400, HOP = 160, NFFT = 512, MELS = 80;

/* ── 멜 특징(kaldi 방식: 앞섬 강조 0.97, povey 창, 20~7600Hz) ── */
const windowFn = new Float64Array(WIN);
for (let i = 0; i < WIN; i++) windowFn[i] = Math.pow(0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1)), 0.85);
const mel = f => 1127 * Math.log(1 + f / 700);
const BANKS = (() => {
  const lo = mel(20), hi = mel(RATE / 2 - 400), d = (hi - lo) / (MELS + 1), out = [];
  for (let b = 0; b < MELS; b++) {
    const l = lo + b * d, c = l + d, r = c + d, w = []; let at = -1;
    for (let k = 0; k < NFFT / 2; k++) {
      const m = mel(k * RATE / NFFT);
      if (m > l && m < r) { if (at < 0) at = k; w.push(m <= c ? (m - l) / (c - l) : (r - m) / (r - c)); }
    }
    out.push([at, Float64Array.from(w)]);
  }
  return out;
})();
const COS = new Float64Array(NFFT / 2), SIN = new Float64Array(NFFT / 2), REV = new Uint16Array(NFFT);
for (let i = 0; i < NFFT / 2; i++) { COS[i] = Math.cos(2 * Math.PI * i / NFFT); SIN[i] = -Math.sin(2 * Math.PI * i / NFFT); }
for (let i = 0; i < NFFT; i++) { let r = 0; for (let b = 0; b < 9; b++) r |= ((i >> b) & 1) << (8 - b); REV[i] = r; }
const re = new Float64Array(NFFT), im = new Float64Array(NFFT), fr = new Float64Array(WIN);
function fft() {
  for (let size = 2; size <= NFFT; size <<= 1) {
    const half = size >> 1, step = NFFT / size;
    for (let i = 0; i < NFFT; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
      const a = i + j, b = a + half, tr = re[b] * COS[k] - im[b] * SIN[k], ti = re[b] * SIN[k] + im[b] * COS[k];
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
}
export function fbank(x) {
  const n = x.length, T = Math.floor((n + HOP / 2) / HOP), out = new Float32Array(T * MELS);
  for (let t = 0; t < T; t++) {
    const s = t * HOP + HOP / 2 - WIN / 2; let mean = 0;
    for (let i = 0; i < WIN; i++) {
      let j = s + i; while (j < 0 || j >= n) j = j < 0 ? -j - 1 : 2 * n - 1 - j;
      mean += fr[i] = x[j];
    }
    mean /= WIN;
    for (let i = 0; i < WIN; i++) fr[i] -= mean;
    for (let i = WIN - 1; i > 0; i--) fr[i] -= 0.97 * fr[i - 1];
    fr[0] -= 0.97 * fr[0];
    for (let i = 0; i < NFFT; i++) { const j = REV[i]; re[i] = j < WIN ? fr[j] * windowFn[j] : 0; im[i] = 0; }
    fft();
    for (let b = 0; b < MELS; b++) {
      const at = BANKS[b][0], w = BANKS[b][1]; let e = 0;
      for (let k = 0; k < w.length; k++) { const q = at + k; e += w[k] * (re[q] * re[q] + im[q] * im[q]); }
      out[t * MELS + b] = Math.log(Math.max(e, 1.1920929e-7));
    }
  }
  return { data: out, frames: T };
}

/* ── 낱말 조각(BPE) ── */
export class Pieces {
  constructor(txt) {
    this.list = []; this.id = new Map();
    txt.split('\n').forEach(l => { const p = l.lastIndexOf(' '); if (p < 0) return; const s = l.slice(0, p), n = +l.slice(p + 1); this.list[n] = s; this.id.set(s, n); });
  }
  /* 번호가 작을수록 먼저 붙는 조각이라 합치는 순서로 그대로 쓴다 */
  encode(text) {
    let a = Array.from('▁' + text.trim().replace(/\s+/g, '▁'));
    for (;;) {
      let best = 1e9, at = -1;
      for (let i = 0; i + 1 < a.length; i++) { const n = this.id.get(a[i] + a[i + 1]); if (n !== undefined && n < best) { best = n; at = i; } }
      if (at < 0) break;
      a.splice(at, 2, a[at] + a[at + 1]);
    }
    const ids = a.map(p => this.id.get(p));
    return ids.some(i => i === undefined) ? null : ids;
  }
  decode(ids) { return ids.map(i => this.list[i]).join('').replace(/▁/g, ' ').trim(); }
}

/* ── 타이머 낱말에 가산점을 주는 나무(아호-코라식) ── */
export class Boost {
  constructor(seqs, score) {
    const node = (tok, s) => ({ tok: tok, s: s, sum: 0, end: false, out: 0, next: new Map(), fail: null });
    const root = this.root = node(-1, 0); root.fail = root;
    seqs.forEach(q => {
      let n = root;
      q.forEach(t => { let c = n.next.get(t); if (!c) { c = node(t, score); c.sum = n.sum + score; n.next.set(t, c); } n = c; });
      n.end = true;
    });
    const line = [];
    root.next.forEach(c => { c.fail = root; line.push(c); });
    for (let i = 0; i < line.length; i++) {
      const n = line[i];
      n.next.forEach((c, t) => { let f = n.fail; while (f !== root && !f.next.has(t)) f = f.fail; c.fail = f.next.get(t) || root; line.push(c); });
    }
  }
  /* 낱말을 끝까지 말했으면 점수를 남기고, 도중에 어긋나면 되돌린다 */
  step(n, t) {
    if (n.next.has(t)) { const c = n.next.get(t); return [c.end && !c.next.size ? this.root : c, c.sum - n.sum, ]; }
    const keep = n.end ? n.sum : 0;
    let f = n.fail; while (f !== this.root && !f.next.has(t)) f = f.fail;
    const c = f.next.get(t) || this.root;
    return [c.end && !c.next.size ? this.root : c, keep - n.sum + c.sum];
  }
  finish(n) { return n.end ? 0 : -n.sum; }
}

const lse = (a, b) => a > b ? a + Math.log1p(Math.exp(b - a)) : b + Math.log1p(Math.exp(a - b));

/* ── 알아듣기 ── */
export class Ear {
  /* s: { enc, dec, join, vad } 세션, Tensor, tokens 글 */
  constructor(ort, s, tokens) { this.T = ort.Tensor; this.s = s; this.p = new Pieces(tokens); this.boost = null; this.mem = new Map(); }
  words(list, score) {
    const seqs = []; list.forEach(w => { const q = this.p.encode(w); if (q && q.length) seqs.push(q); });
    this.boost = new Boost(seqs, score || 2);
  }
  async decOut(a, b) {
    const k = a * 5000 + b; let v = this.mem.get(k); if (v) return v;
    const o = await this.s.dec.run({ y: new this.T('int64', BigInt64Array.from([BigInt(a), BigInt(b)]), [1, 2]) });
    v = Float32Array.from(o.decoder_out.data); if (this.mem.size > 4000) this.mem.clear(); this.mem.set(k, v); return v;
  }
  async read(pcm, beam) {
    const B = beam || 5, f = fbank(pcm); if (f.frames < 12) return { text: '', score: 0 };
    const eo = await this.s.enc.run({ x: new this.T('float32', f.data, [1, f.frames, MELS]), x_lens: new this.T('int64', BigInt64Array.from([BigInt(f.frames)]), [1]) });
    const E = eo.encoder_out.data, D = eo.encoder_out.dims[2], N = Number(eo.encoder_out_lens.data[0]);
    let hyps = [{ y: [0, 0], lp: 0, ac: 0, n: this.boost ? this.boost.root : null }];
    for (let t = 0; t < N; t++) {
      const m = hyps.length, ein = new Float32Array(m * D), din = new Float32Array(m * D);
      for (let h = 0; h < m; h++) { ein.set(E.subarray(t * D, t * D + D), h * D); const y = hyps[h].y; din.set(await this.decOut(y[y.length - 2], y[y.length - 1]), h * D); }
      const o = (await this.s.join.run({ encoder_out: new this.T('float32', ein, [m, D]), decoder_out: new this.T('float32', din, [m, D]) })).logit;
      const V = o.dims[1], L = o.data, cand = [];
      for (let h = 0; h < m; h++) {
        const at = h * V; let mx = -1e9; for (let i = 0; i < V; i++) if (L[at + i] > mx) mx = L[at + i];
        let z = 0; for (let i = 0; i < V; i++) z += Math.exp(L[at + i] - mx);
        const lz = mx + Math.log(z);
        /* 이번 순간의 후보: 큰 것 B개 + 가산점 낱말로 이어지는 조각 */
        const top = [];
        for (let i = 0; i < V; i++) { const v = L[at + i]; if (top.length < B || v > top[top.length - 1][0]) { let j = top.length; while (j && top[j - 1][0] < v) j--; top.splice(j, 0, [v, i]); if (top.length > B) top.pop(); } }
        if (hyps[h].n) hyps[h].n.next.forEach((c, i) => { if (L[at + i] - lz > -9 && !top.some(x => x[1] === i)) top.push([L[at + i], i]); });
        top.forEach(x => {
          const a = x[0] - lz, q = hyps[h];
          if (x[1] === 0 || x[1] === 2) cand.push({ y: q.y, lp: q.lp + a, ac: q.ac + a, n: q.n });
          else { const g = q.n ? this.boost.step(q.n, x[1]) : [null, 0]; cand.push({ y: q.y.concat(x[1]), lp: q.lp + a + g[1], ac: q.ac + a, n: g[0] }); }
        });
      }
      const by = new Map();
      cand.sort((a, b) => b.lp - a.lp);
      for (const c of cand) { const k = c.y.join(','), o2 = by.get(k); if (o2) { o2.lp = lse(o2.lp, c.lp); o2.ac = lse(o2.ac, c.ac); } else if (by.size < B * 3) by.set(k, c); }
      hyps = Array.from(by.values()).sort((a, b) => b.lp - a.lp).slice(0, B);
    }
    if (this.boost) hyps.forEach(h => { h.lp += this.boost.finish(h.n); });
    hyps.sort((a, b) => b.lp - a.lp);
    const b = hyps[0];
    return { text: this.p.decode(b.y.slice(2)), score: b.ac / Math.max(1, N), alts: hyps.filter(h => h.lp > b.lp - 3).map(h => this.p.decode(h.y.slice(2))) };
  }
}

/* ── 말소리 찾기: 말이 시작되고 멎는 때를 알려 준다 ── */
export class Gate {
  constructor(ort, sess, o) {
    this.T = ort.Tensor; this.s = sess;
    this.o = Object.assign({ on: 0.5, off: 0.35, pre: 0.35, minSpeech: 0.12, hush: 0.7, max: 9 }, o || {});
    this.reset();
  }
  reset() {
    this.h = new Float32Array(128); this.c = new Float32Array(128); this.rest = new Float32Array(0);
    this.back = []; this.buf = []; this.talk = false; this.hot = 0; this.cold = 0; this.len = 0; this.prob = 0;
  }
  /* 돌려주는 값: 'start' | 'pause' | 'more'(다시 이어 말함) | 'stop' 의 목록 */
  async push(x) {
    const ev = [], a = new Float32Array(this.rest.length + x.length); a.set(this.rest); a.set(x, this.rest.length);
    let p = 0; const o = this.o, W = 512, dt = W / RATE;
    for (; p + W <= a.length; p += W) {
      const w = a.slice(p, p + W);
      const r = await this.s.run({ x: new this.T('float32', w, [1, W]), h: new this.T('float32', this.h, [2, 1, 64]), c: new this.T('float32', this.c, [2, 1, 64]) });
      this.h = Float32Array.from(r.new_h.data); this.c = Float32Array.from(r.new_c.data); this.prob = r.prob.data[0];
      if (!this.talk) {
        this.back.push(w); while (this.back.length * dt > o.pre + this.hot + dt) this.back.shift();
        this.hot = this.prob >= o.on ? this.hot + dt : this.prob < o.off ? 0 : this.hot;
        if (this.hot >= o.minSpeech) { this.talk = true; this.buf = this.back; this.back = []; this.cold = 0; this.hot = 0; ev.push('start'); }
      } else {
        this.buf.push(w);
        const was = this.cold; this.cold = this.prob < o.off ? this.cold + dt : this.prob >= o.on ? 0 : this.cold;
        if (was < 0.3 && this.cold >= 0.3) ev.push('pause'); else if (was >= 0.3 && !this.cold) ev.push('more');
        if (this.cold >= o.hush || this.buf.length * dt >= o.max) { ev.push('stop'); this.done = this.take(); this.talk = false; this.buf = []; this.hot = 0; this.cold = 0; }
      }
    }
    this.rest = a.slice(p); return ev;
  }
  take() { const n = this.buf.length * 512, out = new Float32Array(n + 4800); this.buf.forEach((b, i) => out.set(b, i * 512)); return out; }
}

/* 어떤 표본율이든 16kHz로(이어 받기). 낮은 쪽으로 갈 때는 평균을 내 거른다 */
export class To16k {
  constructor(rate) { this.k = rate / RATE; this.pos = 0; this.tail = new Float32Array(0); this.R = Math.max(1, this.k); this.half = Math.ceil(8 * this.R); }
  push(x) {
    if (this.k === 1) return x;
    const a = new Float32Array(this.tail.length + x.length); a.set(this.tail); a.set(x, this.tail.length);
    const out = [], H = this.half, R = this.R;
    let p = this.pos;
    for (; Math.floor(p) + H + 1 < a.length; p += this.k) {
      const c = Math.floor(p); let s = 0, g = 0;
      for (let j = Math.max(0, c - H + 1); j <= c + H; j++) {
        const d = (j - p) / R, w = Math.abs(d) >= 8 ? 0 : (d === 0 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d)) * (0.5 + 0.5 * Math.cos(Math.PI * d / 8));
        s += a[j] * w; g += w;
      }
      out.push(s / g);
    }
    const cut = Math.max(0, Math.floor(p) - H); this.tail = a.slice(cut); this.pos = p - cut;
    return Float32Array.from(out);
  }
}

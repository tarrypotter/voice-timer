/* 보이스 타이머 — 앱이 직접 듣는 귀(앱 쪽)
   아이폰은 홈 화면 앱에 음성인식을 잘 열어 주지 않는다. 그래서 한국어 인식기를 한 번 내려받아
   휴대폰 안에서 바로 알아듣는다. 목소리는 어디로도 보내지 않는다.
   VTEar.SR 은 브라우저의 SpeechRecognition과 같은 모양이라 나머지 코드는 그대로 쓴다. */
(function (root) {
  const V = '2.3.0', BASE = './ear/m1/', BOX = 'vtear-m1', LS = 'vt.ear.v1';
  const FILES = [['ort.wasm', 14848852], ['enc.0', 17696182], ['enc.1', 17696182], ['enc.2', 17696182], ['enc.3', 17696182], ['dec.onnx', 2844692], ['join.onnx', 2581421], ['vad.onnx', 212860], ['tokens.txt', 60246]];
  const TOTAL = FILES.reduce((a, f) => a + f[1], 0);
  const can = !!(root.Worker && root.caches && root.WebAssembly && root.AudioWorkletNode && root.navigator.mediaDevices && root.navigator.mediaDevices.getUserMedia);
  let mem = { have: false, on: false, trip: 0 }, w = null, up = '', why = '', job = null, live = null, n = 0, words = [];
  try { mem = Object.assign(mem, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) { }
  const keep = () => { try { localStorage.setItem(LS, JSON.stringify(mem)); } catch (e) { } };

  /* ── 내려받기: 조각마다 저장해 두어 끊겨도 이어 받는다 ── */
  function get(tell) {
    if (job) { job.tell = tell || job.tell; return job.p; }
    const stop = new AbortController(), j = job = { tell: tell, stop: stop, done: 0 };
    const show = () => { if (j.tell) j.tell(Math.min(1, j.done / TOTAL), j.done); };
    j.p = (async () => {
      const box = await caches.open(BOX);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
      for (const f of FILES) {
        const url = BASE + f[0], hit = await box.match(url);
        if (hit) { j.done += f[1]; show(); continue; }
        for (let turn = 0; ; turn++) {
          const from = j.done;
          try {
            const r = await fetch(url, { signal: stop.signal, cache: 'no-store' });
            if (!r.ok) throw new Error('받기 ' + r.status);
            const a = new Uint8Array(f[1]); let at = 0;
            if (r.body && r.body.getReader) {
              const rd = r.body.getReader();
              for (;;) { const x = await rd.read(); if (x.done) break; if (at + x.value.length > f[1]) throw new Error('크기'); a.set(x.value, at); at += x.value.length; j.done = from + at; show(); }
            } else { const b = new Uint8Array(await r.arrayBuffer()); if (b.length !== f[1]) throw new Error('크기'); a.set(b); at = b.length; j.done = from + at; show(); }
            if (at !== f[1]) throw new Error('덜 받음');
            await box.put(url, new Response(a, { headers: { 'content-type': 'application/octet-stream' } }));
            break;
          } catch (e) {
            j.done = from;
            if (stop.signal.aborted || turn > 2 || e && e.name === 'QuotaExceededError') throw e;
            await new Promise(r => setTimeout(r, 1200 * (turn + 1)));
          }
        }
      }
      mem.have = true; mem.on = true; keep();
    })();
    const end = () => { if (job === j) job = null; };
    j.p.then(end, end);
    return j.p;
  }
  function cancel() { if (job) job.stop.abort(); }
  /* 휴대폰이 저장 공간을 비웠을 수도 있어 켤 때마다 본다 */
  async function check() {
    if (!mem.have) return false;
    try { const box = await caches.open(BOX), k = await box.keys(); if (FILES.every(f => { const u = new URL(BASE + f[0], location.href).href; return k.some(q => q.url === u); })) return true; } catch (e) { return mem.have; }
    mem.have = false; keep(); return false;
  }
  async function remove() { cancel(); sleep(); mem.have = mem.on = false; keep(); try { await caches.delete(BOX); } catch (e) { } }

  /* ── 일꾼 ── */
  function wake() {
    if (w || !mem.have) return;
    up = 'load'; why = ''; mem.trip++; keep();        /* 여는 도중 앱이 통째로 닫혔는지 다음에 알아본다 */
    try { w = new Worker('./ear/worker.js?v=' + V, { type: 'module' }); } catch (e) { up = 'broken'; why = String(e && e.message); w = null; return; }
    const me = w;
    const bad = t => { if (w !== me) return; mem.trip = 0; keep(); up = 'broken'; why = t; me.terminate(); w = null; if (live) live._fail('ear-broken'); };
    w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); bad(String(e && e.message || '일꾼')); };
    w.onmessage = e => {
      const m = e.data; if (w !== me) return;
      if (m.t === 'ready') { up = 'ready'; mem.trip = 0; keep(); if (live) live._up(); return; }
      if (m.t === 'broken') { bad(m.why); return; }
      if (live && live._id === m.id) live._hear(m);
    };
    w.postMessage({ t: 'load', box: BOX, base: new URL(BASE, location.href).href, enc: FILES.filter(f => /^enc/.test(f[0])), words: words });
  }
  function sleep() { if (live) return; if (w) { w.terminate(); w = null; } up = ''; }
  function setWords(l) { const k = JSON.stringify(l); if (k === JSON.stringify(words)) return; words = l; if (w) w.postMessage({ t: 'words', list: l }); }

  /* ── 마이크 ── */
  const TAP = 'registerProcessor("vt-tap",class extends AudioWorkletProcessor{constructor(){super();this.b=[];this.n=0}process(i){const c=i[0]&&i[0][0];if(c&&c.length){this.b.push(c.slice());this.n+=c.length;if(this.n>=sampleRate*.08){const o=new Float32Array(this.n);let p=0;for(const x of this.b){o.set(x,p);p+=x.length}this.b=[];this.n=0;this.port.postMessage(o,[o.buffer])}}return true}})';
  let mic = null, tapUrl = '';
  async function openMic() {
    if (mic) { clearTimeout(mic.t); if (mic.track.readyState === 'live' && !mic.track.muted && mic.ctx.state === 'running') return mic; closeMic(); }
    /* 마이크를 먼저 열고 나서 소리 길을 만들어야 표본율이 맞는다 */
    const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const m = { st: st, track: st.getAudioTracks()[0], ctx: null, t: 0, on: null };
    try {
      const C = m.ctx = new (root.AudioContext || root.webkitAudioContext)();
      if (C.state !== 'running') C.resume().catch(() => { });
      tapUrl = tapUrl || URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
      await C.audioWorklet.addModule(tapUrl);
      const src = C.createMediaStreamSource(st), tap = new AudioWorkletNode(C, 'vt-tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] }), mute = C.createGain();
      mute.gain.value = 0; src.connect(tap); tap.connect(mute); mute.connect(C.destination);
      tap.port.onmessage = e => { if (m.on) m.on(e.data); };
      C.onstatechange = () => { if (m === mic && C.state !== 'running' && C.state !== 'closed') C.resume().catch(() => { }); };
      m.src = src; m.tap = tap;
    } catch (e) { st.getTracks().forEach(t => t.stop()); if (m.ctx) m.ctx.close().catch(() => { }); throw e; }
    mic = m; return m;
  }
  function closeMic() {
    const m = mic; if (!m) return; mic = null; clearTimeout(m.t); m.on = null;
    try { m.src.disconnect(); m.tap.disconnect(); } catch (e) { }
    m.st.getTracks().forEach(t => t.stop()); m.ctx.onstatechange = null; m.ctx.close().catch(() => { });
    if (api.onclose) api.onclose();
  }
  const ERR = { NotAllowedError: 'not-allowed', SecurityError: 'not-allowed', NotFoundError: 'audio-capture', NotReadableError: 'audio-capture', AbortError: 'audio-capture', OverconstrainedError: 'audio-capture' };

  class SR {
    constructor() { this.continuous = false; this.interimResults = true; this.lang = 'ko-KR'; this._st = 0; this.own = true; }
    _f(k, e) { const f = this['on' + k]; if (f) f.call(this, e || {}); }
    start() {
      if (this._st) throw new Error('이미 듣는 중'); if (live) live.abort();
      this._st = 1; this._id = ++n; this._peak = 0; this._got = 0; live = this;
      if (!w && mem.trip > 1) { mem.trip = 0; keep(); why = '여는 도중 닫힘'; setTimeout(() => this._fail('ear-heavy'), 0); return; }
      wake();
      if (up === 'broken') { setTimeout(() => this._fail('ear-broken'), 0); return; }
      openMic().then(m => {
        if (live !== this) { rest(); return; }
        m.on = x => this._pcm(x, m); w && w.postMessage({ t: 'begin', id: this._id, rate: m.ctx.sampleRate, more: this.continuous });
        this._t = setTimeout(() => { if (this._st === 1) this._fail('audio-capture'); }, 4000);      /* 열렸는데 소리가 안 흐름 */
      }, e => { this._name = e && e.name; this._fail(ERR[e && e.name] || 'audio-capture'); });
    }
    _pcm(x, m) {
      if (live !== this) return;
      let p = 0; for (let i = 0; i < x.length; i += 7) { const a = Math.abs(x[i]); if (a > p) p = a; } if (p > this._peak) this._peak = p;
      this._got += x.length / m.ctx.sampleRate;
      if (this._st === 1) { this._st = 2; clearTimeout(this._t); this._f('start'); this._f('audiostart'); this._idle(); }
      if (this._got > 2.5 && !this._peak) { this._fail('audio-capture'); return; }        /* 완전한 무음 = 마이크가 막힘 */
      if (w) w.postMessage({ t: 'pcm', id: this._id, x: x }, [x.buffer]);
    }
    _idle() { clearTimeout(this._t); if (!this.continuous) this._t = setTimeout(() => { if (live === this) this._fail(up === 'ready' ? 'no-speech' : 'ear-slow'); }, up === 'ready' ? 8000 : 30000); }
    _up() { if (this._st === 2) this._idle(); }
    _hear(m) {
      if (m.t === 'fail') { this._fail('ear-broken'); return; }
      if (m.t === 'speech') { this._idle(); this._f('speechstart'); return; }
      this._idle(); if (!m.text) return;
      const text = api.pick ? api.pick(m.alts && m.alts.length ? m.alts : [m.text]) : m.text; if (!text) return;
      const r = [{ transcript: text, confidence: 1 }]; r.isFinal = m.t === 'final';
      this._f('result', { resultIndex: 0, results: [r] });
      if (r.isFinal && !this.continuous && live === this) this._end();
    }
    _fail(c) { if (live !== this && this._st !== 1) return; why = this._name || why; this._off(); this._f('error', { error: c }); this._f('end'); }
    _end() { this._off(); this._f('end'); }
    _off() { clearTimeout(this._t); this._st = 0; if (w) w.postMessage({ t: 'drop', id: this._id }); if (live === this) { live = null; rest(); } }
    abort() { if (!this._st) return; this._off(); }
    stop() { this.abort(); }
  }
  /* 바로 이어 들을 때를 위해 아주 잠깐만 열어 둔다 */
  function rest() { if (!mic) return; mic.on = null; clearTimeout(mic.t); mic.t = setTimeout(() => { if (!live) closeMic(); }, 350); }

  const api = root.VTEar = {
    can: can, SR: SR, mb: Math.round(TOTAL / 1e6), get: get, cancel: cancel, remove: remove, check: check, wake: wake, sleep: sleep, words: setWords, closeMic: closeMic, pick: null, onclose: null,
    get busy() { return !!job; }, get have() { return can && mem.have; }, get on() { return can && mem.have && mem.on; }, set on(v) { mem.on = !!v; keep(); if (!v) sleep(); },
    get calm() { return !mem.trip; }, get state() { return up; }, get why() { return why; }
  };
})(window);

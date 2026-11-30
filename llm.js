/*! 보이스 타이머 — 자연어 의도 해석(LLM) 어댑터
 *  LLM은 "무슨 명령인지"만 JSON으로 돌려준다. 실행·계산·상태는 index.html의 알고리즘이 한다.
 *  API 키는 코드에 없다. 사용자가 설정 화면에서 넣은 값을 localStorage에만 둔다.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VTLLM = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PROVIDERS = {
    free: { label: '무료 LLM', model: 'openai', keyHint: '' },
    openai: { label: 'OpenAI', model: 'gpt-4o-mini', keyHint: 'sk-...' },
    gemini: { label: 'Gemini', model: 'gemini-2.0-flash', keyHint: 'AIza...' }
  };

  /* 키·가입 없이 브라우저에서 바로 부를 수 있는 무료 OpenAI 호환 엔드포인트 */
  const FREE_URL = 'https://text.pollinations.ai/openai';

  /* 허용 액션 — 이 밖의 값은 unknown으로 떨어뜨린다 */
  const ACTIONS = [
    'start_timer', 'pause_timer', 'resume_timer', 'reset_timer', 'cancel_timer',
    'dismiss_alarm', 'start_stopwatch', 'pause_stopwatch', 'lap_stopwatch', 'reset_stopwatch',
    'cook_start', 'cook_stop',
    'unknown'
  ];

  function stateLine(ctx) {
    const c = ctx || {};
    const bits = [];
    if (c.alarm) bits.push('지금 알람이 울리는 중');
    if (c.timer === 'running') bits.push('타이머가 ' + (c.remaining || '?') + ' 남아서 돌아가는 중');
    else if (c.timer === 'paused') bits.push('타이머가 일시정지 상태');
    if (c.stopwatch === 'running') bits.push('스톱워치가 ' + (c.swElapsed || '?') + '에서 돌아가는 중');
    else if (c.stopwatch === 'paused') bits.push('스톱워치는 멈춰 있음');
    if (c.cook) bits.push('요리 모드(핸즈프리 음성 대기)가 켜져 있음');
    return bits.length ? bits.join(', ') : '아무것도 안 돌아가는 중';
  }

  function systemPrompt(ctx) {
    return [
      '너는 한국어 음성 타이머 앱의 의도 해석기다.',
      '사용자 문장을 읽고 아래 JSON 객체 하나만 출력한다. 설명, 인사, 코드블록 없이 JSON만.',
      '허용 형식:',
      '{"action":"start_timer","seconds":240,"label":"라면"}',
      '{"action":"pause_timer"} {"action":"resume_timer"} {"action":"reset_timer"} {"action":"cancel_timer"}',
      '{"action":"dismiss_alarm"} {"action":"start_stopwatch"} {"action":"pause_stopwatch"}',
      '{"action":"lap_stopwatch"} {"action":"reset_stopwatch"}',
      '{"action":"cook_start"} {"action":"cook_stop"}',
      '{"action":"unknown","reply":"짧은 한국어 안내"}',
      '규칙:',
      '- start_timer의 seconds는 초 단위 정수. 시간·분·초를 모두 초로 환산한다.',
      '- "라면 익을 때쯤", "계란 삶을 때" 처럼 시간을 말하지 않아도 상식적인 조리 시간이면 그 초를 쓴다(라면 4분=240, 계란 반숙 6분=360).',
      '- "조금 있다가", "금방" 처럼 기준이 없는 말은 unknown으로 두고 reply에 몇 분인지 되묻는다.',
      '- 24시간(86400초)을 넘으면 unknown.',
      '- 알람이 울리는 중이면 "알았어/그만/시끄러워/꺼/오케이" 같은 말은 dismiss_alarm이다.',
      '- 타이머를 멈추라는 말은 pause_timer, 이어서 하라는 말은 resume_timer, 없애라는 말은 cancel_timer.',
      '- "요리 끝", "음성 대기 종료", "그만 듣기" 처럼 핸즈프리 요리 모드를 끝내라는 말은 cook_stop.',
      '- "요리 시작", "요리 모드 켜" 처럼 핸즈프리 요리 모드를 시작하라는 말은 cook_start.',
      '- label은 사용자가 부른 음식·작업 이름만 짧게(예: 라면, 파스타, 계란). "이거/그거/좀/거/것" 같은 군더더기는 버린다. 없으면 빈 문자열.',
      '- "파스타 이거 7분 맞춰줘" → {"action":"start_timer","seconds":420,"label":"파스타"}',
      '- 지금 상태: ' + stateLine(ctx),
      '- 확실하지 않으면 unknown.'
    ].join('\n');
  }

  function buildRequest(provider, model, key, text, ctx) {
    const p = (provider === 'gemini' || provider === 'openai' || provider === 'free') ? provider : 'openai';
    const m = (model || '').trim() || PROVIDERS[p].model;
    const prompt = systemPrompt(ctx);
    if (p === 'gemini') {
      return {
        provider: p,
        url: 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(m) +
          ':generateContent?key=' + encodeURIComponent(key || ''),
        headers: { 'Content-Type': 'application/json' },
        body: {
          systemInstruction: { parts: [{ text: prompt }] },
          contents: [{ role: 'user', parts: [{ text: String(text) }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' }
        }
      };
    }
    if (p === 'free') {
      /* Pollinations: 키 없이 CORS로 호출. 모델명은 'openai' 등 공개 모델 슬러그 */
      return {
        provider: p,
        url: FREE_URL,
        headers: { 'Content-Type': 'application/json' },
        body: {
          model: m,
          temperature: 0,
          messages: [
            { role: 'system', content: prompt },
            { role: 'user', content: String(text) }
          ]
        }
      };
    }
    return {
      provider: p,
      url: 'https://api.openai.com/v1/chat/completions',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + (key || '')
      },
      body: {
        model: m,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: prompt },
          { role: 'user', content: String(text) }
        ]
      }
    };
  }

  function extractText(provider, payload) {
    try {
      if (provider === 'gemini') {
        const parts = payload.candidates[0].content.parts;
        return parts.map(p => p.text || '').join('');
      }
      return payload.choices[0].message.content;
    } catch (e) {
      return '';
    }
  }

  /* 코드블록·앞뒤 잡음을 걷어내고 JSON만 파싱 */
  function parseJSON(raw) {
    if (raw == null) return null;
    let s = String(raw).trim();
    s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const a = s.indexOf('{');
    const b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }

  /* LLM JSON → 앱 내부 명령으로 변환 (여기서 실행은 하지 않는다) */
  function toIntent(obj, ctx) {
    const C = ctx || {};
    if (!obj || typeof obj !== 'object') {
      return { kind: 'unknown', source: 'llm', log: 'JSON 없음', say: '다시 한 번 말해 줄래요?' };
    }
    const action = String(obj.action || '').trim();
    if (ACTIONS.indexOf(action) < 0) {
      return { kind: 'unknown', source: 'llm', log: '알 수 없는 액션', say: '무슨 말인지 못 알아들었어요' };
    }
    if (action === 'unknown') {
      return {
        kind: 'unknown', source: 'llm',
        log: 'LLM 판단 불가',
        say: String(obj.reply || '다시 한 번 말해 줄래요?').slice(0, 120)
      };
    }
    if (action === 'start_timer') {
      const sec = Number(obj.seconds);
      if (!isFinite(sec) || sec <= 0 || sec > 86400) {
        return { kind: 'unknown', source: 'llm', log: '시간 값을 못 읽음', say: '몇 분으로 맞출까요?' };
      }
      return {
        kind: 'timer.start', source: 'llm',
        durationMs: Math.round(sec) * 1000,
        label: String(obj.label || '').slice(0, 40),
        log: '타이머 ' + fmtClock(Math.round(sec) * 1000) + (obj.label ? ' · ' + String(obj.label).slice(0, 40) : '') + ' 시작'
      };
    }
    if (action === 'dismiss_alarm') {
      if (!C.alarm) return { kind: 'nothing', source: 'llm', log: '알람이 안 울리는 중', say: '지금은 끌 알람이 없어요' };
      return { kind: 'alarm.dismiss', source: 'llm', log: '알람 끄기', say: '알람을 껐어요' };
    }
    const map = {
      pause_timer: ['timer.pause', '타이머 일시정지', '타이머를 멈췄어요'],
      resume_timer: ['timer.resume', '타이머 재개', '이어서 갈게요'],
      reset_timer: ['timer.reset', '타이머 리셋', '타이머를 처음으로 되돌렸어요'],
      cancel_timer: ['timer.cancel', '타이머 취소', '타이머를 취소했어요'],
      start_stopwatch: ['stopwatch.start', '스톱워치 시작', '스톱워치 시작할게요'],
      pause_stopwatch: ['stopwatch.pause', '스톱워치 정지', '스톱워치 멈췄어요'],
      lap_stopwatch: ['stopwatch.lap', '스톱워치 구간 기록', '구간 기록했어요'],
      reset_stopwatch: ['stopwatch.reset', '스톱워치 초기화', '스톱워치를 초기화했어요'],
      cook_start: ['cook.start', '요리 모드 시작', '요리 모드 시작할게요'],
      cook_stop: ['cook.stop', '요리 모드 끔', '요리 모드를 껐어요']
    };
    const m = map[action];
    if (!m) return { kind: 'unknown', source: 'llm', log: '알 수 없는 액션', say: '무슨 말인지 못 알아들었어요' };
    return { kind: m[0], source: 'llm', log: m[1], say: m[2] };
  }

  function fmtClock(ms) {
    const total = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
    return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  return {
    PROVIDERS: PROVIDERS,
    ACTIONS: ACTIONS,
    systemPrompt: systemPrompt,
    buildRequest: buildRequest,
    extractText: extractText,
    parseJSON: parseJSON,
    toIntent: toIntent
  };
});

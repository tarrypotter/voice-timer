/*! 보이스 타이머 — 한국어 자연어 타이머·스톱워치 명령 파서
 *  LLM 없음. 정규식 + 규칙 + 사칙연산만으로 해석한다.
 *  - 고유어 수: 하나·한·두·세·네·다섯 … 스물·서른·마흔 …
 *  - 한자어 수: 일·이·삼 … 십·백·천 (십오, 삼십, 이백오십)
 *  - 아라비아 숫자: 3, 1.5
 *  - 단위: 시간 · 분 · 초 · 반(30분/30초)
 *  사용: VTNLU.parse("3분 30초 타이머", {timer:'idle'})
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VTNLU = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ── 수 표현 사전 ─────────────────────────────────────────── */
  const SINO = { '영': 0, '공': 0, '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5, '육': 6, '칠': 7, '팔': 8, '구': 9 };
  const SINO_BIG = { '십': 10, '백': 100, '천': 1000 };
  const NAT_ONES = {
    '하나': 1, '한': 1, '둘': 2, '두': 2, '셋': 3, '세': 3, '넷': 4, '네': 4,
    '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9
  };
  const NAT_TENS = {
    '열': 10, '스물': 20, '스무': 20, '서른': 30, '마흔': 40, '쉰': 50,
    '예순': 60, '일흔': 70, '여든': 80, '아흔': 90
  };

  const TOKENS = [];
  Object.keys(SINO).forEach(k => TOKENS.push([k, 'd', SINO[k]]));
  Object.keys(SINO_BIG).forEach(k => TOKENS.push([k, 'u', SINO_BIG[k]]));
  Object.keys(NAT_TENS).forEach(k => TOKENS.push([k, 'T', NAT_TENS[k]]));
  Object.keys(NAT_ONES).forEach(k => TOKENS.push([k, 'o', NAT_ONES[k]]));
  TOKENS.sort((a, b) => b[0].length - a[0].length);

  const UNITS = [['시간', 3600000], ['분', 60000], ['초', 1000]];

  /* 알람을 끄는 말 — 알람이 울릴 때 최우선으로 처리 */
  const DISMISS_WORDS = [
    '알았어', '알았어요', '알았습니다', '알았다', '알겠어', '알겠어요', '알겠습니다',
    '오케이', '오케이요', '오케', '오키', 'ok', 'okay', '응', '응응', '어', '네', '예',
    '확인', '확인했어', '확인했어요', '됐어', '됐습니다',
    '꺼', '꺼줘', '꺼줘요', '껐어', '끄자', '꺼버려', '꺼주세요',
    '그만', '그만해', '멈춰', '멈춰요', '정지', '스톱'
  ];
  const SOFT_STOP = ['멈춰', '멈춰요', '정지', '스톱'];
  const HARD_DISMISS = DISMISS_WORDS.filter(w => !SOFT_STOP.includes(w));

  /* ── 문자열 정규화 ───────────────────────────────────────── */
  function normalize(text) {
    let s = String(text == null ? '' : text).toLowerCase();
    s = s.replace(/[\uFF10-\uFF19]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    s = s.replace(/[^0-9a-z가-힣.]/g, '');
    s = s.replace(/\.(?!\d)/g, '');
    return s;
  }

  function stripPolite(s) {
    return s.replace(/(요|용|욤|주세요|줘|해줘|해|줄래|줄까)$/g, '');
  }

  /* ── 수 읽기 ─────────────────────────────────────────────── */
  /* s[i]부터 수 표현을 읽어 {value, end, src} 를 돌려준다. 없으면 null */
  function readNumber(s, i) {
    const rest = s.slice(i);
    const digit = /^\d+(?:\.\d+)?/.exec(rest);
    if (digit) return { value: parseFloat(digit[0]), end: i + digit[0].length, src: digit[0], kind: 'digit' };

    let j = i, dsum = 0, cur = null, nat = 0, sawNat = false, src = '';
    while (j < s.length && src.length < 12) {
      let hit = null;
      for (const [tok, type, val] of TOKENS) {
        if (s.startsWith(tok, j)) { hit = [tok, type, val]; break; }
      }
      if (!hit) break;
      const [tok, type, val] = hit;
      src += tok; j += tok.length;
      if (type === 'T' || type === 'o') { sawNat = true; nat += val; }
      else if (type === 'd') { cur = (cur === null ? 0 : cur) + val; }
      else { dsum += (cur === null || cur === 0 ? 1 : cur) * val; cur = 0; }
    }
    if (!src) return null;
    const value = sawNat ? nat + dsum + (cur || 0) : dsum + (cur || 0);
    if (!(value > 0)) return null;
    return { value: value, end: j, src: src, kind: sawNat ? 'native' : 'sino' };
  }

  /* 문장에서 기간(ms)을 뽑아낸다. */
  function extractDuration(s) {
    let total = 0, i = 0;
    const parts = [];
    while (i < s.length) {
      const n = readNumber(s, i);
      if (!n) { i++; continue; }
      let found = null;
      for (const [u, ms] of UNITS) {
        if (s.startsWith(u, n.end)) { found = [u, ms]; break; }
      }
      if (!found) { i = n.end; continue; }
      let ms = n.value * found[1];
      let k = n.end + found[0].length;
      if (s.startsWith('반', k)) { ms += found[1] / 2; k += 1; }
      total += ms;
      parts.push({ unit: found[0], value: n.value, ms: ms, src: s.slice(i, k) });
      i = k;
    }
    if (!total && /반시간/.test(s)) total = 30 * 60000;  /* "반 시간" → 30분 */
    return { ms: Math.round(total), parts: parts };
  }

  /* ── 숫자 → 화면/음성 표기 ────────────────────────────────── */
  function fmtClock(ms) {
    const total = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const sec = total % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(sec).padStart(2, '0');
    return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  function fmtKo(ms) {
    let sec = Math.round(ms / 1000);
    const h = Math.floor(sec / 3600); sec -= h * 3600;
    const m = Math.floor(sec / 60); const s = sec - m * 60;
    const out = [];
    if (h) out.push(h + '시간');
    if (m) out.push(m + '분');
    if (s || !out.length) out.push(s + '초');
    return out.join(' ');
  }

  /* ── 문장 분류 ───────────────────────────────────────────── */
  const RE = {
    stopwatchWord: /스톱워치|스탑워치|초시계|스톱와치|스톱워츠/,
    lap: /랩|구간|기록해|기록|찍어|찍자/,
    reset: /초기화|리셋|영으로|0으로|처음부터|새로/,
    swStart: /시작|재생|가자|켜|돌려|출발|스타트|재개|계속/,
    swStop: /정지|멈춰|멈춤|스톱|세워|일시정지|잠깐|중지/,
    timerWord: /타이머|타이머로|카운트|카운트다운|알람|알려|맞춰|맞춰줘|재줘|뒤에|후에|뒤|후|남았|남은|남은시간/,
    cancel: /취소|꺼|끄|그만|중지|해제|없애|지워|삭제|꺼줘|꺼버려/,
    pause: /일시정지|멈춰|멈춤|정지|잠깐|세워|스톱|쉬어/,
    resume: /재개|계속|이어서|이어|다시|다시시작|다시켜|돌려/,
    status: /남았|남은|얼마|언제|상태|몇분|몇초|보여|남은시간/,
    add: /더|추가|늘려|연장|더해/,
    cookStop: /요리끝|요리종료|요리그만|요리모드꺼|요리모드끄|요리모드종료|요리모드해제|요리모드오프|음성대기종료|음성대기꺼|음성대기끄|음성대기해제|음성대기오프|듣기종료|듣기꺼|듣기끄|그만듣|마이크꺼|마이크끄|핸즈프리꺼|핸즈프리끄|핸즈프리종료/,
    cookStart: /요리시작|요리모드시작|요리모드켜|요리모드온|핸즈프리시작|핸즈프리켜|핸즈프리온/,
    help: /도움|뭐할수|사용법|예시|어떻게|기능|뭐가돼|뭐돼/
  };

  function isDismiss(rawNorm) {
    const t = rawNorm;
    if (DISMISS_WORDS.includes(t)) return true;
    const p = stripPolite(t);
    return DISMISS_WORDS.includes(p);
  }
  function isHardDismiss(rawNorm) {
    const t = stripPolite(rawNorm);
    return HARD_DISMISS.some(w => w === t || w === rawNorm);
  }

  function res(kind, extra) {
    return Object.assign({ kind: kind, ok: kind !== 'unknown' && kind !== 'nothing' && kind !== 'empty' }, extra || {});
  }

  /* 깨끗한 본문(스톱워치 낱말 제거) */
  function withoutStopwatchWord(s) {
    return s.replace(/스톱워치|스탑워치|초시계|스톱와치|스톱워츠/g, '');
  }

  /* ── 음식·작업 이름(label) 뽑기 ─────────────────────────── */
  /* "파스타이거7분맞춰줘" → "파스타"  (지시어·군더더기·서술부 제거) */
  const LABEL_STOP = [
    '남은시간', '카운트다운', '스톱워치', '스탑워치', '초시계',
    '타이머로', '타이머', '알람', '알려줘', '알려', '맞춰줘', '맞춰줘서', '맞춰',
    '시작할게', '시작', '재개', '계속', '취소', '멈춰줘', '멈춰', '정지', '그만', '꺼줘',
    '이거', '그거', '저거', '이것', '그것', '한번', '해줘', '해주세요', '주세요', '줘',
    '좀', '쫌', '그냥', '아무거나', '새로', '뒤에', '후에', '남았어', '남았', '남은', '정도', '만큼',
    '동안', '그리고', '다음', '추가', '늘려', '연장', '더해', '이어서', '이어', '다시', '으로',
    '삶아줘', '삶아', '끓여줘', '끓여', '구워줘', '구워', '볶아줘', '볶아', '데쳐줘', '데쳐',
    '식혀줘', '익혀줘', '익혀', '올려줘', '올려', '돌려줘', '돌려', '넣어줘', '넣어'
  ];
  const LABEL_TAIL = /(으로|로|를|을|은|는|이|가|에|서|쯤|정도|만큼|좀|더|요|용)$/;

  function extractLabel(s, parts) {
    let t = String(s || '');
    (parts || []).forEach(p => { if (p.src) t = t.split(p.src).join(''); });
    t = t.replace(/스톱워치|스탑워치|초시계/g, '');
    LABEL_STOP.forEach(w => { t = t.split(w).join(''); });
    t = t.replace(/[0-9.]+/g, '');
    for (let i = 0; i < 2 && t.length > 2; i++) t = t.replace(LABEL_TAIL, '');
    if (!/^[가-힣a-z]{1,8}$/.test(t)) return '';
    if (['더', '좀', '거', '것', '분', '초', '때', '중', '반', '요', '해', '줘', '주', '세', '한', '두', '번', '만', '이', '가'].indexOf(t) >= 0) return '';
    return t;
  }

  function parse(text, ctx) {
    const C = Object.assign({ alarm: false, timer: 'idle', stopwatch: 'idle' }, ctx || {});
    const raw = String(text == null ? '' : text).trim();
    const s = normalize(raw);
    if (!s) return res('empty', { raw: raw });

    /* 1) 알람 울리는 중 — 끄는 말이 최우선 */
    if (C.alarm && isDismiss(s)) {
      return res('alarm.dismiss', { raw: raw, say: '알람을 껐어요', log: '알람 끄기' });
    }

    const dur = extractDuration(s);
    const label = extractLabel(s, dur.parts);
    const timerAlive = C.timer === 'running' || C.timer === 'paused';
    const swAlive = C.stopwatch === 'running' || C.stopwatch === 'paused';

    /* 1-b) 요리 모드(핸즈프리 음성 대기) 켜고 끄기 */
    if (RE.cookStop.test(s)) {
      return res('cook.stop', { raw: raw, say: '요리 모드를 껐어요', log: '요리 모드 끔' });
    }
    if (RE.cookStart.test(s) && !dur.ms) {
      return res('cook.start', { raw: raw, say: '요리 모드 시작할게요', log: '요리 모드 시작' });
    }

    /* 2) 스톱워치 명령 */
    if (RE.stopwatchWord.test(s)) {
      const body = withoutStopwatchWord(s);
      if (RE.lap.test(body)) {
        return res('stopwatch.lap', { raw: raw, say: '구간 기록했어요', log: '스톱워치 구간 기록' });
      }
      if (RE.reset.test(body)) {
        return res('stopwatch.reset', { raw: raw, say: '스톱워치를 초기화했어요', log: '스톱워치 초기화' });
      }
      if (RE.pause.test(body) && !RE.swStart.test(body)) {
        return res('stopwatch.pause', { raw: raw, say: '스톱워치 멈췄어요', log: '스톱워치 정지' });
      }
      if (RE.swStart.test(body) || !body) {
        return res('stopwatch.start', { raw: raw, say: '스톱워치 시작할게요', log: '스톱워치 시작' });
      }
      return res('stopwatch.start', { raw: raw, say: '스톱워치 시작할게요', log: '스톱워치 시작' });
    }

    /* 2-b) '랩'만 말해도 스톱워치가 돌고 있으면 구간 기록 */
    if (C.stopwatch === 'running' && !dur.ms && RE.lap.test(s)) {
      return res('stopwatch.lap', { raw: raw, say: '구간 기록했어요', log: '스톱워치 구간 기록' });
    }

    /* 3) 알람이 울리지 않을 때의 '꺼/멈춰' */
    if (isDismiss(s)) {
      if (isHardDismiss(s) && timerAlive) return res('timer.cancel', { raw: raw, label: label, say: '타이머를 취소했어요', log: '타이머 취소' });
      if (isHardDismiss(s) && swAlive) return res('stopwatch.pause', { raw: raw, say: '스톱워치 멈췄어요', log: '스톱워치 정지' });
      if (timerAlive) return res('timer.pause', { raw: raw, label: label, say: '타이머를 멈췄어요', log: '타이머 일시정지' });
      if (swAlive) return res('stopwatch.pause', { raw: raw, say: '스톱워치 멈췄어요', log: '스톱워치 정지' });
      return res('nothing', { raw: raw, say: '지금은 멈출 게 없어요', log: '진행 중인 타이머 없음' });
    }

    /* 4) 도움말 */
    if (RE.help.test(s) && !dur.ms) {
      return res('help', { raw: raw, say: '3분 타이머, 스톱워치 시작처럼 말해 보세요', log: '도움말' });
    }

    /* 5) 알람 중 시간을 더 말하면 스누즈 */
    if (C.alarm && dur.ms && RE.add.test(s)) {
      return res('alarm.snooze', {
        raw: raw, durationMs: dur.ms, label: label,
        say: fmtKo(dur.ms) + ' 더 있을게요', log: '스누즈 ' + fmtClock(dur.ms)
      });
    }

    /* 6) 타이머 상태 묻기 (기간이 함께 나와도 상태 질문이 우선) */
    if (RE.status.test(s) && !RE.timerWord.test(s) && timerAlive && !dur.ms) {
      return res('timer.status', { raw: raw, say: '', log: '남은 시간 확인' });
    }
    if (dur.ms && RE.status.test(s) && /남았|남은|얼마|언제/.test(s) && !/타이머|알려줘|맞춰/.test(s)) {
      return res('timer.status', { raw: raw, say: '', log: '남은 시간 확인' });
    }

    /* 7) 기간이 있으면 타이머 시작 (또는 남은 시간에 더하기) */
    if (dur.ms) {
      if (timerAlive && RE.add.test(s) && !label) {
        return res('timer.add', {
          raw: raw, durationMs: dur.ms, label: '',
          say: fmtKo(dur.ms) + ' 더했어요', log: '+' + fmtClock(dur.ms)
        });
      }
      if (timerAlive && RE.add.test(s) && label) {
        return res('timer.add', {
          raw: raw, durationMs: dur.ms, label: label,
          say: label + ' ' + fmtKo(dur.ms) + ' 더했어요', log: label + ' +' + fmtClock(dur.ms)
        });
      }
      return res('timer.start', {
        raw: raw, durationMs: dur.ms, label: label,
        say: (label ? label + ' ' : '') + fmtKo(dur.ms) + ' 타이머 시작할게요',
        log: '타이머 ' + fmtClock(dur.ms) + ' 시작' + (label ? ' · ' + label : '')
      });
    }

    /* 8) 타이머 제어 */
    const hasTimerWord = RE.timerWord.test(s);
    if (RE.cancel.test(s) && (hasTimerWord || timerAlive || label)) {
      return res('timer.cancel', { raw: raw, label: label, say: '타이머를 취소했어요', log: '타이머 취소' + (label ? ' · ' + label : '') });
    }
    if (RE.reset.test(s) && (hasTimerWord || timerAlive)) {
      return res('timer.reset', { raw: raw, say: '타이머를 처음으로 되돌렸어요', log: '타이머 리셋' });
    }
    if (RE.pause.test(s) && (hasTimerWord || timerAlive || label)) {
      return res('timer.pause', { raw: raw, label: label, say: label ? label + ' 타이머를 멈췄어요' : '타이머를 멈췄어요', log: '타이머 일시정지' + (label ? ' · ' + label : '') });
    }
    if (RE.resume.test(s) && (hasTimerWord || timerAlive || label)) {
      return res('timer.resume', { raw: raw, label: label, say: '이어서 갈게요', log: '타이머 재개' + (label ? ' · ' + label : '') });
    }
    if (RE.status.test(s) && (hasTimerWord || timerAlive)) {
      return res('timer.status', { raw: raw, say: '', log: '남은 시간 확인' });
    }
    if (hasTimerWord) {
      return res('timer.needDuration', { raw: raw, say: '몇 분으로 맞출까요?', log: '시간이 필요해요' });
    }
    /* 음식 이름만 말했으면 몇 분인지 되물어 본다 */
    if (label) {
      return res('timer.needDuration', {
        raw: raw, label: label,
        say: label + ' 몇 분으로 맞출까요?', log: '시간이 필요해요 · ' + label
      });
    }

    return res('unknown', {
      raw: raw,
      say: '무슨 말인지 못 알아들었어요',
      log: '이해 못 함 · 예: 3분 타이머'
    });
  }

  return {
    parse: parse,
    normalize: normalize,
    extractDuration: extractDuration,
    extractLabel: extractLabel,
    readNumber: readNumber,
    fmtClock: fmtClock,
    fmtKo: fmtKo,
    isDismiss: isDismiss,
    DISMISS_WORDS: DISMISS_WORDS
  };
});

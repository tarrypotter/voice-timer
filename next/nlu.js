/*! 보이스 타이머 — 한국어 자연어 타이머·스톱워치 명령 파서
 *  LLM 없음. 정규식 + 규칙 + 사칙연산만으로 해석한다.
 *  - 고유어 수: 하나·한·두·세·네·다섯 … 스물·서른·마흔 …
 *  - 한자어 수: 일·이·삼 … 십·백·천 (십오, 삼십, 이백오십)
 *  - 아라비아 숫자: 3, 1.5
 *  - 단위: 시간 · 분 · 초 · 반(30분/30초)
 *  - v2: 시각 알람(내일 아침 7시 반, 평일 6시), 되풀이(25분 집중 5분 휴식 4번), 한 문장에 여러 개, 음식 시간표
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
    '일시정지', '깨워줘', '깨워', '남은시간', '카운트다운', '스톱워치', '스탑워치', '초시계',
    '타이머로', '타이머', '알람', '알려줘', '알려', '맞춰줘', '맞춰줘서', '맞춰',
    '시작할게', '시작', '재개', '계속', '취소', '멈춰줘', '멈춰', '정지', '그만', '꺼줘',
    '이거', '그거', '저거', '이것', '그것', '한번', '해줘', '해주세요', '주세요', '줘',
    '좀', '쫌', '그냥', '아무거나', '새로', '뒤에', '후에', '있다가', '남았어', '남았', '남은', '정도', '만큼',
    '동안', '그리고', '다음', '추가', '늘려', '연장', '더해', '이어서', '이어', '다시', '으로',
    '삶아줘', '삶아', '끓여줘', '끓여', '구워줘', '구워', '볶아줘', '볶아', '데쳐줘', '데쳐',
    '식혀줘', '익혀줘', '익혀', '올려줘', '올려', '돌려줘', '돌려', '넣어줘', '넣어'
  ];
  const LABEL_TAIL = /(으로|로|를|을|은|는|이|가|에|서|쯤|정도|만큼|좀|더|요|용)$/;

  function extractLabel(s, parts) {
    let t = String(s || '');
    /* 시간 바로 뒤에 붙는 군말은 이름이 아니다: 3분'만 재'줘, 10분 '뒤' 빨래 */
    (parts || []).forEach(p => { if (p.src) t = t.split(p.src).join('\u0001'); });
    t = t.replace(/\u0001+(?:만|뒤에?|후에?|있다가|이따가|지나면|짜리)?/g, '').replace(/(?:재|불러|말해|울려|틀어)(?:줘|줄래|주라)?$/, '');
    t = t.replace(/스톱워치|스탑워치|초시계/g, '');
    LABEL_STOP.forEach(w => { t = t.split(w).join(''); });
    t = t.replace(/[0-9.]+/g, '');
    for (let i = 0; i < 2 && t.length > 2; i++) t = t.replace(LABEL_TAIL, '');
    if (t.length > 3) t = t.replace(/다?되면$|끝나면$/, '');
    if (!/^[가-힣a-z]{1,8}$/.test(t)) return '';
    if (['더', '좀', '거', '뒤', '후', '것', '분', '초', '때', '중', '반', '요', '해', '줘', '주', '세', '한', '두', '번', '만', '이', '가'].indexOf(t) >= 0) return '';
    return t;
  }

  function parseCore(text, ctx) {
    const C = Object.assign({ alarm: false, timer: 'idle', stopwatch: 'idle' }, ctx || {});
    const raw = String(text == null ? '' : text).trim();
    const s = normalize(raw);
    if (!s) return res('empty', { raw: raw });

    /* 1) 알람 울리는 중 — 끄는 말이 최우선 */
    if (C.alarm && isDismiss(s)) {
      return res('alarm.dismiss', { raw: raw, say: '알람을 껐어요', log: '알람 끄기' });
    }

    const dur = extractDuration(s);
    const label = extractLabel(s.replace(/반시간/g, ''), dur.parts);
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
      return res('timer.reset', { raw: raw, say: '타이머를 모두 지웠어요', log: '타이머 모두 지움' });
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

  /* ── v2: 시각 알람 · 이어 가는 루틴 · 한 문장에 여러 개 · 음식 시간표 ── */
  const DAY = { '일': 0, '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6 };
  /* 많이 하는 요리의 보통 시간(분). 직접 맞춘 시간이 있으면 그쪽을 먼저 쓴다 */
  const FOOD = {
    '컵라면': 3, '라면': 4, '짜파게티': 5, '너구리': 5, '불닭볶음면': 5, '불닭': 5, '떡국': 10, '미역국': 20, '된장찌개': 15, '김치찌개': 20, '카레': 20, '계란프라이': 3, '달걀프라이': 3, '닭가슴살': 15, '수육': 50, '짜장라면': 5, '비빔면': 3, '우동': 4, '소면': 3, '국수': 3, '칼국수': 6, '파스타': 8, '스파게티': 8,
    '계란반숙': 6, '반숙계란': 6, '반숙': 6, '계란완숙': 10, '완숙계란': 10, '완숙': 10, '삶은계란': 9, '계란': 8, '달걀': 8, '계란찜': 12,
    '만두': 8, '물만두': 4, '군만두': 8, '찐만두': 12, '떡볶이': 8, '어묵탕': 10, '냉동밥': 3, '햇반': 2, '즉석밥': 2, '뜸들이기': 10, '뜸': 10, '냄비밥': 15,
    '고구마': 40, '감자': 25, '옥수수': 20, '브로콜리': 2, '시금치': 1, '콩나물': 5, '두부': 5, '냉동피자': 12, '피자': 12, '치킨너겟': 10, '감자튀김': 15,
    '스테이크': 8, '삼겹살': 15, '커피': 4, '드립커피': 3, '녹차': 2, '홍차': 3, '차': 3, '양치': 3, '양치질': 3, '낮잠': 20, '마스크팩': 15, '팩': 15
  };
  const FOOD_KEYS = Object.keys(FOOD).sort((a, b) => b.length - a.length);
  const ROUTINES = {
    '뽀모도로': 'pomo', '포모도로': 'pomo', '타바타': 'tabata', '스트레칭': 'stretch', '478호흡': 'breath', '사칠팔호흡': 'breath', '호흡': 'breath', '심호흡': 'breath',
    '양치': 'brush', '양치질': 'brush'
  };

  /* "내일 아침 7시 반", "평일 6시 40분", "정오" → {h, m, days, add, vague} */
  function extractClock(s) {
    let body = s, h = null, m = 0, at = -1, end = -1, src = '';
    const noon = /정오|자정/.exec(body);
    if (noon) { h = noon[0] === '정오' ? 12 : 0; at = noon.index; end = at + 2; }
    else {
      const colon = /(\d{1,2})[:.](\d{2})(?!\d)/.exec(body);
      for (let i = 0; i < body.length && h === null; i++) {
        const n = readNumber(body, i);
        if (!n) continue;
        const rest = body.slice(n.end);
        if (/^시(?!간|정지|작)/.test(rest) && n.value <= 24 && n.value % 1 === 0) {
          h = n.value; at = i; end = n.end + 1;
          if (body[end] === '반') { m = 30; end++; }
          else { const q = readNumber(body, end); if (q && q.value < 60 && body.startsWith('분', q.end)) { m = q.value; end = q.end + 1; } }
        }
        i = Math.max(i, n.end - 1);
      }
      if (h === null && colon && +colon[1] < 25 && +colon[2] < 60) { h = +colon[1]; m = +colon[2]; at = colon.index; end = at + colon[0].length; }
    }
    if (h === null) return null;
    let head = body.slice(0, at), days = [], add = -1, cut = at;
    const take = re => { const q = re.exec(head); if (q) { head = head.slice(0, q.index) + head.slice(q.index + q[0].length); return q; } return null; };
    const half = take(/(오전|새벽|아침|오후|저녁|한밤|밤|낮|점심)/);
    if (take(/매일|날마다|맨날/)) days = [0, 1, 2, 3, 4, 5, 6];
    else if (take(/평일|주중/)) days = [1, 2, 3, 4, 5];
    else if (take(/주말/)) days = [0, 6];
    else {
      const wk = take(/(매주)?((?:[월화수목금토일]요일)+|(?!금일)[월화수목금토일]{2,7})/) || take(/(매주)([월화수목금토일]+)/);
      if (wk) {
        const list = wk[2].replace(/요일/g, '').split('').map(c => DAY[c]).filter((v, i, a) => a.indexOf(v) === i).sort();
        if (wk[1] || list.length > 1) days = list; else add = 'dow' + list[0];
      }
    }
    if (!days.length && add === -1) { const d = take(/오늘|내일모레|모레|글피|내일/); if (d) add = { '오늘': 0, '내일': 1, '모레': 2, '내일모레': 2, '글피': 3 }[d[0]]; }
    let vague = false;
    if (half) {
      const w = half[1];
      if (/오후|저녁|낮|점심/.test(w) && h < 12 && !(w === '낮' && h >= 10)) h += 12;
      else if (/밤/.test(w)) { if (h === 12) h = 0; else if (h >= 6 && h < 12) h += 12; }
      else if (/오전|새벽|아침/.test(w) && h === 12) h = 0;
    } else vague = h >= 1 && h <= 12 && !noon;
    if (h === 24) h = 0;
    return { h: h, m: m, days: days, add: add, vague: vague, rest: head + body.slice(end), tail: body.slice(end) };
  }
  /* 다음에 울릴 때(밀리초). 오전·오후를 안 말하면 가까운 쪽, 깨우는 말이면 오전 */
  function nextAt(c, now, wake) {
    const base = new Date(now);
    const on = (h, add) => { const d = new Date(base); d.setHours(h, c.m, 0, 0); d.setDate(d.getDate() + add); return d.getTime(); };
    let hs = [c.h];
    if (c.vague && !c.fixed) { const h12 = c.h % 12; hs = wake ? [h12 >= 4 ? h12 : c.h] : (c.days.length ? [h12 >= 5 || h12 === 0 && false ? h12 : h12 + 12] : [h12, h12 + 12]); }
    let best = Infinity, bh = hs[0];
    hs.forEach(h => {
      for (let a = 0; a < 8; a++) {
        const t = on(h, a), dow = new Date(t).getDay();
        if (t <= now) continue;
        if (c.days.length && c.days.indexOf(dow) < 0) continue;
        if (typeof c.add === 'string' && dow !== +c.add.slice(3)) continue;
        if (typeof c.add === 'number' && c.add > 0 && a !== c.add) continue;
        /* '내일 7시'처럼 날만 말하면 생활 시간대로: 1~5시는 오후, 6~11시는 오전 */
        if (hs.length > 1 && (c.add > 0 || typeof c.add === 'string')) { const h12 = c.h % 12, want = h12 >= 6 ? h12 : h12 + 12; if (h !== want) continue; }
        if (t < best) { best = t; bh = h; }
        break;
      }
    });
    return best === Infinity ? null : { at: best, h: bh };
  }
  const DAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];
  function daysText(days) {
    const k = (days || []).slice().sort().join('');
    return !k ? '' : k === '0123456' ? '매일' : k === '12345' ? '평일' : k === '06' ? '주말' : '매주 ' + [1, 2, 3, 4, 5, 6, 0].filter(d => days.indexOf(d) >= 0).map(d => DAYS_KO[d]).join('·');
  }
  function hourText(h, m) { if (h === 0 && !m) return '자정'; return (h < 12 ? '오전 ' : '오후 ') + (h % 12 || 12) + '시' + (m ? ' ' + (m === 30 ? '반' : m + '분') : ''); }
  function whenText(at, now) {
    const a = new Date(at), b = new Date(now), d = Math.round((new Date(a).setHours(0, 0, 0, 0) - new Date(b).setHours(0, 0, 0, 0)) / 864e5);
    if (d === 1 && !a.getHours() && !a.getMinutes()) return '오늘 자정';
    return (d === 0 ? '오늘 ' : d === 1 ? '내일 ' : d === 2 ? '모레 ' : DAYS_KO[a.getDay()] + '요일 ') + hourText(a.getHours(), a.getMinutes());
  }
  function clockLabel(rest) {
    const t = rest.replace(/알람(?:을|좀)?|알려줘?|깨워줘?|일어나게|맞춰줘?|울려줘?|해줘|설정|추가|예약|까지|부터|타이머|시작|에(?=$|[가-힣])|으로|로$|좀|줘|요$/g, ' ').trim().split(/\s+/).filter(Boolean).pop() || '';
    const x = t.replace(LABEL_TAIL, '');
    return /^[가-힣a-z]{2,10}$/.test(x) && !/^(시간|오늘|내일|매일|평일|주말|그때|이때|맞게)$/.test(x) ? x : '';
  }
  /* 기간을 말한 순서대로 묶는다. "1시간 30분"은 한 묶음, "4분 … 6분"은 두 묶음 */
  function groupDurations(s) {
    const out = []; let i = 0, last = null;
    while (i < s.length) {
      const n = readNumber(s, i);
      if (!n) { i++; continue; }
      const u = UNITS.find(x => s.startsWith(x[0], n.end));
      if (!u) { i = n.end; continue; }
      let ms = n.value * u[1], k = n.end + u[0].length;
      if (s[k] === '반') { ms += u[1] / 2; k++; }
      if (last && last.unit > u[1] && last.end === i) { last.ms += ms; last.end = k; last.unit = u[1]; }
      else { last = { ms: ms, start: i, end: k, unit: u[1] }; out.push(last); }
      i = k;
    }
    return out;
  }
  function countOf(s) {
    const m = /(번|세트|회|라운드|바퀴|사이클)/.exec(s); if (!m) return 0;
    for (let i = Math.max(0, m.index - 4); i < m.index; i++) { const n = readNumber(s, i); if (n && n.end === m.index) return Math.min(99, Math.round(n.value)); }
    return 0;
  }
  const WORK = /집중|공부|일하|업무|운동|뛰|달리|플랭크|스쿼트|전력|빠르게|독서|연습|발표/, REST = /휴식|쉬|걷|천천히|회복/;
  function stepName(t, i) {
    const w = /집중|공부|업무|운동|달리기|달리|뛰기|플랭크|스쿼트|독서|연습|발표|휴식|걷기|회복/.exec(t);
    if (w) return w[0] === '달리' ? '달리기' : w[0];
    if (/뛰/.test(t)) return '뛰기'; if (/걷/.test(t)) return '걷기'; if (/쉬/.test(t)) return '휴식'; if (/일하/.test(t)) return '집중';
    return i % 2 ? '휴식' : '운동';
  }
  function foodIn(s, user) {
    const mine = Object.keys(user || {}).map(k => [normalize(k), k]).filter(k => k[0].length > 1).sort((a, b) => b[0].length - a[0].length).find(k => s.indexOf(k[0]) >= 0);
    const key = FOOD_KEYS.find(k => k.length > 1 && s.indexOf(k) >= 0) || (/^(뜸|팩|차)(?!트)/.exec(s) || [])[1];
    if (mine && (!key || mine[0].length >= key.length)) return { name: mine[1], ms: user[mine[1]], mine: true };
    return key ? { name: key, ms: FOOD[key] * 60000 } : null;
  }

  /* 도는 타이머를 가리키는 말이면 그 타이머의 이름을 그대로 쓰고, 군말만 남았으면 비운다 */
  function tidy(r, text, C) {
    if (!/^timer\.(?:pause|resume|cancel|add|status|warn)$|^alarm\.snooze$/.test(r.kind)) return r;
    const s = normalize(text), who = named(s, C), old = r.label || '';
    let l = who;
    if (!who && old) l = normalize(old).replace(/꺼|끄|그만|잠깐만?|잠시만?|전부|모두|처음부터|응|알았어|알겠어|이제|지금|제발|빨리|만더|더잘게?|더자?|자자?|잘게|있을게|하던거|아까|방금|그거|거$|^다$/g, '').replace(/^만|만$/g, '');
    if (l.length < 2 && l !== who) l = '';
    if (l !== old) { ['say', 'log'].forEach(k => { if (r[k] && old) r[k] = r[k].split(old + ' ').join(l ? l + ' ' : '').split(' · ' + old).join(l ? ' · ' + l : ''); }); r.label = l; }
    return r;
  }

  /* 이름은 붙여 읽지만 보여 줄 때는 말한 그대로 띄운다: 물마시기 → 물 마시기 */
  function parse(text, ctx) {
    const r = tidy(parseSpaced(text, ctx), text, ctx || {}), raw = String(text == null ? '' : text);
    if (!/\s/.test(raw)) return r;
    const back = l => {
      if (!l || l.length < 2) return l;
      const m = new RegExp(l.split('').map(c => c.replace(/[^0-9a-z가-힣]/g, '\\$&')).join('\\s*'), 'i').exec(raw);
      return m ? m[0].replace(/\s+/g, ' ') : l;
    };
    const swap = (o, k) => { const a = o[k], b = back(a); if (a === b) return; o[k] = b; ['say', 'log'].forEach(x => { if (r[x]) r[x] = r[x].split(a).join(b); }); };
    if (r.label) swap(r, 'label');
    (r.items || []).forEach(i => swap(i, 'label'));
    if (r.kind === 'routine.custom') r.steps.forEach(i => swap(i, 'n'));
    if (r.kind === 'timer.start' && /[가-힣]{2,} ?(?:빼|널|꺼내)$/.test(r.label)) { const a = r.label; r.label = a + '기'; ['say', 'log'].forEach(k => { if (r[k]) r[k] = r[k].split(a).join(r.label); }); }   /* 빨래 빼줘 → 빨래 빼기 */
    return r;
  }

  /* 도는 타이머 가운데 문장에 이름이 나온 것. 가장 긴 이름을 고른다 */
  function named(s, C) {
    return (C.timers || []).map(t => t.label || '').filter(l => l && s.indexOf(normalize(l)) >= 0).sort((a, b) => b.length - a.length)[0] || '';
  }
  const NTH = [/첫(?:번)?째|1번째|일번째/, /두번째|둘째|2번째/, /세번째|셋째|3번째/, /네번째|넷째|4번째/, /다섯번?째|5번째/, /여섯번?째|6번째/];
  /* v2.2: 줄이기, 바꾸기, 처음부터, 전부 멈추기, 몇 번째, 방금 것 다시, 화면 명령 */
  function extra(s, raw, C) {
    const alive = C.timer === 'running' || C.timer === 'paused', who = named(s, C), dur = extractDuration(s), ko = dur.ms ? fmtKo(dur.ms) : '', pre = who ? who + ' ' : '';
    const R = (k, o) => res(k, Object.assign({ raw: raw, label: who, say: '', log: '' }, o));
    if (/^(?:취소한거|방금(?:그)?거|방금취소한거|지운거)?(?:되돌려|되살려|살려|취소취소|원래대로|복구)/.test(s)) return R('undo', { log: '되돌리기' });
    if (alive && !/알람|마다/.test(s)) {
      if (/뭐(?:가|를)?(?:돌아가|돌고|재고)/.test(s)) return R('timer.status', { log: '남은 시간 확인' });
      if (dur.ms && /(?:분|초|시간|반)(?:만|씩|을|정도)?(?:빼|줄여|줄이|덜어|당겨)/.test(s)) return R('timer.sub', { durationMs: dur.ms, say: pre + ko + ' 줄였어요', log: pre + '-' + fmtClock(dur.ms) });
      if (dur.ms && /(?:분|초|시간|반)(?:으로|로)?(?:바꿔|바꾸|변경|고쳐|수정)/.test(s)) return R('timer.set', { durationMs: dur.ms, say: pre + ko + '으로 바꿨어요', log: pre + fmtClock(dur.ms) + '으로 바꿈' });
      const nm = /(?:이름(?:을|은)?)(.{1,10}?)(?:으로|로)(?:바꿔|바꾸|변경|해|고쳐)/.exec(s) || /(?:이름)(.{1,10}?)(?:이라고|라고)(?:해|바꿔|불러)/.exec(s);
      if (nm) return R('timer.rename', { name: nm[1], say: nm[1] + ' 타이머로 부를게요', log: '이름 · ' + nm[1] });
      const all = /^(?:타이머)?(?:다|모두|전부|싹)(?!되|른|음|시)/.test(s);
      if (!C.alarm && !dur.ms && all && RE.pause.test(s)) return R('timer.pauseAll', { say: '모두 멈췄어요', log: '모두 일시정지' });
      if (!dur.ms && all && RE.resume.test(s)) return R('timer.resumeAll', { say: '모두 이어갈게요', log: '모두 재개' });
      const stopped = (C.timers || []).some(t => t.status === 'paused' && (!who || t.label === who));
      if (!C.alarm && !dur.ms && (/처음부터|처음으로/.test(s) || /다시(?:시작|해|맞춰|켜|$)/.test(s) && !/아까|방금|지난|그거/.test(s) && !stopped && (who || /^(?:타이머)?다시/.test(s)))) return R('timer.restart', { say: pre + '처음부터 다시 시작할게요', log: pre + '처음부터 다시' });
      const nth = NTH.findIndex(x => x.test(s)), edge = /(?:제일|가장)(?:짧|빨리|먼저)|먼저끝나/.test(s) ? 'min' : /(?:제일|가장)(?:긴|길|늦)/.test(s) ? 'max' : '';
      if ((nth >= 0 || edge) && !dur.ms) {
        const k = RE.cancel.test(s) ? 'timer.cancel' : RE.pause.test(s) ? 'timer.pause' : RE.resume.test(s) ? 'timer.resume' : RE.status.test(s) ? 'timer.status' : '';
        if (k) return R(k, { nth: nth, edge: edge, log: { 'timer.cancel': '타이머 취소', 'timer.pause': '타이머 일시정지', 'timer.resume': '타이머 재개', 'timer.status': '남은 시간 확인' }[k] });
      }
    }
    if (dur.ms || extractClock(s)) return null;
    if (/(?:아까|방금|지난번|이전|마지막).{0,6}(?:다시|또|한번더|그대로)|^(?:한번더|또해줘|똑같이|같은걸로)/.test(s)) return R('timer.repeat', { log: '방금 것 다시' });
    if (C.alarm) return null;
    if (/^랩(?:타임)?$|^구간(?:기록)?$/.test(s)) return R('stopwatch.lap', { say: '구간 기록했어요', log: '스톱워치 구간 기록' });
    if (/음소거|(?:소리|음성|목소리|말)(?:은|을|좀)?(?:꺼|끄|줄여)|말하지마|조용히/.test(s)) return R('ui.voice', { on: false, log: '음성 피드백 끔' });
    if (/(?:소리|음성|목소리)(?:은|을|좀|다시)?(?:켜|틀)|말로알려/.test(s)) return R('ui.voice', { on: true, say: '이제 말로도 알려 드릴게요', log: '음성 피드백 켬' });
    if (/(?:화면|테마|배경).{0,3}밝|밝은(?:화면|테마|모드)|밝게|라이트모드/.test(s)) return R('ui.theme', { theme: 'light', log: '밝은 화면' });
    if (/(?:화면|테마|배경).{0,3}(?:어둡|어두|검)|어두운(?:화면|테마|모드)|어둡게|다크모드/.test(s)) return R('ui.theme', { theme: 'dark', log: '어두운 화면' });
    if (/탁상시계|시계(?:모드|화면|보여|켜|틀)/.test(s) && !/초시계/.test(s)) return R('ui.desk', { log: '탁상시계' });
    if (/(?:기록|통계)(?:은|을|좀|화면)?(?:보여|열어|볼래|보자|확인)|^(?:기록|통계)$/.test(s) && C.stopwatch !== 'running') return R('ui.log', { log: '기록' });
    if (/^설정(?:창|화면)?(?:을|좀)?(?:열|보여|켜|$)/.test(s)) return R('ui.settings', { log: '설정' });
    if (/^(?:도와|도움)/.test(s)) return res('help', { raw: raw, say: '라면 4분, 내일 7시에 깨워줘처럼 말해 보세요', log: '도움말' });
    if (/^(?:정말|진짜)?(?:고마워|고맙|감사|땡큐|잘했|수고)/.test(s)) return R('chat', { say: '천만에요', log: '천만에요' });
    if (/^(?:안녕|하이|헬로|반가)/.test(s)) return R('chat', { say: '안녕하세요. 무엇을 재 드릴까요?', log: '안녕하세요' });
    return null;
  }

  function parseSpaced(text, ctx) {
    const C = Object.assign({ alarm: false, timer: 'idle', stopwatch: 'idle', now: Date.now(), clocks: 0, food: {} }, ctx || {});
    const raw = String(text == null ? '' : text).trim(), s = normalize(raw.replace(/(\d)\s*:\s*(\d)/g, '$1.$2'));
    const core = () => parseCore(text, ctx);
    if (!s || C.alarm && isDismiss(s) || RE.cookStop.test(s) || RE.cookStart.test(s) || RE.stopwatchWord.test(s)) return core();

    const more = extra(s, raw, C);
    if (more) return more;

    /* 전부 취소 */
    if ((C.timer === 'running' || C.timer === 'paused') && RE.cancel.test(s) && /^(?:타이머)?(?:싹)?(?:다|모두|전부|싹)(?!되|른|시)/.test(s) && !/알람/.test(s)) return res('timer.reset', { raw: raw, say: '타이머를 모두 취소했어요', log: '타이머 모두 취소' });

    /* 지금 몇 시, 며칠 */
    if (/(?:지금|현재)?몇시(?:야|지|에요|예요|니|인가|$|알려|인지)/.test(s) && !/알람|깨/.test(s)) return res('now.time', { raw: raw, log: '지금 시각' });
    if (/(?:오늘)?(?:며칠|몇일|무슨요일)/.test(s)) return res('now.date', { raw: raw, log: '오늘 날짜' });

    /* 이름 있는 루틴 */
    const dur = extractDuration(s), rk = Object.keys(ROUTINES).find(k => s.indexOf(k) >= 0);
    if (rk && !RE.cancel.test(s) && !RE.pause.test(s) && !(dur.ms && !/뽀모|포모|타바타/.test(rk)) && !(ROUTINES[rk] === 'brush' && C.food && C.food[rk])) {
      return res('routine.start', { raw: raw, preset: ROUTINES[rk], loops: countOf(s), say: '', log: '루틴 시작' });
    }
    const groups = groupDurations(s);
    /* 쉬었다 하기를 되풀이: "25분 집중 5분 휴식 4번" */
    if (groups.length >= 2 && (countOf(s) || WORK.test(s) && REST.test(s))) {
      const first = s.slice(0, groups[0].start), named = WORK.test(first) || REST.test(first);
      const steps = groups.map((g, i) => ({ n: stepName(named ? s.slice(i ? groups[i - 1].end : 0, g.start) : s.slice(g.end, i + 1 < groups.length ? groups[i + 1].start : s.length), i), ms: g.ms }));
      return res('routine.custom', { raw: raw, steps: steps, loops: countOf(s) || 1, say: '', log: '루틴 시작' });
    }
    if (groups.length === 1 && /마다/.test(s)) {
      const lab = extractLabel(s.replace(/마다|한번씩|한번|씩/g, ''), [{ src: s.slice(groups[0].start, groups[0].end) }]).replace(/번$/, '');
      return res('routine.custom', { raw: raw, steps: [{ n: lab || '알림', ms: groups[0].ms }], loops: countOf(s) || 12, every: true, say: '', log: fmtKo(groups[0].ms) + '마다 알림' });
    }

    /* 시각: "7시에 깨워줘", "3시까지", "7시 알람 꺼" */
    const c = extractClock(s);
    if (/알람/.test(s) && /다꺼|모두|전부|다지워|다취소|싹/.test(s) && C.clocks) return res('clock.clear', { raw: raw, say: '알람을 모두 껐어요', log: '알람 모두 끔' });
    if (c) {
      const wake = /깨워|일어나|기상/.test(s), hit = nextAt(c, C.now, wake);
      if (hit) {
        if (/까지/.test(c.tail) && /얼마|남았|남은/.test(s)) return res('now.until', { raw: raw, at: hit.at, log: whenText(hit.at, C.now) + '까지' });
        if (/까지/.test(c.tail)) {
          const lab = clockLabel(c.rest);
          return res('timer.start', { raw: raw, durationMs: hit.at - C.now, label: lab, say: whenText(hit.at, C.now) + '까지 재 드릴게요', log: whenText(hit.at, C.now) + '까지' + (lab ? ' · ' + lab : '') });
        }
        if (RE.cancel.test(c.tail) || /알람(?:을)?(?:꺼|끄|지워|취소|삭제|해제)/.test(s)) return res('clock.remove', { raw: raw, h: c.h, m: c.m, vague: c.vague, say: '', log: '알람 끄기' });
        const lab = wake && !/일정|약/.test(s) ? (clockLabel(c.rest.replace(/깨워.*|일어나.*|기상.*/, '')) || '') : clockLabel(c.rest);
        return res('clock.set', { raw: raw, h: hit.h, m: c.m, days: c.days, at: hit.at, label: lab, say: (c.days.length ? daysText(c.days) + ' ' + hourText(hit.h, c.m) : whenText(hit.at, C.now)) + '에 울릴게요', log: '알람 ' + (c.days.length ? daysText(c.days) + ' ' + hourText(hit.h, c.m) : whenText(hit.at, C.now)) + (lab ? ' · ' + lab : '') });
      }
    }
    if (/알람/.test(s) && /언제|몇개|목록|뭐|있어|보여/.test(s)) return res('clock.list', { raw: raw, log: '알람 확인' });

    const alive = C.timer === 'running' || C.timer === 'paused';
    /* 남은 시간 예고: "1분 남으면 말해줘" */
    if (groups.length === 1 && /남으면|남았을때|남을때|전에(?:도)?(?:말|알)/.test(s) && alive) return res('timer.warn', { raw: raw, durationMs: groups[0].ms, label: extractLabel(s.replace(/남으면.*|남았을때.*|남을때.*|전에.*/, ''), [{ src: s.slice(groups[0].start, groups[0].end) }]), say: fmtKo(groups[0].ms) + ' 남으면 말할게요', log: fmtKo(groups[0].ms) + ' 전에 알림' });

    /* 한 문장에 여러 개: "라면 4분이랑 계란 6분" */
    if (groups.length >= 2 && !RE.add.test(s.replace(/그리고/g, ''))) {
      const clean = t => extractLabel(t.replace(/^(?:이랑|랑|하고|그리고|이고|이고요|와|과|짜리)/, '').replace(/(?:이랑|랑|하고|그리고|와|과)$/, ''), []);
      const lead = clean(s.slice(0, groups[0].start));
      const items = groups.map((g, i) => ({ ms: g.ms, label: lead ? clean(s.slice(i ? groups[i - 1].end : 0, g.start)) : clean(s.slice(g.end, i + 1 < groups.length ? groups[i + 1].start : s.length)) }));
      return res('timer.multi', { raw: raw, items: items, say: items.map(i => (i.label ? i.label + ' ' : '') + fmtKo(i.ms)).join(', ') + ' 시작할게요', log: items.length + '개 시작' });
    }
    /* 시간을 안 말한 음식은 시간표에서 */
    if (!dur.ms && !RE.cancel.test(s) && !RE.pause.test(s) && !/취소|남았|남은|얼마|추가|더해|이어서|재개/.test(s)) {
      const many = raw.split(/이랑|랑|하고|그리고|과\s|와\s|,/).map(x => foodIn(normalize(x), C.food)).filter((x, i, a) => x && a.findIndex(y => y && y.name === x.name) === i);
      if (many.length > 1) return res('timer.multi', { raw: raw, items: many.map(x => ({ ms: x.ms, label: x.name, guess: true })), say: many.map(x => x.name + ' ' + fmtKo(x.ms)).join(', ') + '으로 맞췄어요', log: many.map(x => x.name + ' ' + fmtKo(x.ms)).join(', ') });
      const f = foodIn(s, C.food);
      if (f && !(alive && (C.timers || []).some(t => normalize(t.label) === normalize(f.name)))) return res('timer.start', { raw: raw, durationMs: f.ms, label: f.name, guess: true, say: f.name + ' ' + fmtKo(f.ms) + '으로 맞췄어요', log: f.name + ' ' + fmtKo(f.ms) + (f.mine ? ' · 지난번 시간' : '') });
    }
    return core();
  }

  return {
    parse: parse,
    normalize: normalize,
    extractDuration: extractDuration,
    extractLabel: extractLabel,
    readNumber: readNumber,
    fmtClock: fmtClock,
    fmtKo: fmtKo,
    extractClock: extractClock,
    nextAt: nextAt,
    daysText: daysText,
    hourText: hourText,
    whenText: whenText,
    FOOD: FOOD,
    isDismiss: isDismiss,
    DISMISS_WORDS: DISMISS_WORDS
  };
});

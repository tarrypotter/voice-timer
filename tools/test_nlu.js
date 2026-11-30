/* 보이스 타이머 — nlu.js 규칙 파서 테스트 (LLM 없음, 순수 함수 검증)
 * 실행: node tools/test_nlu.js
 */
const N = (typeof require === 'function' && typeof module === 'object') ? require('../nlu.js') : globalThis.VTNLU;
const { parse, fmtClock, fmtKo } = N;

let pass = 0, fail = 0;
const fails = [];

const run = { timer: 'running', stopwatch: 'idle', alarm: false };
const idle = { timer: 'idle', stopwatch: 'idle', alarm: false };
const swRun = { timer: 'idle', stopwatch: 'running', alarm: false };
const ring = { timer: 'idle', stopwatch: 'idle', alarm: true };

function t(label, text, ctx, expect) {
  const r = parse(text, ctx);
  const ok = Object.keys(expect).every(k => {
    if (k === 'durationSec') return Math.round((r.durationMs || 0) / 1000) === expect.durationSec;
    return r[k] === expect[k];
  });
  if (ok) { pass++; return; }
  fail++;
  fails.push({ label, text, ctx, want: expect, got: { kind: r.kind, durationMs: r.durationMs } });
}

/* ── 숫자·기간 해석 ────────────────────────────────────────── */
t('아라비아+분', '3분 타이머', idle, { kind: 'timer.start', durationSec: 180 });
t('한자어', '삼분 타이머', idle, { kind: 'timer.start', durationSec: 180 });
t('한자어 십오', '십오초', idle, { kind: 'timer.start', durationSec: 15 });
t('고유어 세 시간', '세 시간', idle, { kind: 'timer.start', durationSec: 10800 });
t('세 시간 반', '세시간반 타이머', idle, { kind: 'timer.start', durationSec: 12600 });
t('반 시간', '반 시간', idle, { kind: 'timer.start', durationSec: 1800 });
t('두시간', '두시간 타이머', idle, { kind: 'timer.start', durationSec: 7200 });
t('한시간', '한시간 눌러줘', idle, { kind: 'timer.start', durationSec: 3600 });
t('1분 30초', '1분 30초 타이머', idle, { kind: 'timer.start', durationSec: 90 });
t('5분 30초 카운트', '5분 30초 카운트', idle, { kind: 'timer.start', durationSec: 330 });
t('10초 뒤에 알려줘', '10초 뒤에 알려줘', idle, { kind: 'timer.start', durationSec: 10 });
t('라면 4분 맞춰', '라면 4분 맞춰', idle, { kind: 'timer.start', durationSec: 240 });
t('30초 뒤', '30초 뒤', idle, { kind: 'timer.start', durationSec: 30 });
t('1시간 2분', '1시간 2분 타이머', idle, { kind: 'timer.start', durationSec: 3720 });
t('이십오분', '이십오분', idle, { kind: 'timer.start', durationSec: 1500 });
t('일분삼십초', '일분삼십초', idle, { kind: 'timer.start', durationSec: 90 });
t('0.5분', '0.5분 타이머', idle, { kind: 'timer.start', durationSec: 30 });
t('7분', '7분', idle, { kind: 'timer.start', durationSec: 420 });

/* ── 타이머 제어 ──────────────────────────────────────────── */
t('일시정지', '타이머 일시정지', run, { kind: 'timer.pause' });
t('멈춰', '타이머 멈춰', run, { kind: 'timer.pause' });
t('재개', '타이머 재개', run, { kind: 'timer.resume' });
t('계속', '계속 타이머', run, { kind: 'timer.resume' });
t('취소', '타이머 취소', run, { kind: 'timer.cancel' });
t('꺼줘(타이머)', '꺼줘', run, { kind: 'timer.cancel' });
t('리셋', '타이머 리셋', run, { kind: 'timer.reset' });
t('리셋2', '타이머 초기화', run, { kind: 'timer.reset' });
t('남은시간', '얼마나 남았어', run, { kind: 'timer.status' });
t('타이머만', '타이머', idle, { kind: 'timer.needDuration' });
t('1분 더', '1분 더', run, { kind: 'timer.add', durationSec: 60 });
t('3분 추가', '타이머 3분 추가', run, { kind: 'timer.add', durationSec: 180 });
t('덮어쓰기', '5분', run, { kind: 'timer.start', durationSec: 300 });

/* ── 스톱워치 ────────────────────────────────────────────── */
t('스톱워치 시작', '스톱워치 시작', idle, { kind: 'stopwatch.start' });
t('스톱워치', '스톱워치', idle, { kind: 'stopwatch.start' });
t('스톱워치 멈춰', '스톱워치 멈춰', swRun, { kind: 'stopwatch.pause' });
t('스톱워치 정지', '스톱워치 정지', swRun, { kind: 'stopwatch.pause' });
t('랩', '랩', swRun, { kind: 'stopwatch.lap' });
t('구간 기록', '구간 기록', swRun, { kind: 'stopwatch.lap' });
t('스톱워치 랩', '스톱워치 랩', swRun, { kind: 'stopwatch.lap' });
t('스톱워치 초기화', '스톱워치 초기화', swRun, { kind: 'stopwatch.reset' });
t('스톱워치 리셋', '스톱워치 리셋', swRun, { kind: 'stopwatch.reset' });

/* ── 알람 끄기 ───────────────────────────────────────────── */
['알았어', '알겠어', '오케이', 'ok', 'OK', '응', '꺼', '꺼줘', '그만', '멈춰', '확인', '알았어요'].forEach(w => {
  t('알람끄기:' + w, w, ring, { kind: 'alarm.dismiss' });
});
t('알람 중 5분 더', '5분 더', ring, { kind: 'alarm.snooze', durationSec: 300 });

/* ── 기타 ────────────────────────────────────────────────── */
t('모르는 말', '그거 그냥 해줘', idle, { kind: 'unknown' });
t('빈 말', '   ', idle, { kind: 'empty' });
t('도움말', '도움말', idle, { kind: 'help' });
t('아무것도 없이 꺼', '꺼줘', idle, { kind: 'nothing' });
t('시간 없는 알려줘', '라면 익을 때쯤 알려줘', idle, { kind: 'timer.needDuration' });
t('남은 시간 질문', '타이머 얼마나 남았어', run, { kind: 'timer.status' });

/* ── 요리 모드(핸즈프리) ────────────────────────────────── */
t('요리 종료', '요리 끝', run, { kind: 'cook.stop' });
t('요리 종료 공백', '요리  끝', run, { kind: 'cook.stop' });
t('음성 대기 종료', '음성 대기 종료', run, { kind: 'cook.stop' });
t('그만 듣기', '그만 듣기', idle, { kind: 'cook.stop' });
t('요리 모드 꺼', '요리 모드 꺼', run, { kind: 'cook.stop' });
t('요리 모드 시작', '요리 모드 시작', idle, { kind: 'cook.start' });
t('요리 시작', '요리 시작', idle, { kind: 'cook.start' });
t('핸즈프리 켜', '핸즈프리 켜', idle, { kind: 'cook.start' });
t('요리 시작과 3분은 타이머', '요리 시작 3분', idle, { kind: 'timer.start', durationSec: 180 });

/* ── 음식 이름(label) 추출 ────────────────────────────────── */
t('라면 4분', '라면 4분 맞춰줘', idle, { kind: 'timer.start', durationSec: 240, label: '라면' });
t('파스타 이거 7분', '파스타 이거 7분 맞춰줘', idle, { kind: 'timer.start', durationSec: 420, label: '파스타' });
t('계란 이거 10분', '계란 이거 10분', idle, { kind: 'timer.start', durationSec: 600, label: '계란' });
t('삼겹살 12분', '삼겹살 12분 타이머', idle, { kind: 'timer.start', durationSec: 720, label: '삼겹살' });
t('이름 없는 3분', '3분 타이머', idle, { kind: 'timer.start', durationSec: 180, label: '' });
t('파스타 취소', '파스타 취소', run, { kind: 'timer.cancel', label: '파스타' });
t('파스타 멈춰', '파스타 멈춰', run, { kind: 'timer.pause', label: '파스타' });
t('라면 1분 추가', '라면 1분 추가', run, { kind: 'timer.add', durationSec: 60, label: '라면' });
t('군더더기 1분 더', '1분 더', run, { kind: 'timer.add', durationSec: 60, label: '' });
t('이름만 말함', '계란 반숙으로 삶아줘', idle, { kind: 'timer.needDuration', label: '계란반숙' });
t('그냥 해줘', '그거 그냥 해줘', idle, { kind: 'unknown' });

/* ── 표기 ────────────────────────────────────────────────── */
function eq(label, got, want) {
  if (got === want) { pass++; return; }
  fail++; fails.push({ label, want, got });
}
eq('fmtClock 180s', fmtClock(180000), '03:00');
eq('fmtClock 90s', fmtClock(90000), '01:30');
eq('fmtClock 3661s', fmtClock(3661000), '1:01:01');
eq('fmtKo 90s', fmtKo(90000), '1분 30초');
eq('fmtKo 3600s', fmtKo(3600000), '1시간');
eq('fmtKo 0', fmtKo(0), '0초');

const summary = `${pass} passed, ${fail} failed`;
if (typeof console !== 'undefined') console.log(summary);
if (fail && typeof console !== 'undefined') console.log(JSON.stringify(fails, null, 2));
if (fail && typeof process !== 'undefined' && process.exit) process.exit(1);
globalThis.__VT_TEST__ = { pass, fail, fails, summary };

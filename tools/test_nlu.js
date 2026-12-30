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
t('시간표에 있는 음식', '라면 익을 때쯤 알려줘', idle, { kind: 'timer.start', durationSec: 240, label: '라면' });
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
t('이름만 말함', '계란 반숙으로 삶아줘', idle, { kind: 'timer.start', durationSec: 360, label: '계란 반숙' });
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

/* ── v2: 시각 · 되풀이 · 여러 개 · 음식 ───────────────────── */
const NOW = new Date(2026, 11, 29, 20, 0).getTime();   /* 화요일 저녁 8시 */
function c2(label, text, extra, want) {
  const r = parse(text, Object.assign({ now: NOW }, extra)), d = r.at ? new Date(r.at) : null;
  const got = { kind: r.kind, when: d ? (d.getMonth() + 1) + '/' + d.getDate() + ' ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0') : undefined,
    days: (r.days || []).join(''), sec: Math.round((r.durationMs || 0) / 1000), label: r.label, loops: r.loops, preset: r.preset,
    items: (r.items || []).map(i => i.label + i.ms / 60000).join(','), steps: (r.steps || []).map(i => i.n + i.ms / 1000).join(',') };
  if (Object.keys(want).every(k => got[k] === want[k])) { pass++; return; }
  fail++; fails.push({ label, text, want, got });
}
c2('가까운 7시 반', '7시 30분에 알려줘', {}, { kind: 'clock.set', when: '12/30 7:30' });
c2('내일 아침', '내일 아침 7시 깨워줘', {}, { kind: 'clock.set', when: '12/30 7:00' });
c2('평일', '평일 6시 40분 알람', {}, { kind: 'clock.set', days: '12345', when: '12/30 6:40' });
c2('월수금', '매주 월수금 저녁 8시 운동 알람', {}, { kind: 'clock.set', days: '135', when: '12/30 20:00', label: '운동' });
c2('토요일 한 번', '토요일 10시에 병원 알려줘', {}, { kind: 'clock.set', days: '', when: '1/2 10:00', label: '병원' });
c2('오후 세시 반', '오후 세시 반 회의 알람 맞춰줘', {}, { kind: 'clock.set', when: '12/30 15:30', label: '회의' });
c2('숫자 시각', '17:30 퇴근 알람', {}, { kind: 'clock.set', when: '12/30 17:30', label: '퇴근' });
c2('자정', '자정에 알려줘', {}, { kind: 'clock.set', when: '12/30 0:00' });
c2('까지', '9시까지 공부', {}, { kind: 'timer.start', sec: 3600, label: '공부' });
c2('시각 알람 끄기', '7시 알람 꺼줘', { clocks: 1 }, { kind: 'clock.remove' });
c2('모두 끄기', '알람 다 꺼', { clocks: 2 }, { kind: 'clock.clear' });
c2('두 개', '라면 4분이랑 계란 6분', {}, { kind: 'timer.multi', items: '라면4,계란6' });
c2('세 개', '파스타 8분 마늘빵 5분 스테이크 10분 맞춰줘', {}, { kind: 'timer.multi', items: '파스타8,마늘빵5,스테이크10' });
c2('한 덩어리', '1시간 30분 타이머', {}, { kind: 'timer.start', sec: 5400 });
c2('집중 휴식', '25분 집중 5분 휴식 4번', {}, { kind: 'routine.custom', steps: '집중1500,휴식300', loops: 4 });
c2('운동 먼저', '운동 40초 쉬는거 20초 5라운드', {}, { kind: 'routine.custom', steps: '운동40,휴식20', loops: 5 });
c2('뽀모도로', '뽀모도로 시작', {}, { kind: 'routine.start', preset: 'pomo' });
c2('모두 취소', '타이머 다 취소', { timer: 'running' }, { kind: 'timer.reset' });
c2('음식 둘', '라면이랑 계란 반숙', {}, { kind: 'timer.multi', items: '라면4,계란 반숙6' });
c2('마다', '30분마다 물 마시기 알려줘', {}, { kind: 'routine.custom', steps: '물 마시기1800', loops: 12 });
c2('지난번 시간', '라면', { food: { '라면': 270000 } }, { kind: 'timer.start', sec: 270, label: '라면' });
c2('몇 시', '지금 몇 시야', {}, { kind: 'now.time' });
c2('며칠', '오늘 며칠이야', {}, { kind: 'now.date' });
c2('미리 알림', '1분 남으면 말해줘', { timer: 'running' }, { kind: 'timer.warn', sec: 60 });
c2('일시정지는 1시가 아님', '일시정지', { timer: 'running' }, { kind: 'timer.pause', label: '' });
c2('뒤에 깨워줘', '삼십분 뒤 깨워줘', {}, { kind: 'timer.start', sec: 1800, label: '' });
c2('더하기는 그대로', '5분 더', { timer: 'running' }, { kind: 'timer.add', sec: 300 });
c2('취소는 그대로', '라면 취소', { timer: 'running' }, { kind: 'timer.cancel', label: '라면' });

/* v2.2 */
const two = { timer: 'running', timers: [{ label: '파스타', status: 'running' }, { label: '라면', status: 'running' }] };
c2('줄이기', '1분 빼줘', two, { kind: 'timer.sub', sec: 60, label: '' });
c2('이름 줄이기', '파스타 1분 줄여줘', two, { kind: 'timer.sub', sec: 60, label: '파스타' });
c2('빨래 빼기는 타이머', '10분 뒤 빨래 빼줘', two, { kind: 'timer.start', sec: 600, label: '빨래 빼기' });
c2('바꾸기', '파스타 5분으로 바꿔', two, { kind: 'timer.set', sec: 300, label: '파스타' });
c2('다 멈춰', '다 멈춰', two, { kind: 'timer.pauseAll' });
c2('다 이어서', '모두 이어서', two, { kind: 'timer.resumeAll' });
c2('다시는 전부가 아님', '다시 시작', { timer: 'paused', timers: [{ label: '', status: 'paused' }] }, { kind: 'timer.resume' });
c2('처음부터', '처음부터 다시', two, { kind: 'timer.restart' });
c2('순서로 취소', '두 번째 취소', two, { kind: 'timer.cancel' });
c2('다른 알람이 울릴 때 순서로 취소', '두 번째 취소', Object.assign({ alarm: true }, two), { kind: 'timer.cancel', label: '' });
c2('라면 꺼', '라면 꺼', two, { kind: 'timer.cancel', label: '라면' });
c2('언제 끝나', '파스타 언제 끝나', two, { kind: 'timer.status', label: '파스타' });
c2('방금 것', '아까 그거 다시', {}, { kind: 'timer.repeat' });
c2('되돌리기', '되돌려', {}, { kind: 'undo' });
c2('이름 바꾸기', '타이머 이름 빨래로 바꿔', two, { kind: 'timer.rename' });
c2('군말', '3분만 재줘', {}, { kind: 'timer.start', sec: 180, label: '' });
c2('뒤에 할 일', '10분 뒤 빨래 꺼내기', {}, { kind: 'timer.start', sec: 600, label: '빨래 꺼내기' });
c2('반시간', '반시간', {}, { kind: 'timer.start', sec: 1800, label: '' });
c2('소리', '소리 꺼줘', {}, { kind: 'ui.voice' });
c2('화면', '화면 밝게', {}, { kind: 'ui.theme' });
c2('기록', '기록 보여줘', {}, { kind: 'ui.log' });
c2('랩은 랩', '기록해', { stopwatch: 'running' }, { kind: 'stopwatch.lap' });

const summary = `${pass} passed, ${fail} failed`;
if (typeof console !== 'undefined') console.log(summary);
if (fail && typeof console !== 'undefined') console.log(JSON.stringify(fails, null, 2));
if (fail && typeof process !== 'undefined' && process.exit) process.exit(1);
globalThis.__VT_TEST__ = { pass, fail, fails, summary };

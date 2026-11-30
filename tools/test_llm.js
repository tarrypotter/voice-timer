/* 보이스 타이머 — llm.js 어댑터 테스트 (네트워크 없이 요청 형태·JSON 매핑만 검증) */
const L = (typeof require === 'function' && typeof module === 'object') ? require('../llm.js') : globalThis.VTLLM;

let pass = 0, fail = 0;
const fails = [];
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; return; }
  fail++; fails.push({ label, want, got });
}
function ok(label, cond) { eq(label, !!cond, true); }

const ctx = { alarm: false, timer: 'idle', stopwatch: 'idle' };
const ring = { alarm: true, timer: 'idle', stopwatch: 'idle' };

/* OpenAI 요청 */
const o = L.buildRequest('openai', 'gpt-4o-mini', 'sk-test', '3분 타이머', ctx);
eq('openai url', o.url, 'https://api.openai.com/v1/chat/completions');
eq('openai model', o.body.model, 'gpt-4o-mini');
ok('openai json mode', o.body.response_format.type === 'json_object');
eq('openai auth', o.headers.Authorization, 'Bearer sk-test');
eq('openai 시스템 메시지 있음', o.body.messages[0].role, 'system');
eq('openai 사용자 문장', o.body.messages[1].content, '3분 타이머');
ok('프롬프트에 액션 목록', L.systemPrompt(ctx).indexOf('start_timer') >= 0);
ok('프롬프트에 상태', L.systemPrompt({ alarm: true }).indexOf('알람이 울리는 중') >= 0);

/* Gemini 요청 */
const g = L.buildRequest('gemini', '', 'AIza-test', '스톱워치 시작', ctx);
ok('gemini url', g.url.indexOf('generativelanguage.googleapis.com') > 0);
ok('gemini 모델 기본값', g.url.indexOf('gemini-2.0-flash') > 0);
ok('gemini key', g.url.indexOf('key=AIza-test') > 0);
eq('gemini mime', g.body.generationConfig.responseMimeType, 'application/json');
ok('gemini systemInstruction', !!g.body.systemInstruction.parts[0].text);

/* 응답 추출 */
eq('openai 추출', L.extractText('openai', { choices: [{ message: { content: '{"action":"pause_timer"}' } }] }), '{"action":"pause_timer"}');
eq('gemini 추출', L.extractText('gemini', { candidates: [{ content: { parts: [{ text: '{"action":"pause_timer"}' }] } }] }), '{"action":"pause_timer"}');
eq('깨진 응답', L.extractText('openai', {}), '');

/* JSON 파싱 */
eq('그대로', L.parseJSON('{"action":"pause_timer"}'), { action: 'pause_timer' });
eq('코드블록', L.parseJSON('```json\n{"action":"resume_timer"}\n```'), { action: 'resume_timer' });
eq('앞뒤 잡음', L.parseJSON('해석: {"action":"lap_stopwatch"} 입니다'), { action: 'lap_stopwatch' });
eq('JSON 아님', L.parseJSON('모르겠어요'), null);
eq('null', L.parseJSON(null), null);

/* 의도 매핑 */
const i1 = L.toIntent({ action: 'start_timer', seconds: 240, label: '라면' }, ctx);
eq('라면 타이머', [i1.kind, i1.durationMs, i1.label, i1.source], ['timer.start', 240000, '라면', 'llm']);
eq('초 문자열', L.toIntent({ action: 'start_timer', seconds: '90' }, ctx).durationMs, 90000);
eq('음수 초', L.toIntent({ action: 'start_timer', seconds: -5 }, ctx).kind, 'unknown');
eq('너무 긴 초', L.toIntent({ action: 'start_timer', seconds: 90000 }, ctx).kind, 'unknown');
eq('초 없음', L.toIntent({ action: 'start_timer' }, ctx).kind, 'unknown');
eq('알람 끄기', L.toIntent({ action: 'dismiss_alarm' }, ring).kind, 'alarm.dismiss');
eq('알람 없이 끄기', L.toIntent({ action: 'dismiss_alarm' }, ctx).kind, 'nothing');
eq('일시정지', L.toIntent({ action: 'pause_timer' }, ctx).kind, 'timer.pause');
eq('재개', L.toIntent({ action: 'resume_timer' }, ctx).kind, 'timer.resume');
eq('리셋', L.toIntent({ action: 'reset_timer' }, ctx).kind, 'timer.reset');
eq('취소', L.toIntent({ action: 'cancel_timer' }, ctx).kind, 'timer.cancel');
eq('스톱워치', L.toIntent({ action: 'start_stopwatch' }, ctx).kind, 'stopwatch.start');
eq('스톱워치 정지', L.toIntent({ action: 'pause_stopwatch' }, ctx).kind, 'stopwatch.pause');
eq('랩', L.toIntent({ action: 'lap_stopwatch' }, ctx).kind, 'stopwatch.lap');
eq('초기화', L.toIntent({ action: 'reset_stopwatch' }, ctx).kind, 'stopwatch.reset');
eq('요리 시작', L.toIntent({ action: 'cook_start' }, ctx).kind, 'cook.start');
eq('요리 끝', L.toIntent({ action: 'cook_stop' }, ctx).kind, 'cook.stop');
eq('모르는 액션', L.toIntent({ action: 'run_code' }, ctx).kind, 'unknown');
eq('액션 없음', L.toIntent({}, ctx).kind, 'unknown');
eq('unknown reply', L.toIntent({ action: 'unknown', reply: '몇 분?' }, ctx).say, '몇 분?');
eq('null 응답', L.toIntent(null, ctx).kind, 'unknown');

const summary = `${pass} passed, ${fail} failed`;
if (typeof console !== 'undefined') {
  console.log(summary);
  if (fail) console.log(JSON.stringify(fails, null, 2));
}
globalThis.__VT_TEST2__ = { pass, fail, fails, summary };

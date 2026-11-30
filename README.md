# 보이스 타이머 · 스톱워치

말로 맞추는 타이머·스톱워치 PWA. **해석만 AI, 실행은 브라우저 안에서.**

- 앱: https://tarrypotter.github.io/voice-timer/
- 아이폰/안드로이드 홈 화면에 추가하면 standalone 앱으로 뜹니다.

## 구조

| 파일 | 역할 |
| --- | --- |
| `index.html` | 앱 셸·상태·타이머/스톱워치 엔진·알람·TTS·음성 인식 |
| `nlu.js` | LLM 없이 도는 한국어 규칙 파서 (숫자·단위·명령) — 폴백이자 기준선 |
| `llm.js` | 자연어 의도 해석 어댑터 (OpenAI / Gemini, 사용자 키 = BYOK) |
| `sw.js` | 오프라인 캐시, 알림 클릭 처리 |
| `manifest.webmanifest` | PWA 매니페스트 |
| `tools/make_icons.py` | 아이콘 생성 (192/512/maskable/180/32) |
| `tools/test_nlu.js`, `tools/test_llm.js` | 파서·어댑터 테스트 |
| `tools/run_tests.py` | 위 테스트를 quickjs로 실행 |

## 어떻게 동작하나

1. **명령 해석** — 설정에서 OpenAI/Gemini 키를 넣으면 문장이 그 회사 API로 가서
   `{"action":"start_timer","seconds":240,"label":"라면"}` 같은 **JSON 하나**로 돌아옵니다.
   키가 없거나 네트워크가 실패하면 `nlu.js`의 로컬 규칙 파서로 즉시 폴백합니다.
2. **실행** — 타이머·스톱워치·알람·TTS·저장은 전부 `index.html`의 알고리즘이 합니다.
   LLM은 시간을 재지 않고, 알람도 울리지 않습니다.
3. **시간 계산** — `setInterval` 누적이 아니라 `endAt = Date.now() + remainingMs` 타임스탬프
   방식이라 화면을 내려 두었다 와도 오차가 없습니다. 앱을 닫아 둔 사이 끝난 타이머는
   다시 열 때 바로 알람으로 처리합니다.
4. **알람 끄기** — 울리는 순간 로컬 키워드("알았어/오케이/꺼/그만")는 0ms에 즉시 꺼지고,
   그 밖의 문장("아 시끄러워 알았으니까 꺼")은 LLM이 `dismiss_alarm`으로 판단해 끕니다.

설정 시트의 **키 확인** 버튼은 각 회사의 모델 목록을 한 번 불러와 키·네트워크를 확인합니다(토큰 소모 없음).

## API 키

키는 **코드에 없습니다.** 사용자가 설정 화면에서 넣은 값이 그 브라우저의
`localStorage`(`vt.keys.v1`)에만 저장되고, 해석할 문장과 함께 해당 AI 회사로만 전송됩니다.
이 사이트 서버(정적 호스팅)로는 가지 않습니다.

## 테스트

```bash
python3 -m pip install quickjs   # 이미 있으면 생략
python3 tools/run_tests.py
```

- `nlu.js` 63개: 고유어/한자어/아라비아 숫자, 시간·분·초·반, 타이머·스톱워치·알람 끄기 명령
- `llm.js` 40개: 요청 형태(OpenAI/Gemini), 응답 JSON 파싱(코드블록·잡음), 의도 매핑, 값 검증

## 만든 것

TWP 21번, WAH에 함께 등록. 단일 앱 셸(`100dvh`, 확대 차단, 하단 고정 조작), 인라인 SVG 아이콘만 사용.

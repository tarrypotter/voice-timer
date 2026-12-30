# 앱이 직접 듣기에 쓰는 것들

| 파일 | 무엇 | 라이선스 |
| --- | --- | --- |
| `m1/enc.0~3`, `m1/dec.onnx`, `m1/join.onnx`, `m1/tokens.txt` | sherpa-onnx-zipformer-korean-2024-06-24 (int8). k2-fsa/icefall 한국어 Zipformer, KsponSpeech로 학습. `enc.*`는 인코더 하나를 넷으로 나눈 것 | Apache-2.0 |
| `m1/vad.onnx` | Silero VAD (sherpa-onnx에서 내보낸 int8) | MIT |
| `ort.mjs`, `m1/ort.wasm` | onnxruntime-web 1.31.1 | MIT |

`core.js`, `words.js`, `worker.js`, `ear.js`는 이 앱에서 직접 쓴 코드다.

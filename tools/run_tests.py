#!/usr/bin/env python3
"""로컬에서 보이스 타이머 JS 모듈 테스트 (quickjs 임베디드 엔진).
 - nlu.js  : 순수 한국어 규칙 파서
 - llm.js  : LLM 요청 형태·응답 JSON 매핑
실행: python3 tools/run_tests.py
"""
import json
import os
import sys

import quickjs

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def run(ctx, name):
    with open(os.path.join(ROOT, "tools", name), encoding="utf-8") as f:
        ctx.eval("(function(){\n" + f.read() + "\n})()")
    key = "__VT_TEST__" if name == "test_nlu.js" else "__VT_TEST2__"
    res = json.loads(ctx.eval("JSON.stringify(globalThis.%s)" % key))
    print("[%s] %s" % (name, res["summary"]))
    for f in res["fails"]:
        print("  ! " + json.dumps(f, ensure_ascii=False))
    return res["fail"]


def main():
    ctx = quickjs.Context()
    for src in ("nlu.js", "llm.js"):
        with open(os.path.join(ROOT, src), encoding="utf-8") as f:
            ctx.eval(f.read())
    bad = run(ctx, "test_nlu.js") + run(ctx, "test_llm.js")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""补跑失败 / 跳过的矩阵项，并合并进 results.json。"""

from __future__ import annotations

import json
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs/reports/appstore-matrix/results.json"
RUNNER = ROOT / "scripts/appstore_matrix_test.py"


def load_runner():
    spec = importlib.util.spec_from_file_location("appstore_matrix_test", RUNNER)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader
    spec.loader.exec_module(mod)
    return mod


def main() -> None:
    mod = load_runner()
    data = json.loads(OUT.read_text())
    results = data["results"]
    matrix = {mod.case_id(r): r for r in mod.build_matrix()}

    # 需要补跑：跳过、安装失败、卸载失败（非 setup cleanup）
    want_ids = []
    for r in results:
        if r.get("setup") and r["id"].startswith("cleanup/"):
            continue
        if r.get("skipped") or r.get("install_ok") is False or r.get("uninstall_ok") is False:
            # 只保留矩阵内真实用例
            if r["id"] in matrix:
                want_ids.append(r["id"])

    # 去重；Docker 依赖项优先，Docker 引擎官方多版本最后（避免 CE 失败拆掉 docker.io）
    seen = set()
    ordered = []
    for i in want_ids:
        if i not in seen:
            seen.add(i)
            ordered.append(i)

    def retry_key(cid: str) -> tuple:
        r = matrix[cid]
        if r["needs_docker"]:
            return (0, cid)
        if r["item"] == "docker" and r["method"] == "official":
            return (2, cid)
        return (1, cid)

    ordered.sort(key=retry_key)
    print(f"retry {len(ordered)} cases; docker_ready={mod.docker_ready()}")
    new_map = {}
    for i, cid in enumerate(ordered, 1):
        row = matrix[cid]
        print(f"[{i}/{len(ordered)}] {cid} ...", flush=True)
        res = mod.run_case(row, phase="both")
        new_map[cid] = res
        print(
            " ",
            "skip" if res["skipped"] else f"in={res['install_ok']} un={res['uninstall_ok']}",
            res.get("error") or "",
            "sec=",
            res.get("total_sec"),
            flush=True,
        )

    # 合并：替换同 id（非 cleanup）结果；保留 cleanup/setup 额外项
    merged = []
    replaced = set()
    for r in results:
        if r["id"] in new_map and not str(r["id"]).startswith("cleanup/"):
            if r["id"] in replaced:
                continue
            merged.append(new_map[r["id"]])
            replaced.add(r["id"])
        else:
            # 去掉旧的失败 setup docker/official/28 重复项，保留最终矩阵结果
            if r.get("setup") and r["id"] in new_map:
                continue
            merged.append(r)
    for cid, res in new_map.items():
        if cid not in replaced:
            merged.append(res)

    data["results"] = merged
    data["meta"]["retry_finished_at"] = __import__("datetime").datetime.now(
        __import__("datetime").timezone.utc
    ).astimezone().isoformat(timespec="seconds")
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    ok = sum(1 for r in merged if not r.get("skipped") and r.get("install_ok") and r.get("uninstall_ok"))
    fail = sum(
        1
        for r in merged
        if not r.get("skipped") and (r.get("install_ok") is False or r.get("uninstall_ok") is False)
    )
    skip = sum(1 for r in merged if r.get("skipped"))
    print(f"merged ok={ok} fail={fail} skip={skip} total={len(merged)}")


if __name__ == "__main__":
    main()

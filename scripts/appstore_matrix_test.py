#!/usr/bin/env python3
"""在指定 SSH 主机上按目录矩阵跑应用商店安装/卸载验收。"""

from __future__ import annotations

import json
import shlex
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "internal/appstore/catalog/items.yaml"
SCRIPTS = ROOT / "internal/appstore/catalog"
HOST = "cdcp-alpha"
OUT_DIR = ROOT / "docs/reports/appstore-matrix"
REMOTE_DIR = "/tmp/1panel-appstore-matrix"
LOG_TAIL = 4000
# 单项超时（秒）
TIMEOUT = {
    "elasticsearch": 900,
    "mysql": 600,
    "rabbitmq": 600,
    "emqx": 600,
    "docker": 600,
    "rust": 900,
    "default": 420,
}


def run_local(cmd: list[str], timeout: int = 120) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, text=True, capture_output=True, timeout=timeout)


def ssh(cmd: str, timeout: int = 120) -> subprocess.CompletedProcess[str]:
    return run_local(["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", HOST, cmd], timeout=timeout)


def build_matrix() -> list[dict]:
    data = yaml.safe_load(CATALOG.read_text())
    cats = {c["id"]: c["label"] for c in data["categories"]}
    rows: list[dict] = []
    for it in data["items"]:
        for m in it["methods"]:
            versions = m.get("versions") or [None]
            for v in versions:
                rows.append(
                    {
                        "cat": cats.get(it["category"], it["category"]),
                        "cat_id": it["category"],
                        "item": it["id"],
                        "name": it["name"],
                        "method": m["id"],
                        "method_label": m["label"],
                        "version": None if v is None else str(v["id"]),
                        "version_label": None if v is None else v["label"],
                        "script": m["script"],
                        "uninstall": m.get("uninstall") or "",
                        "needs_docker": "docker" in (m.get("requires") or []),
                        "needs_root": bool(m.get("needsRoot", True)),
                    }
                )
    return rows


def order_matrix(rows: list[dict]) -> list[dict]:
    """Docker 引擎先装通一条并保留；Docker 方式次之；其余再测；引擎变体最后。"""

    def key(r: dict) -> tuple:
        item, method = r["item"], r["method"]
        if item == "docker" and method == "official" and r["version"] == "28":
            return (0, 0, r["version"] or "")
        if r["needs_docker"]:
            return (1, item, r["version"] or "")
        if item == "docker":
            return (3, method, r["version"] or "")
        return (2, item, method, r["version"] or "")

    return sorted(rows, key=key)


def case_id(r: dict) -> str:
    ver = r["version"] or "-"
    return f"{r['item']}/{r['method']}/{ver}"


def timeout_for(r: dict) -> int:
    return TIMEOUT.get(r["item"], TIMEOUT["default"])


def ensure_remote_dir() -> None:
    ssh(f"mkdir -p {shlex.quote(REMOTE_DIR)}", timeout=30)


def upload_script(rel: str) -> str:
    local = SCRIPTS / rel
    if not local.is_file():
        raise FileNotFoundError(str(local))
    remote = f"{REMOTE_DIR}/{Path(rel).name}"
    run_local(["scp", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", str(local), f"{HOST}:{remote}"], timeout=60)
    return remote


def docker_ready() -> bool:
    p = ssh("command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1 && echo ok || echo no", timeout=60)
    return "ok" in (p.stdout or "")


def ensure_docker_engine(results: list[dict]) -> bool:
    if docker_ready():
        return True
    # 优先官方 28；失败再试 apt
    for method, version, script, uninstall in (
        ("official", "28", "scripts/docker/official.sh", "scripts/docker/uninstall-official.sh"),
        ("apt", None, "scripts/docker/apt.sh", "scripts/docker/uninstall-apt.sh"),
    ):
        row = {
            "cat": "平台",
            "cat_id": "platform",
            "item": "docker",
            "name": "Docker",
            "method": method,
            "method_label": "官方安装" if method == "official" else "APT 源",
            "version": version,
            "version_label": version,
            "script": script,
            "uninstall": uninstall,
            "needs_docker": False,
            "needs_root": True,
            "_setup": True,
        }
        res = run_case(row, phase="install")
        results.append(res)
        if res["install_ok"] and docker_ready():
            return True
    return docker_ready()


def run_remote_script(remote_script: str, version: str | None, needs_root: bool, timeout: int) -> subprocess.CompletedProcess[str]:
    if version:
        body = f"export APPSTORE_VERSION={shlex.quote(version)}; sh {shlex.quote(remote_script)}"
    else:
        body = f"sh {shlex.quote(remote_script)}"
    if needs_root:
        cmd = f"sudo -n bash -lc {shlex.quote(body)}"
    else:
        cmd = f"bash -lc {shlex.quote(body)}"
    return ssh(cmd, timeout=timeout)


def run_case(r: dict, phase: str = "both") -> dict:
    cid = case_id(r)
    t0 = time.time()
    out: dict = {
        "id": cid,
        "cat": r["cat"],
        "item": r["item"],
        "name": r["name"],
        "method": r["method"],
        "method_label": r["method_label"],
        "version": r["version"],
        "version_label": r["version_label"],
        "needs_docker": r["needs_docker"],
        "setup": bool(r.get("_setup")),
        "skipped": False,
        "skip_reason": "",
        "install_ok": None,
        "uninstall_ok": None,
        "install_sec": None,
        "uninstall_sec": None,
        "install_log": "",
        "uninstall_log": "",
        "error": "",
        "started_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
    }
    try:
        if r["needs_docker"] and not docker_ready():
            out["skipped"] = True
            out["skip_reason"] = "缺少可用 Docker 引擎"
            return out

        ensure_remote_dir()
        timeout = timeout_for(r)

        if phase in ("both", "install"):
            remote = upload_script(r["script"])
            t1 = time.time()
            p = run_remote_script(remote, r["version"], r["needs_root"], timeout)
            out["install_sec"] = round(time.time() - t1, 1)
            log = ((p.stdout or "") + ("\n" + p.stderr if p.stderr else "")).strip()
            out["install_log"] = log[-LOG_TAIL:]
            out["install_ok"] = p.returncode == 0
            if p.returncode != 0:
                out["error"] = f"install exit={p.returncode}"

        if phase in ("both", "uninstall") and r.get("uninstall"):
            # 安装失败也尝试卸载，清理半成品
            remote_u = upload_script(r["uninstall"])
            t2 = time.time()
            p2 = run_remote_script(remote_u, r["version"], r["needs_root"], min(timeout, 300))
            out["uninstall_sec"] = round(time.time() - t2, 1)
            log2 = ((p2.stdout or "") + ("\n" + p2.stderr if p2.stderr else "")).strip()
            out["uninstall_log"] = log2[-LOG_TAIL:]
            out["uninstall_ok"] = p2.returncode == 0
            if p2.returncode != 0 and not out["error"]:
                out["error"] = f"uninstall exit={p2.returncode}"
        elif phase in ("both", "uninstall") and not r.get("uninstall"):
            out["uninstall_ok"] = None
            out["skip_reason"] = (out["skip_reason"] + "; " if out["skip_reason"] else "") + "无卸载脚本"

    except subprocess.TimeoutExpired as e:
        out["error"] = f"timeout: {e}"
        out["install_ok"] = False if phase in ("both", "install") and out["install_ok"] is None else out["install_ok"]
    except Exception as e:  # noqa: BLE001 — 验收脚本需吞并记入报告
        out["error"] = f"{type(e).__name__}: {e}"
        if out["install_ok"] is None and phase in ("both", "install"):
            out["install_ok"] = False

    out["total_sec"] = round(time.time() - t0, 1)
    return out


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rows = order_matrix(build_matrix())
    results: list[dict] = []
    meta = {
        "host": HOST,
        "started_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "cases": len(rows),
    }
    (OUT_DIR / "matrix.json").write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")

    # 预检
    pre = ssh("echo OK; . /etc/os-release; echo $PRETTY_NAME; uname -m; sudo -n true && echo SUDO_OK || echo SUDO_FAIL", timeout=30)
    meta["preflight"] = (pre.stdout or "") + (pre.stderr or "")
    print(meta["preflight"])
    if "SUDO_FAIL" in meta["preflight"]:
        raise SystemExit("cdcp-alpha 无法 sudo -n，中止")

    # 保证 Docker 方式可测：先备好引擎（记入结果，不算跳过矩阵项）
    docker_cases = [r for r in rows if r["needs_docker"]]
    if docker_cases:
        print("==> ensure docker engine for dependent cases")
        ok = ensure_docker_engine(results)
        print("docker ready:", ok)

    keep_docker_until_deps_done = True
    deps_remaining = sum(1 for r in rows if r["needs_docker"])

    for i, r in enumerate(rows, 1):
        print(f"[{i}/{len(rows)}] {case_id(r)} ...", flush=True)
        # Docker 官方 28：若已是 setup 装上的，矩阵项仍完整跑 install+uninstall；
        # 但若后面还有 docker 依赖项，卸载引擎会破坏它们——依赖项跑完前，跳过引擎卸载。
        if r["item"] == "docker" and keep_docker_until_deps_done and deps_remaining > 0:
            # 先跑依赖；引擎变体延后：实际上 order 已把引擎 28 放最前、其他引擎最后。
            # 对最前的 28：install（可能已装）+ 若仍有依赖则暂不 uninstall
            if r["method"] == "official" and r["version"] == "28":
                res = run_case(r, phase="install")
                # 标记稍后补卸载
                res["deferred_uninstall"] = True
                results.append(res)
                print("  install", res["install_ok"], res.get("error") or "", "sec=", res.get("install_sec"))
                continue

        res = run_case(r, phase="both")
        results.append(res)
        if r["needs_docker"]:
            deps_remaining -= 1
        status = "skip" if res["skipped"] else f"in={res['install_ok']} un={res['uninstall_ok']}"
        print(" ", status, res.get("error") or "", "sec=", res.get("total_sec"), flush=True)

        (OUT_DIR / "results.partial.json").write_text(
            json.dumps({"meta": meta, "results": results}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    # 补卸载：曾 defer 的 docker 28，以及收尾卸掉引擎
    for res in list(results):
        if res.get("deferred_uninstall") and res.get("install_ok"):
            row = next(r for r in rows if case_id(r) == res["id"])
            print(f"==> deferred uninstall {res['id']}", flush=True)
            u = run_case(row, phase="uninstall")
            res["uninstall_ok"] = u["uninstall_ok"]
            res["uninstall_sec"] = u["uninstall_sec"]
            res["uninstall_log"] = u["uninstall_log"]
            if u.get("error"):
                res["error"] = (res.get("error") or "") + "; " + u["error"]
            res.pop("deferred_uninstall", None)

    # 若引擎仍在，顺手卸掉，避免污染主机（优先 official，再 apt）
    if docker_ready():
        print("==> cleanup leftover docker engine", flush=True)
        for method, version, script, uninstall in (
            ("official", "28", "scripts/docker/official.sh", "scripts/docker/uninstall-official.sh"),
            ("apt", None, "scripts/docker/apt.sh", "scripts/docker/uninstall-apt.sh"),
        ):
            row = {
                "cat": "平台",
                "item": "docker",
                "name": "Docker",
                "method": method,
                "method_label": method,
                "version": version,
                "version_label": version,
                "script": script,
                "uninstall": uninstall,
                "needs_docker": False,
                "needs_root": True,
                "_setup": True,
            }
            u = run_case(row, phase="uninstall")
            u["id"] = f"cleanup/docker/{method}/{version or '-'}"
            results.append(u)
            if not docker_ready():
                break

    meta["finished_at"] = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    payload = {"meta": meta, "results": results}
    (OUT_DIR / "results.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print("wrote", OUT_DIR / "results.json")
    ok = sum(1 for r in results if not r.get("skipped") and r.get("install_ok") and r.get("uninstall_ok"))
    fail = sum(1 for r in results if not r.get("skipped") and (r.get("install_ok") is False or r.get("uninstall_ok") is False))
    skip = sum(1 for r in results if r.get("skipped"))
    print(f"summary ok={ok} fail={fail} skip={skip} total={len(results)}")


if __name__ == "__main__":
    main()

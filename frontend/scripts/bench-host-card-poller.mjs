#!/usr/bin/env bun
/**
 * 冻结用测量杠杆：主机卡舰队「全员首次有数据」墙钟时间。
 *
 * 用法:
 *   bun scripts/bench-host-card-poller.mjs
 *   bun scripts/bench-host-card-poller.mjs --runs 7 --hosts 50 --rtt-ms 200
 *   bun scripts/bench-host-card-poller.mjs --hosts 50 --visible 5   # 只把前 K 台标为可见，计时与就绪只看这 K 台
 *
 * 输出 JSON 一行摘要 + 人类可读表。error_count / work_count 必打，便于 checklist 第 4/7 问。
 */
import { HOST_CARD_MAX_IN_FLIGHT, HostCardPoller } from "../src/utils/hostCardPoller.ts";

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v == null ? fallback : v;
}

const runs = Number(arg("runs", "7"));
const hostsN = Number(arg("hosts", "50"));
const rttMs = Number(arg("rtt-ms", "200"));
const caseName = String(arg("case", "target"));
const visibleK = Number(arg("visible", "0"));

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function median(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function oneRun({ n, rtt, failEvery = 0 }) {
  const names = Array.from({ length: n }, (_, i) => `h${i}`);
  const targets = visibleK > 0 ? names.slice(0, visibleK) : names;
  let workCount = 0;
  let errorCount = 0;
  const poller = new HostCardPoller(async (name) => {
    workCount += 1;
    await sleep(rtt);
    if (failEvery > 0 && workCount % failEvery === 0) {
      errorCount += 1;
      throw new Error(`synthetic fail ${name}`);
    }
    return {
      name,
      connection: "online",
      agentState: "running",
      agentVersion: "1.0.0",
      overview: null,
      sampledAt: Math.floor(Date.now() / 1000),
      disks: null,
      error: "",
      overviewError: "",
      diskError: "",
      detailsIncluded: false,
    };
  });

  const started = performance.now();
  poller.setHosts(names);
  if (visibleK > 0) poller.setVisible(targets);
  poller.setActive(true);

  const deadline = started + Math.max(30_000, n * rtt * 2);
  while (performance.now() < deadline) {
    const entries = poller.getSnapshot().entries;
    const ready = targets.filter((name) => entries[name]?.snapshot || entries[name]?.error).length;
    if (ready >= targets.length) break;
    await sleep(5);
  }
  const elapsed = performance.now() - started;
  const entries = poller.getSnapshot().entries;
  const ready = targets.filter((name) => entries[name]?.snapshot || entries[name]?.error).length;
  poller.setActive(false);

  return {
    first_fresh_ms: elapsed,
    ready,
    expected: targets.length,
    work_count: workCount,
    error_count: errorCount,
    incomplete: ready < targets.length,
  };
}

async function measure(label, opts) {
  const samples = [];
  for (let i = 0; i < runs; i++) {
    samples.push(await oneRun(opts));
  }
  const times = samples.map((s) => s.first_fresh_ms);
  const work = samples.map((s) => s.work_count);
  const errors = samples.map((s) => s.error_count);
  const incomplete = samples.filter((s) => s.incomplete).length;
  return {
    label,
    hosts: opts.n,
    visible: visibleK > 0 ? visibleK : opts.n,
    rtt_ms: opts.rtt,
    runs,
    first_fresh_ms_median: median(times),
    first_fresh_ms_min: Math.min(...times),
    first_fresh_ms_max: Math.max(...times),
    work_count_median: median(work),
    error_count_sum: errors.reduce((a, b) => a + b, 0),
    incomplete_runs: incomplete,
    samples,
  };
}

const target = await measure(caseName, { n: hostsN, rtt: rttMs });
// 敏感度探针：同 N、更短 RTT。用 N 差做探针会在「单波盖住 N」时与 target 分不开。
const easyRtt = Math.max(20, Math.floor(rttMs / 4));
const easy = await measure("easy", { n: hostsN, rtt: easyRtt });
const waitN = visibleK > 0 ? Math.min(visibleK, hostsN) : hostsN;
const waves = Math.ceil(waitN / HOST_CARD_MAX_IN_FLIGHT);
const summary = {
  metric: "first_fresh_ms",
  direction: "lower_better",
  max_in_flight: HOST_CARD_MAX_IN_FLIGHT,
  target,
  easy,
  sensitive: easy.first_fresh_ms_median < target.first_fresh_ms_median * 0.6,
  expected_waves: waves,
  expected_floor_ms: waves * rttMs,
};

console.log(JSON.stringify(summary));
console.error(`case=${target.label} hosts=${target.hosts} visible=${target.visible} median=${target.first_fresh_ms_median.toFixed(1)}ms range=${target.first_fresh_ms_min.toFixed(1)}-${target.first_fresh_ms_max.toFixed(1)}ms work=${target.work_count_median} errors=${target.error_count_sum} incomplete=${target.incomplete_runs}`);
console.error(`easy median=${easy.first_fresh_ms_median.toFixed(1)}ms sensitive=${summary.sensitive} floor≈${summary.expected_floor_ms}ms (${summary.expected_waves} waves × ${rttMs}ms)`);
if (!summary.sensitive) {
  console.error("!! harness not sensitive: easy case did not separate from target");
  process.exit(2);
}
if (target.incomplete_runs > 0) {
  console.error("!! incomplete runs in target case");
  process.exit(3);
}

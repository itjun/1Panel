/** 这次打开之后的短轨迹。不落盘：说的是眼前还在怎么变，不是历史报表。 */

const TRAIL_MS = 15 * 60 * 1000;
const MIN_SPAN_MS = 60 * 1000;
const WINDOW_MS = 10 * 60 * 1000;
const SLOPE_MS = 2 * 60 * 1000;
const SLOPE_GAP_MS = SLOPE_MS + 45_000;
const QUIET_DELTA = 3;
const MOVE_DELTA = 8;
const NEAR_LEVEL = 70;
const SLOPE_STEP = 1;
const ORDER_MARGIN = 15;

export type MotionMetric = "cpu" | "mem" | "disk";
export type MotionTone = "warn" | "ink" | "muted";
export type MotionPhase = "watching" | "quiet" | "up" | "down";

export type MotionSample = {
  at: number;
  cpu?: number;
  mem?: number;
  disk?: number;
};

export type HostMotion = {
  phase: MotionPhase;
  metric: MotionMetric | null;
  sentence: string;
  score: number;
  isStrip: boolean;
  tone: MotionTone;
};

const METRIC_LABEL: Record<MotionMetric, string> = {
  cpu: "CPU",
  mem: "内存",
  disk: "磁盘",
};

const METRICS: MotionMetric[] = ["cpu", "mem", "disk"];

type SeriesPoint = { at: number; value: number };

type Speech = {
  key: string;
  sentence: string;
};

const trails = new Map<string, MotionSample[]>();
const committed = new Map<string, Speech>();

function finitePercent(value: number | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return value;
}

function watching(): HostMotion {
  return {
    phase: "watching",
    metric: null,
    sentence: "正在看它怎么变",
    score: 0,
    isStrip: false,
    tone: "muted",
  };
}

export function resetHostMotion(): void {
  trails.clear();
  committed.clear();
}

/** 同一时刻只记一条；后到的磁盘读数补进这一条，不另起一点。 */
export function pushHostMotion(host: string, sample: MotionSample): void {
  const name = host.trim();
  if (!name || !Number.isFinite(sample.at) || sample.at < 0) return;
  const cpu = finitePercent(sample.cpu);
  const mem = finitePercent(sample.mem);
  const disk = finitePercent(sample.disk);
  if (cpu == null && mem == null && disk == null) return;

  const cutoff = sample.at - TRAIL_MS;
  const kept = (trails.get(name) ?? []).filter((item) => item.at >= cutoff);
  const existing = kept.find((item) => item.at === sample.at);
  if (existing) {
    if (cpu != null) existing.cpu = cpu;
    if (mem != null) existing.mem = mem;
    if (disk != null) existing.disk = disk;
  } else {
    kept.push({ at: sample.at, cpu, mem, disk });
    kept.sort((a, b) => a.at - b.at);
  }
  const newest = kept[kept.length - 1]?.at ?? sample.at;
  const floor = newest - TRAIL_MS;
  trails.set(name, kept.filter((item) => item.at >= floor));
}

function samplesOf(host: string, now: number): MotionSample[] {
  const list = trails.get(host);
  if (!list?.length) return [];
  const floor = now - TRAIL_MS;
  const fresh = list.filter((item) => item.at >= floor && item.at <= now + 1000);
  if (fresh.length !== list.length) trails.set(host, fresh);
  return fresh;
}

function seriesOf(samples: MotionSample[], metric: MotionMetric): SeriesPoint[] {
  const series: SeriesPoint[] = [];
  for (const sample of samples) {
    const value = sample[metric];
    if (value == null) continue;
    series.push({ at: sample.at, value });
  }
  return series;
}

function pointAtOrBefore(series: SeriesPoint[], at: number): SeriesPoint | undefined {
  let found: SeriesPoint | undefined;
  for (const point of series) {
    if (point.at <= at) found = point;
    else break;
  }
  return found;
}

type Candidate = {
  metric: MotionMetric;
  phase: "up" | "down";
  sentence: string;
  score: number;
  isStrip: boolean;
  tone: MotionTone;
  key: string;
};

function candidateOf(metric: MotionMetric, series: SeriesPoint[]): Candidate | "quiet" | "short" | null {
  if (series.length < 2) return null;
  const latest = series[series.length - 1];
  const baseline = pointAtOrBefore(series, latest.at - WINDOW_MS) ?? series[0];
  if (baseline.at >= latest.at) return null;
  const span = latest.at - baseline.at;
  if (span < MIN_SPAN_MS) return "short";

  const delta = latest.value - baseline.value;
  const minutes = Math.max(1, Math.round(span / 60_000));
  if (Math.abs(delta) < QUIET_DELTA) return "quiet";

  const anchor = pointAtOrBefore(series, latest.at - SLOPE_MS);
  const slopeGap = anchor && anchor.at < latest.at ? latest.at - anchor.at : Infinity;
  const hasRecentSlope = slopeGap <= SLOPE_GAP_MS;
  const slope = hasRecentSlope && anchor ? latest.value - anchor.value : 0;
  const isUp = hasRecentSlope && slope >= SLOPE_STEP;
  const isDown = hasRecentSlope && slope <= -SLOPE_STEP;
  const isNear = latest.value >= NEAR_LEVEL;
  const isBigRise = delta >= MOVE_DELTA || (isNear && delta >= QUIET_DELTA);
  const isRisingStrip = delta > 0 && isBigRise && (hasRecentSlope ? isUp : true);
  const isFallingStrip = delta <= -MOVE_DELTA && (hasRecentSlope ? isDown : true);
  const isContinuing = delta >= 0 ? isUp : isDown;
  const phase = delta >= 0 ? "up" : "down";
  const from = Math.round(baseline.value);
  const to = Math.round(latest.value);
  const label = METRIC_LABEL[metric];
  let sentence = phase === "up"
    ? `${label} ${minutes} 分钟从 ${from}% 到 ${to}%`
    : `${label} 从 ${from}% 回到 ${to}%`;
  if (isContinuing) sentence += phase === "up" ? "，还在涨" : "，还在掉";

  let score = Math.abs(delta);
  if (isRisingStrip && isNear) score = 1000 + latest.value + delta;
  else if (isRisingStrip) score = 500 + delta;
  else if (isFallingStrip) score = 200 + Math.abs(delta);

  let tone: MotionTone = "ink";
  if (phase === "up" && isNear) tone = "warn";

  return {
    metric,
    phase,
    sentence,
    score,
    isStrip: isRisingStrip || isFallingStrip,
    tone,
    key: `${phase}|${metric}|${from}|${to}|${minutes}|${isContinuing ? 1 : 0}`,
  };
}

function quietSpan(samples: MotionSample[]): number {
  let span = 0;
  for (const metric of METRICS) {
    const series = seriesOf(samples, metric);
    if (series.length < 2) continue;
    const latest = series[series.length - 1];
    const baseline = pointAtOrBefore(series, latest.at - WINDOW_MS) ?? series[0];
    const width = latest.at - baseline.at;
    if (width >= MIN_SPAN_MS && width > span) span = width;
  }
  return span;
}

function speak(host: string, motion: HostMotion, key: string): HostMotion {
  const prev = committed.get(host);
  if (prev?.key === key) return { ...motion, sentence: prev.sentence };
  committed.set(host, { key, sentence: motion.sentence });
  return motion;
}

export function hostMotion(host: string, now: number): HostMotion {
  const samples = samplesOf(host, now);
  if (!samples.length) return watching();

  let best: Candidate | null = null;
  let isQuiet = false;
  for (const metric of METRICS) {
    const found = candidateOf(metric, seriesOf(samples, metric));
    if (found === "quiet") isQuiet = true;
    else if (found && found !== "short" && (!best || found.score > best.score)) best = found;
  }

  if (best) {
    return speak(host, {
      phase: best.phase,
      metric: best.metric,
      sentence: best.sentence,
      score: best.score,
      isStrip: best.isStrip,
      tone: best.tone,
    }, best.key);
  }
  if (!isQuiet) return speak(host, watching(), "watching");
  const minutes = Math.max(1, Math.round(quietSpan(samples) / 60_000));
  return speak(host, {
    phase: "quiet",
    metric: null,
    sentence: `过去 ${minutes} 分钟几乎没动`,
    score: 0,
    isStrip: false,
    tone: "muted",
  }, `quiet|${minutes}`);
}

/** 关注分差不多时保持原顺序，避免顶部列表自己跳。 */
export function stabilizeMotionOrder(
  previous: readonly string[],
  ranked: readonly { name: string; score: number }[],
): string[] {
  const scoreOf = new Map(ranked.map((item) => [item.name, item.score]));
  const kept = previous.filter((name) => scoreOf.has(name));
  const seen = new Set(kept);
  const fresh = ranked
    .filter((item) => !seen.has(item.name))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "zh-CN"));
  const next = [...kept];
  for (const item of fresh) {
    const index = next.findIndex((name) => item.score > (scoreOf.get(name) ?? 0) + ORDER_MARGIN);
    next.splice(index < 0 ? next.length : index, 0, item.name);
  }
  let isMoved = true;
  while (isMoved) {
    isMoved = false;
    for (let i = 1; i < next.length; i++) {
      const above = scoreOf.get(next[i - 1]) ?? 0;
      const here = scoreOf.get(next[i]) ?? 0;
      if (here > above + ORDER_MARGIN) {
        const [item] = next.splice(i, 1);
        next.splice(i - 1, 0, item);
        isMoved = true;
      }
    }
  }
  return next;
}

export type MotionStripRow = { name: string; motion: HostMotion };

export function motionStrip(
  names: readonly string[],
  now: number,
  previous: readonly string[],
): { rows: MotionStripRow[]; order: string[]; isCalm: boolean } {
  const spoken = names.map((name) => ({ name, motion: hostMotion(name, now) }));
  const active = spoken.filter((item) => item.motion.isStrip);
  const order = stabilizeMotionOrder(previous, active.map((item) => ({
    name: item.name,
    score: item.motion.score,
  })));
  const byName = new Map(active.map((item) => [item.name, item]));
  const rows: MotionStripRow[] = [];
  for (const name of order) {
    const item = byName.get(name);
    if (item) rows.push(item);
  }
  const isCalm = rows.length === 0 && spoken.some((item) => item.motion.phase !== "watching");
  return { rows: rows.slice(0, 5), order, isCalm };
}

export function motionTool(metric: MotionMetric | null): "monitor" | "disk" {
  return metric === "disk" ? "disk" : "monitor";
}

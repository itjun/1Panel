import { Button } from "@/react/components/ui/button";
import { formatBytes } from "@/utils/format";

export type OverviewProcessRow = {
  pid: number;
  cpu: number;
  rss: number;
  cmd: string;
};

/** 命令第一个词去掉目录，作为名称。内核线程 [kworker/…] 取括号里的程序名。没有命令时为空。 */
export function processProgramName(cmd: string): string {
  const token = cmd.trim().split(/\s+/)[0] || "";
  if (!token) return "";
  const kernel = token.match(/^\[([^/\]]+)/);
  if (kernel) return kernel[1];
  return token.split(/[/\\]/).pop() || "";
}

/** 与进程页同一份列表，按 CPU 从高到低取前 5。CPU 相同保持原顺序。 */
export function topOverviewProcesses(list: OverviewProcessRow[], limit = 5): OverviewProcessRow[] {
  return [...list].sort((a, b) => b.cpu - a.cpu).slice(0, limit);
}

export function HostOverviewProcesses({ phase, rows, onOpenAll }: {
  phase: "loading" | "error" | "ready";
  rows: OverviewProcessRow[];
  onOpenAll: () => void;
}) {
  const isReady = phase === "ready";
  return (
    <section className="flex flex-col gap-2" aria-label="进程">
      <h2 className="text-sm font-semibold text-ink">进程</h2>
      {phase === "loading" ? <p className="text-sm text-muted" role="status">采集中</p> : null}
      {phase === "error" ? <p className="text-sm text-muted" role="status">进程暂时读不到</p> : null}
      {isReady && rows.length === 0 ? <p className="text-sm text-muted" role="status">没有进程</p> : null}
      {isReady && rows.length > 0 ? (
        <table className="w-full table-fixed border-collapse text-left text-sm">
          <thead className="text-xs font-semibold text-muted">
            <tr className="h-table-head border-b border-line">
              <th className="w-[18%] px-3 font-semibold">名称</th>
              <th className="w-[12%] px-3 font-semibold">CPU</th>
              <th className="w-[16%] px-3 font-semibold">内存</th>
              <th className="px-3 font-semibold">命令</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const name = processProgramName(row.cmd) || "—";
              const command = row.cmd.trim() || "—";
              return (
                <tr key={row.pid} className="h-table-row border-b border-line">
                  <td className="max-w-0 px-3">
                    <span className="block truncate" data-tip={name === "—" ? undefined : name} data-tip-overflow="">{name}</span>
                  </td>
                  <td className="px-3 font-mono tabular-nums">{Number.isFinite(row.cpu) ? row.cpu.toFixed(1) : "—"}</td>
                  <td className="px-3 font-mono tabular-nums">{Number.isFinite(row.rss) ? formatBytes(row.rss) : "—"}</td>
                  <td className="max-w-0 px-3">
                    <span className="block truncate" data-tip={command === "—" ? undefined : command} data-tip-overflow="">{command}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}
      {isReady ? <Button variant="ghost" size="sm" className="self-start" onClick={onOpenAll}>全部进程</Button> : null}
    </section>
  );
}

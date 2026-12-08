import { useEffect, useRef, useSyncExternalStore } from "react";
import { api } from "@/api";
import { HostCardPoller } from "@/utils/hostCardPoller";

const poller = new HostCardPoller((host, isDetailsIncluded) => api.getHostCardSnapshot(host, isDetailsIncluded));

type HostCardWatch = { names: string[]; visible: string[] | null };
const watches = new Map<symbol, HostCardWatch>();
let activeHolders = 0;

function applyWatches() {
  const names = new Set<string>();
  const visible = new Set<string>();
  let isAllVisible = false;
  for (const watch of watches.values()) {
    for (const name of watch.names) names.add(name);
    if (watch.visible == null) isAllVisible = true;
    else for (const name of watch.visible) visible.add(name);
  }
  poller.setHosts([...names]);
  poller.setVisible(isAllVisible ? null : [...visible]);
}

function syncActive() {
  poller.setActive(activeHolders > 0 && document.visibilityState !== "hidden");
}

export function useHostCards(names: string[], visibleNames?: string[]) {
  const watchId = useRef(Symbol());
  const key = JSON.stringify([...new Set(names)].sort());
  const visibleKey = visibleNames ? JSON.stringify([...new Set(visibleNames)].sort()) : null;
  const store = useSyncExternalStore(poller.subscribe, poller.getSnapshot, poller.getSnapshot);
  useEffect(() => {
    watches.set(watchId.current, {
      names: JSON.parse(key) as string[],
      visible: visibleKey ? JSON.parse(visibleKey) as string[] : null,
    });
    applyWatches();
    return () => {
      watches.delete(watchId.current);
      applyWatches();
    };
  }, [key, visibleKey]);
  useEffect(() => {
    activeHolders += 1;
    document.addEventListener("visibilitychange", syncActive);
    syncActive();
    return () => {
      activeHolders -= 1;
      document.removeEventListener("visibilitychange", syncActive);
      syncActive();
    };
  }, []);
  return store;
}

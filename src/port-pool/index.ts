import type { PortPool, PortRange } from "../types/index.js";

/** 分配规则：从端口池区间起点（9200）起按顺序找第一个未占用的端口，不超过区间终点（9300） */
export function allocatePort(pool: PortPool): number | null {
  for (const range of pool.ranges) {
    for (let p = range.start; p <= range.end; p++) {
      if (!pool.allocated[p]) {
        return p;
      }
    }
  }
  return null;
}

/** 释放端口（仅当当前占用者为指定 proxy_id 时释放） */
export function releasePort(pool: PortPool, port: number, proxyId: string): void {
  if (pool.allocated[port] === proxyId) {
    delete pool.allocated[port];
  }
}

/** 端口是否在任意一个区间内 */
export function isPortInRanges(pool: PortPool, port: number): boolean {
  return pool.ranges.some((r) => port >= r.start && port <= r.end);
}

/** 获取端口池展示用状态 */
export function getPortPoolState(pool: PortPool) {
  const allocatedList = Object.entries(pool.allocated).map(([port, proxyId]) => ({
    port: Number(port),
    proxyId,
  }));
  return {
    ranges: pool.ranges,
    allocated: allocatedList,
  };
}

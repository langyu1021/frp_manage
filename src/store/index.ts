import { readFile, writeFile, mkdir } from "fs/promises";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { AppState, CommonConfig, Proxy, PortPool } from "../types/index.js";
import { DEFAULT_COMMON, DEFAULT_PORT_POOL } from "../types/index.js";
import { allocatePort, releasePort, isPortInRanges, getPortPoolState as getPortPoolStateInternal } from "../port-pool/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "..", "data");
const STATE_FILE = join(DATA_DIR, "state.json");

function defaultState(): AppState {
  return {
    common: { ...DEFAULT_COMMON },
    proxies: [],
    portPool: JSON.parse(JSON.stringify(DEFAULT_PORT_POOL)),
  };
}

async function ensureDataDir(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
}

async function loadState(): Promise<AppState> {
  await ensureDataDir();
  try {
    const raw = await readFile(STATE_FILE, "utf-8");
    const state = JSON.parse(raw) as AppState;
    if (!state.portPool?.ranges) state.portPool = JSON.parse(JSON.stringify(DEFAULT_PORT_POOL));
    if (!state.portPool?.allocated) state.portPool.allocated = {};
    if (!state.overseasCommon) {
      state.overseasCommon = { ...DEFAULT_COMMON };
    }
    return state;
  } catch {
    return defaultState();
  }
}

async function saveState(state: AppState): Promise<void> {
  await ensureDataDir();
  await writeFile(STATE_FILE, JSON.stringify(state, null, 2), "utf-8");
}

/** 获取完整状态 */
export async function getState(): Promise<AppState> {
  return loadState();
}

/** 导入前清空：仅保留 common 与 portPool.ranges，清空代理与端口占用（供脚本全量导入用） */
export async function resetForImport(common: CommonConfig, portRanges: { start: number; end: number }[]): Promise<void> {
  const state = await loadState();
  state.common = common;
  state.proxies = [];
  state.portPool = { ranges: portRanges.map((r) => ({ start: r.start, end: r.end })), allocated: {} };
  await saveState(state);
}

/** 更新公共配置 */
export async function setCommonConfig(common: Partial<CommonConfig>): Promise<CommonConfig> {
  const state = await loadState();
  state.common = { ...state.common, ...common };
  await saveState(state);
  return state.common;
}

/** 获取公共配置 */
export async function getCommonConfig(): Promise<CommonConfig> {
  const state = await loadState();
  return state.common;
}

/** 获取国外公共配置 */
export async function getOverseasCommonConfig(): Promise<CommonConfig> {
  const state = await loadState();
  return state.overseasCommon!;
}

/** 更新国外公共配置 */
export async function setOverseasCommonConfig(common: Partial<CommonConfig>): Promise<CommonConfig> {
  const state = await loadState();
  state.overseasCommon = { ...state.overseasCommon!, ...common };
  await saveState(state);
  return state.overseasCommon;
}

/** 列出所有代理 */
export async function listProxies(): Promise<Proxy[]> {
  const state = await loadState();
  return state.proxies;
}

/** 根据 id 获取代理 */
export async function getProxy(id: string): Promise<Proxy | null> {
  const state = await loadState();
  return state.proxies.find((p) => p.id === id) ?? null;
}

/** 根据 name 获取代理 */
export async function getProxyByName(name: string): Promise<Proxy | null> {
  const state = await loadState();
  return state.proxies.find((p) => p.name === name) ?? null;
}

/** 新增代理；若 remote_port 为 null 则从端口池分配 */
type ProxyInput = Pick<Proxy, "name" | "type" | "local_ip" | "local_port" | "enabled"> & {
  remote_port?: number | null;
  custom_domains?: string[];
  server?: "domestic" | "overseas";
};

export async function addProxy(proxy: ProxyInput): Promise<Proxy> {
  const state = await loadState();
  const id = crypto.randomUUID();
  const dup = state.proxies.find((p) => p.local_port === proxy.local_port);
  if (dup) throw new Error(`本地端口 ${proxy.local_port} 已被代理「${dup.name}」占用`);
  const isOverseas = proxy.server === "overseas";
  let remote_port = proxy.remote_port ?? null;
  if (!isOverseas) {
    if (remote_port == null) {
      const allocated = allocatePort(state.portPool);
      if (allocated == null) throw new Error("端口池已满或未配置可用区间");
      remote_port = allocated;
      state.portPool.allocated[allocated] = id;
    } else {
      const portNum = remote_port as number;
      if (!isPortInRanges(state.portPool, portNum))
        throw new Error(`端口 ${portNum} 不在可用端口池范围内`);
      const existing = state.portPool.allocated[portNum];
      if (existing && existing !== id) throw new Error(`端口 ${portNum} 已被占用`);
      state.portPool.allocated[portNum] = id;
    }
  }
  const newProxy: Proxy = {
    id,
    name: proxy.name,
    type: proxy.type,
    local_ip: proxy.local_ip,
    local_port: proxy.local_port,
    remote_port: remote_port as number,
    enabled: proxy.enabled,
    server: isOverseas ? "overseas" : "domestic",
  };
  if (Array.isArray(proxy.custom_domains) && proxy.custom_domains.length)
    newProxy.custom_domains = proxy.custom_domains;
  state.proxies.push(newProxy);
  await saveState(state);
  return newProxy;
}

/** 更新代理；可改 remote_port，会同步端口池占用 */
export async function updateProxy(id: string, patch: Partial<Proxy>): Promise<Proxy | null> {
  const state = await loadState();
  const idx = state.proxies.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  const old = state.proxies[idx];
  if (patch.local_port !== undefined && patch.local_port !== old.local_port) {
    const dup = state.proxies.find((p) => p.id !== id && p.local_port === patch.local_port);
    if (dup) throw new Error(`本地端口 ${patch.local_port} 已被代理「${dup.name}」占用`);
  }
  if (patch.remote_port !== undefined) {
    if (old.remote_port != null) releasePort(state.portPool, old.remote_port, id);
    let newPort = patch.remote_port;
    if (newPort == null) {
      newPort = allocatePort(state.portPool);
      if (newPort == null) throw new Error("端口池已满或未配置可用区间");
    } else {
      if (!isPortInRanges(state.portPool, newPort))
        throw new Error(`端口 ${newPort} 不在可用端口池范围内`);
      const existing = state.portPool.allocated[newPort];
      if (existing && existing !== id) throw new Error(`端口 ${newPort} 已被占用`);
      state.portPool.allocated[newPort] = id;
    }
    (patch as Proxy).remote_port = newPort;
  }
  state.proxies[idx] = { ...old, ...patch, id };
  await saveState(state);
  return state.proxies[idx];
}

/** 删除代理并释放端口 */
export async function removeProxy(id: string): Promise<boolean> {
  const state = await loadState();
  const idx = state.proxies.findIndex((p) => p.id === id);
  if (idx === -1) return false;
  const old = state.proxies[idx];
  if (old.remote_port != null) releasePort(state.portPool, old.remote_port, id);
  state.proxies.splice(idx, 1);
  await saveState(state);
  return true;
}

/** 启用/禁用代理（仅改 enabled） */
export async function setProxyEnabled(id: string, enabled: boolean): Promise<Proxy | null> {
  return updateProxy(id, { enabled });
}

/** 获取端口池状态（区间 + 已分配列表） */
export async function getPortPool(): Promise<PortPool> {
  const state = await loadState();
  return state.portPool;
}

/** 设置端口池区间（不改变已分配；新区间需与已分配端口兼容） */
export async function setPortPoolRanges(ranges: { start: number; end: number }[]): Promise<PortPool> {
  const state = await loadState();
  state.portPool.ranges = ranges.map((r) => ({ start: r.start, end: r.end }));
  await saveState(state);
  return state.portPool;
}

/** 获取端口池状态（用于展示：区间 + 已分配端口列表） */
export async function getPortPoolStateForApi() {
  const state = await loadState();
  return getPortPoolStateInternal(state.portPool);
}

/** 获取配置的 frpc 可执行文件路径 */
export async function getFrpcPath(): Promise<string | undefined> {
  const state = await loadState();
  return state.frpcPath;
}

/** 设置 frpc 可执行文件路径（如 C:\\path\\to\\frpc.exe） */
export async function setFrpcPath(path: string): Promise<void> {
  const state = await loadState();
  state.frpcPath = path;
  await saveState(state);
}

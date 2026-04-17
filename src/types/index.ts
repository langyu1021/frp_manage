/**
 * 公共配置（对应 frpc [common]）
 */
export interface CommonConfig {
  server_addr: string;
  server_port: number;
  auth_type: "token" | "user";
  token?: string;
  user?: string;
  password?: string;
  log_level?: string;
  log_file?: string;
  pool_count?: number;
}

/**
 * 单条代理（端口映射）
 */
export type ProxyType = "tcp" | "udp" | "http" | "https" | "stcp" | "xtcp";

export interface Proxy {
  id: string;
  name: string;
  type: ProxyType;
  local_ip: string;
  local_port: number;
  remote_port: number | null;
  custom_domains?: string[];
  enabled: boolean;
  server?: "domestic" | "overseas";
  [key: string]: unknown;
}

/**
 * 端口池：可用区间 + 已分配映射
 */
export interface PortRange {
  start: number;
  end: number;
}

export interface PortPool {
  ranges: PortRange[];
  allocated: Record<number, string>; // port -> proxy_id
}

/**
 * 完整应用状态（持久化）
 */
export interface AppState {
  common: CommonConfig;
  overseasCommon?: CommonConfig;
  proxies: Proxy[];
  portPool: PortPool;
  currentProject?: string;
  frpcPath?: string;
}

export const DEFAULT_COMMON: CommonConfig = {
  server_addr: "0.0.0.0",
  server_port: 7000,
  auth_type: "token",
  token: "",
  log_level: "info",
  log_file: "",
};

export const DEFAULT_PORT_POOL: PortPool = {
  ranges: [{ start: 10000, end: 10100 }],
  allocated: {},
};

import ini from "ini";
import type { CommonConfig, Proxy } from "../types/index.js";

/**
 * 根据公共配置 + 已启用的代理列表生成 frpc.ini 内容（兼容 frp v0.52+）
 */
export function generateFrpcIni(common: CommonConfig, proxies: Proxy[]): string {
  const enabled = proxies.filter((p) => p.enabled && p.remote_port != null);
  const obj: Record<string, Record<string, unknown>> = {
    common: {
      server_addr: common.server_addr,
      server_port: common.server_port,
      log_level: common.log_level ?? "info",
      ...(common.log_file ? { log_file: common.log_file } : {}),
      ...(common.pool_count != null ? { pool_count: common.pool_count } : {}),
    },
  };

  if (common.auth_type === "token" && common.token) {
    obj.common.auth_token = common.token;
    obj.common.token = common.token;
  } else if (common.auth_type === "user" && common.user) {
    obj.common.user = common.user;
    if (common.password) obj.common.password = common.password;
  }

  for (const p of enabled) {
    const section: Record<string, unknown> = {
      type: p.type,
      local_ip: p.local_ip || "127.0.0.1",
      local_port: p.local_port,
      remote_port: p.remote_port,
    };
    if (p.custom_domains?.length) {
      section.custom_domains = p.custom_domains.join(",");
    }
    obj[p.name] = section;
  }

  return ini.stringify(obj);
}

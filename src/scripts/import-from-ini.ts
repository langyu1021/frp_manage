/**
 * 从指定目录下的 frpc*.ini / frcp*.ini 导入配置到 Frp Manager
 * 用法: node dist/scripts/import-from-ini.js <目录路径>
 * 导入后所有代理均为「未启用」，由用户手动选择启动。
 */
import { readdir, readFile } from "fs/promises";
import { join } from "path";
import ini from "ini";
import * as store from "../store/index.js";
import type { CommonConfig } from "../types/index.js";
import type { ProxyType } from "../types/index.js";

const dir = process.argv[2];
if (!dir) {
  console.error("用法: node import-from-ini.js <ini所在目录>");
  process.exit(1);
}

function parseIniContent(content: string): Record<string, Record<string, string>> {
  const parsed = ini.parse(content) as Record<string, Record<string, string>>;
  return parsed;
}

function toNumber(v: string | undefined): number | undefined {
  if (v === undefined || v === "") return undefined;
  const n = parseInt(v.trim(), 10);
  return Number.isNaN(n) ? undefined : n;
}

async function main() {
  const files = await readdir(dir);
  const iniFiles = files.filter(
    (f) => f.toLowerCase().endsWith(".ini") && (f.toLowerCase().startsWith("frpc") || f.toLowerCase().startsWith("frcp"))
  );
  if (iniFiles.length === 0) {
    console.error("未找到 frpc*.ini / frcp*.ini 文件");
    process.exit(1);
  }

  const allProxies: Array<{ name: string; type: string; local_ip: string; local_port: number; remote_port: number; custom_domains?: string[] }> = [];
  let firstCommon: CommonConfig | null = null;
  const nameCount = new Map<string, number>();

  for (const file of iniFiles.sort()) {
    const content = await readFile(join(dir, file), "utf-8");
    const parsed = parseIniContent(content);
    const common = parsed["common"];
    if (common && !firstCommon) {
      const server_port = toNumber(common["server_port"]);
      firstCommon = {
        server_addr: (common["server_addr"] ?? "").trim(),
        server_port: server_port ?? 7000,
        auth_type: common["user"] ? "user" : "token",
        token: common["token"]?.trim(),
        user: common["user"]?.trim(),
        password: common["password"]?.trim(),
        log_level: common["log_level"]?.trim() || "info",
      };
    }
    for (const [section, values] of Object.entries(parsed)) {
      if (section === "common" || !values || typeof values !== "object") continue;
      const type = (values["type"] ?? "tcp").toLowerCase();
      const local_port = toNumber(values["local_port"]);
      const remote_port = toNumber(values["remote_port"]);
      if (local_port == null || remote_port == null) continue;
      const local_ip = (values["local_ip"] ?? "127.0.0.1").trim();
      let name = section.trim();
      const count = (nameCount.get(name) ?? 0) + 1;
      nameCount.set(name, count);
      if (count > 1) name = `${name}_${local_port}_${count}`;
      const custom_domains = values["custom_domains"]
        ? values["custom_domains"].split(",").map((s) => s.trim()).filter(Boolean)
        : undefined;
      allProxies.push({
        name,
        type: type as ProxyType,
        local_ip,
        local_port,
        remote_port,
        ...(custom_domains?.length ? { custom_domains } : {}),
      });
    }
  }

  if (!firstCommon) {
    console.error("未找到 [common] 配置");
    process.exit(1);
  }

  const remotePorts = [...new Set(allProxies.map((p) => p.remote_port))];
  const minP = Math.min(...remotePorts);
  const maxP = Math.max(...remotePorts);
  const portRanges = [{ start: Math.max(1, minP - 50), end: maxP + 50 }];

  console.log("清空现有数据并设置公共配置与端口池…");
  await store.resetForImport(firstCommon, portRanges);

  const usedRemote = new Set<number>();
  console.log("导入代理（均为未启用）:", allProxies.length, "条");
  for (const p of allProxies) {
    let remote_port: number | null = p.remote_port;
    if (usedRemote.has(p.remote_port)) {
      remote_port = null;
      console.log("  (远程端口", p.remote_port, "已占用，改为自动分配)");
    } else {
      usedRemote.add(p.remote_port);
    }
    const added = await store.addProxy({
      name: p.name,
      type: p.type as ProxyType,
      local_ip: p.local_ip,
      local_port: p.local_port,
      remote_port,
      custom_domains: p.custom_domains,
      enabled: false,
    });
    console.log("  -", added.name, added.type, added.local_port, "->", added.remote_port);
  }
  console.log("导入完成。请到 Web 界面或通过 API 按需启用要使用的端口映射后再启动 frpc。");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

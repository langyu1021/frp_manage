/**
 * Frp 管理工具 MCP Server：将本地 API 封装为 tools，供 Cursor 等 AI 调用
 * 使用前请先启动 API 服务：npm run api 或 node dist/index.js
 */
import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE = process.env.FRP_MANAGER_API_URL || "http://127.0.0.1:38472";
const API_KEY = process.env.FRP_MANAGER_API_KEY;

async function api(method: string, path: string, body?: unknown): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (API_KEY) headers["Authorization"] = `Bearer ${API_KEY}`;
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : undefined;
    if (!res.ok) return { ok: false, error: data?.error || res.statusText };
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

function textContent(msg: string) {
  return { content: [{ type: "text" as const, text: msg }] };
}

const server = new McpServer({
  name: "frp-manager",
  version: "0.1.0",
});

// ---------- 代理列表 ----------
server.registerTool(
  "frp_list_proxies",
  {
    description: "列出所有 frp 代理（端口映射），包含名称、类型、本地/远程端口、是否启用",
    inputSchema: z.object({}),
  },
  async () => {
    const r = await api("GET", "/api/proxies");
    if (!r.ok) return textContent(`失败: ${r.error}`);
    const list = (r.data as { proxies: unknown[] })?.proxies ?? [];
    return textContent(JSON.stringify(list, null, 2));
  }
);

// ---------- 启用/禁用 ----------
server.registerTool(
  "frp_enable_proxy",
  {
    description: "启用指定 id 的代理，使其参与下次启动",
    inputSchema: z.object({ proxy_id: z.string().describe("代理 id") }),
  },
  async ({ proxy_id }) => {
    const r = await api("POST", `/api/proxies/${proxy_id}/enable`);
    if (!r.ok) return textContent(`失败: ${r.error}`);
    return textContent("已启用");
  }
);

server.registerTool(
  "frp_disable_proxy",
  {
    description: "禁用指定 id 的代理",
    inputSchema: z.object({ proxy_id: z.string().describe("代理 id") }),
  },
  async ({ proxy_id }) => {
    const r = await api("POST", `/api/proxies/${proxy_id}/disable`);
    if (!r.ok) return textContent(`失败: ${r.error}`);
    return textContent("已禁用");
  }
);

// ---------- 删除代理 ----------
server.registerTool(
  "frp_delete_proxy",
  {
    description: "删除指定 id 的代理（规则），删除后该端口会退回端口池",
    inputSchema: z.object({ proxy_id: z.string().describe("代理 id") }),
  },
  async ({ proxy_id }) => {
    const r = await api("DELETE", `/api/proxies/${proxy_id}`);
    if (!r.ok) return textContent(`失败: ${r.error}`);
    return textContent("已删除");
  }
);

// ---------- 启停 frpc ----------
server.registerTool(
  "frp_start",
  {
    description: "按当前已启用的代理生成配置并启动 frpc 进程",
    inputSchema: z.object({
      frpc_path: z.string().optional().describe("frpc 可执行文件路径，默认 frpc"),
    }),
  },
  async (args) => {
    const r = await api("POST", "/api/frpc/start", { frpcPath: args?.frpc_path });
    if (!r.ok) return textContent(`启动失败: ${r.error}`);
    const d = r.data as { configPath?: string };
    return textContent(`已启动，配置: ${d?.configPath ?? ""}`);
  }
);

server.registerTool(
  "frp_stop",
  {
    description: "停止当前运行的 frpc 进程",
    inputSchema: z.object({}),
  },
  async () => {
    const r = await api("POST", "/api/frpc/stop");
    if (!r.ok) return textContent(`停止失败: ${r.error}`);
    return textContent("已停止");
  }
);

server.registerTool(
  "frp_get_status",
  {
    description: "获取 frpc 运行状态与当前生成配置路径",
    inputSchema: z.object({}),
  },
  async () => {
    const r = await api("GET", "/api/frpc/status");
    if (!r.ok) return textContent(`请求失败: ${r.error}`);
    return textContent(JSON.stringify(r.data, null, 2));
  }
);

// ---------- 端口池 ----------
server.registerTool(
  "frp_get_port_pool",
  {
    description: "查询端口池：可用区间与已分配端口列表",
    inputSchema: z.object({}),
  },
  async () => {
    const r = await api("GET", "/api/port-pool");
    if (!r.ok) return textContent(`失败: ${r.error}`);
    return textContent(JSON.stringify(r.data, null, 2));
  }
);

server.registerTool(
  "frp_set_port_pool_ranges",
  {
    description: "设置端口池可用区间，例如 [{ start: 10000, end: 10100 }]",
    inputSchema: z.object({
      ranges: z.array(z.object({ start: z.number(), end: z.number() })).describe("端口区间列表"),
    }),
  },
  async ({ ranges }) => {
    const r = await api("PUT", "/api/port-pool/ranges", { ranges });
    if (!r.ok) return textContent(`失败: ${r.error}`);
    return textContent(JSON.stringify(r.data, null, 2));
  }
);

// ---------- 新增代理 ----------
server.registerTool(
  "frp_add_proxy",
  {
    description: "新增一条代理；不填 remote_port 则从端口池自动分配",
    inputSchema: z.object({
      name: z.string().describe("代理名称，如 web、ssh"),
      type: z.enum(["tcp", "udp", "http", "https"]).default("tcp"),
      local_port: z.number().describe("本地端口"),
      local_ip: z.string().optional().default("127.0.0.1"),
      remote_port: z.number().optional().describe("远程端口，不填则自动分配"),
      enabled: z.boolean().optional().default(true),
    }),
  },
  async (args) => {
    const r = await api("POST", "/api/proxies", {
      name: args.name,
      type: args.type ?? "tcp",
      local_ip: args.local_ip ?? "127.0.0.1",
      local_port: args.local_port,
      remote_port: args.remote_port ?? null,
      enabled: args.enabled ?? true,
    });
    if (!r.ok) return textContent(`失败: ${r.error}`);
    return textContent(JSON.stringify(r.data, null, 2));
  }
);

// ---------- 公共配置 ----------
server.registerTool(
  "frp_get_common_config",
  {
    description: "获取 frp 公共配置（服务端地址、端口、认证等）",
    inputSchema: z.object({}),
  },
  async () => {
    const r = await api("GET", "/api/common");
    if (!r.ok) return textContent(`失败: ${r.error}`);
    return textContent(JSON.stringify(r.data, null, 2));
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

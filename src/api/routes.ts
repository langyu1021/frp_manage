import { Router } from "express";
import path from "path";
import * as store from "../store/index.js";
import * as frpc from "../process/frpc.js";
import * as overseasFrpc from "../process/frpc-overseas.js";
import * as auth from "../auth.js";
import type { CommonConfig, Proxy, ProxyType } from "../types/index.js";

const router = Router();

// ---------- 登录（无需鉴权） ----------
router.post("/auth/login", async (req, res) => {
  try {
    await auth.ensureAdminConfig();
    const { username, password } = req.body as { username?: string; password?: string };
    if (!username || !password) {
      return res.status(400).json({ error: "请输入账号和密码" });
    }
    const ok = await auth.validateLogin(username, password);
    if (!ok) return res.status(401).json({ error: "账号或密码错误" });
    const token = auth.createToken(username);
    res.json({ success: true, token });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

router.get("/auth/check", auth.requireAuth, async (_req, res) => {
  res.json({ ok: true });
});

router.post("/auth/logout", (req, res) => {
  const t = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (t) auth.logoutToken(t);
  res.json({ success: true });
});

router.use(auth.requireAuth);

// ---------- 公共配置 ----------
router.get("/common", async (_req, res) => {
  try {
    const common = await store.getCommonConfig();
    res.json(common);
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

router.put("/common", async (req, res) => {
  try {
    const common = await store.setCommonConfig(req.body as Partial<CommonConfig>);
    res.json(common);
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// ---------- 国外公共配置 ----------
router.get("/overseas-common", async (_req, res) => {
  try {
    const common = await store.getOverseasCommonConfig();
    res.json(common);
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

router.put("/overseas-common", async (req, res) => {
  try {
    const common = await store.setOverseasCommonConfig(req.body as Partial<CommonConfig>);
    res.json(common);
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// ---------- 代理 ----------
router.get("/proxies", async (_req, res) => {
  try {
    const list = await store.listProxies();
    res.json({ proxies: list });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

router.get("/proxies/:id", async (req, res) => {
  try {
    const p = await store.getProxy(req.params.id);
    if (!p) return res.status(404).json({ error: "Not found" });
    res.json(p);
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

router.post("/proxies", async (req, res) => {
  try {
    const b = req.body as Record<string, unknown>;
    const name = typeof b.name === "string" ? b.name : "";
    const local_port = typeof b.local_port === "number" ? b.local_port : undefined;
    if (!name || local_port == null) {
      return res.status(400).json({ error: "name and local_port required" });
    }
    const proxy = await store.addProxy({
      name,
      type: (typeof b.type === "string" ? b.type : "tcp") as ProxyType,
      local_ip: typeof b.local_ip === "string" ? b.local_ip : "127.0.0.1",
      local_port,
      remote_port: typeof b.remote_port === "number" ? b.remote_port : null,
      custom_domains: Array.isArray(b.custom_domains) ? (b.custom_domains as string[]) : undefined,
      enabled: typeof b.enabled === "boolean" ? b.enabled : true,
      server: b.server === "overseas" ? "overseas" : "domestic",
    });
    res.status(201).json(proxy);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

router.patch("/proxies/:id", async (req, res) => {
  try {
    const p = await store.updateProxy(req.params.id, req.body);
    if (!p) return res.status(404).json({ error: "Not found" });
    res.json(p);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

router.delete("/proxies/:id", async (req, res) => {
  try {
    const ok = await store.removeProxy(req.params.id);
    if (!ok) return res.status(404).json({ error: "Not found" });
    res.status(204).send();
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

router.post("/proxies/:id/enable", async (req, res) => {
  try {
    const p = await store.setProxyEnabled(req.params.id, true);
    if (!p) return res.status(404).json({ error: "Not found" });
    res.json(p);
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

router.post("/proxies/:id/disable", async (req, res) => {
  try {
    const p = await store.setProxyEnabled(req.params.id, false);
    if (!p) return res.status(404).json({ error: "Not found" });
    res.json(p);
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// ---------- 端口池 ----------
router.get("/port-pool", async (_req, res) => {
  try {
    const state = await store.getPortPoolStateForApi();
    res.json(state);
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

router.put("/port-pool/ranges", async (req, res) => {
  try {
    const ranges = req.body?.ranges as { start: number; end: number }[] | undefined;
    if (!Array.isArray(ranges)) return res.status(400).json({ error: "ranges array required" });
    const pool = await store.setPortPoolRanges(ranges);
    res.json(pool);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

// ---------- frpc 启停 ----------
router.post("/frpc/start", async (req, res) => {
  try {
    const common = await store.getCommonConfig();
    const allProxies = await store.listProxies();
    const proxies = allProxies.filter((p) => (p.server || "domestic") === "domestic");
    const defaultLocal = path.join(
      process.cwd(),
      "frp",
      process.platform === "win32" ? "frpc.exe" : "frpc"
    );
    const frpcPath =
      (req.body?.frpcPath as string) ||
      (await store.getFrpcPath()) ||
      process.env.FRPC_PATH ||
      defaultLocal;
    const result = await frpc.startFrpc(common, proxies, frpcPath);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }
    res.json({ success: true, configPath: result.configPath });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

router.post("/frpc/stop", async (_req, res) => {
  const result = frpc.stopFrpc();
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  res.json({ success: true });
});

router.get("/frpc/status", async (_req, res) => {
  const frpcPath = await store.getFrpcPath();
  res.json({
    running: frpc.isFrpcRunning(),
    configPath: frpc.getGeneratedConfigPath(),
    frpcPath: frpcPath ?? null,
  });
});

// ---------- 国外 frpc 启停 ----------
router.post("/frpc-overseas/start", async (req, res) => {
  try {
    const overseasCommon = await store.getOverseasCommonConfig();
    const allProxies = await store.listProxies();
    const overseasProxies = allProxies.filter((p) => p.server === "overseas");
    const defaultLocal = path.join(
      process.cwd(),
      "frp",
      process.platform === "win32" ? "frpc.exe" : "frpc"
    );
    const frpcPath =
      (req.body?.frpcPath as string) ||
      (await store.getFrpcPath()) ||
      process.env.FRPC_PATH ||
      defaultLocal;
    const result = await overseasFrpc.startOverseasFrpc(overseasCommon, overseasProxies, frpcPath);
    if (!result.success) {
      return res.status(400).json({ error: result.error });
    }
    res.json({ success: true, configPath: result.configPath });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

router.post("/frpc-overseas/stop", async (_req, res) => {
  const result = overseasFrpc.stopOverseasFrpc();
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  res.json({ success: true });
});

router.get("/frpc-overseas/status", async (_req, res) => {
  res.json({
    running: overseasFrpc.isOverseasFrpcRunning(),
    configPath: overseasFrpc.getOverseasConfigPath(),
  });
});

router.get("/settings", async (_req, res) => {
  try {
    const frpcPath = await store.getFrpcPath();
    res.json({ frpcPath: frpcPath ?? null });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

router.put("/settings", async (req, res) => {
  try {
    const path = req.body?.frpcPath as string | undefined;
    if (path !== undefined) await store.setFrpcPath(path);
    const frpcPath = await store.getFrpcPath();
    res.json({ frpcPath: frpcPath ?? null });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

export default router;

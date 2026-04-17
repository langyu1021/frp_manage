import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import { readFile, writeFile, mkdir } from "fs/promises";
import { randomBytes } from "crypto";
import { fileURLToPath } from "url";
import router from "./api/routes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", "data");
const API_KEY_FILE = path.join(DATA_DIR, "api-key.json");

async function ensureApiKey(): Promise<void> {
  if (process.env.FRP_MANAGER_API_KEY) return;
  await mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await readFile(API_KEY_FILE, "utf-8");
    const o = JSON.parse(raw) as { apiKey?: string };
    if (o?.apiKey) {
      process.env.FRP_MANAGER_API_KEY = o.apiKey;
      return;
    }
  } catch {
    /* ignore */
  }
  const apiKey = randomBytes(32).toString("hex");
  await writeFile(API_KEY_FILE, JSON.stringify({ apiKey }, null, 2), "utf-8");
  process.env.FRP_MANAGER_API_KEY = apiKey;
}

const PORT = Number(process.env.FRP_MANAGER_PORT) || 38472;
const app = express();

app.use(cors());
app.use(express.json());
app.use("/api", router);
app.use("/", express.static(path.join(__dirname, "..", "public")));

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

ensureApiKey().then(() => {
  app.listen(PORT, "127.0.0.1", () => {
  console.log(`Frp Manager: http://127.0.0.1:${PORT} (API + Web 管理)`);
  console.log(`  - GET  /api/common, PUT /api/common`);
  console.log(`  - GET  /api/proxies, POST /api/proxies, PATCH/DELETE /api/proxies/:id`);
  console.log(`  - POST /api/proxies/:id/enable, /api/proxies/:id/disable`);
  console.log(`  - GET  /api/port-pool, PUT /api/port-pool/ranges`);
  console.log(`  - POST /api/frpc/start, POST /api/frpc/stop, GET /api/frpc/status`);
  });
}).catch((err) => {
  console.error("Failed to load API key:", err);
  process.exit(1);
});

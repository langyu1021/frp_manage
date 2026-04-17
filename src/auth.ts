import { readFile, writeFile, mkdir } from "fs/promises";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import type { Request, Response, NextFunction } from "express";
import { randomBytes } from "crypto";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "data");
const ADMIN_FILE = join(DATA_DIR, "admin.json");

export interface AdminConfig {
  username: string;
  password: string;
}

const DEFAULT_ADMIN: AdminConfig = {
  username: process.env.ADMIN_USERNAME || "admin",
  password: process.env.ADMIN_PASSWORD || "changeme",
};

const tokens = new Map<string, string>();

async function ensureDataDir(): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
}

export async function getAdminConfig(): Promise<AdminConfig | null> {
  await ensureDataDir();
  try {
    const raw = await readFile(ADMIN_FILE, "utf-8");
    const c = JSON.parse(raw) as AdminConfig;
    return c && c.username ? c : null;
  } catch {
    return null;
  }
}

export async function ensureAdminConfig(): Promise<AdminConfig> {
  const c = await getAdminConfig();
  if (c) return c;
  await ensureDataDir();
  await writeFile(ADMIN_FILE, JSON.stringify(DEFAULT_ADMIN, null, 2), "utf-8");
  return DEFAULT_ADMIN;
}

export async function validateLogin(username: string, password: string): Promise<boolean> {
  const c = await getAdminConfig();
  if (!c) return false;
  return c.username === username && c.password === password;
}

export function createToken(username: string): string {
  const token = randomBytes(24).toString("hex");
  tokens.set(token, username);
  return token;
}

export function validateToken(token: string): boolean {
  return tokens.has(token);
}

export function getUsernameFromToken(token: string): string | undefined {
  return tokens.get(token);
}

export function logoutToken(token: string): void {
  tokens.delete(token);
}

function getBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) return auth.slice(7);
  return null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const apiKey = process.env.FRP_MANAGER_API_KEY;
  if (apiKey) {
    const auth = req.headers.authorization;
    if (auth === `Bearer ${apiKey}` || auth === apiKey) {
      next();
      return;
    }
  }
  const token = getBearerToken(req);
  if (token && validateToken(token)) {
    next();
    return;
  }
  res.status(401).json({ error: "未登录或登录已过期" });
}

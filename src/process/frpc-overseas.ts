import { spawn, type ChildProcess } from "child_process";
import { writeFile, unlink, mkdir } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import { fileURLToPath } from "url";
import { dirname } from "path";
import type { CommonConfig, Proxy } from "../types/index.js";
import { generateFrpcIni } from "../config/generate.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, "..", "..");
const FRP_DIR = join(tmpdir(), "frp-manager");
const CONFIG_FILENAME = "frpc_overseas.generated.ini";
const PID_FILE = join(FRP_DIR, "frpc-overseas.pid");

let child: ChildProcess | null = null;
let configPath: string | null = null;

function getDefaultFrpcPath(): string {
  return join(PROJECT_ROOT, "frp", process.platform === "win32" ? "frpc.exe" : "frpc");
}

export async function startOverseasFrpc(
  common: CommonConfig,
  proxies: Proxy[],
  frpcPath?: string
): Promise<{ success: boolean; configPath: string; error?: string }> {
  if (child && !child.killed) {
    return { success: false, configPath: "", error: "国外 frpc 已在运行中" };
  }
  const exe = frpcPath || getDefaultFrpcPath();
  await mkdir(FRP_DIR, { recursive: true });

  const content = generateFrpcIni(common, proxies);
  const cfgPath = join(FRP_DIR, CONFIG_FILENAME);
  configPath = cfgPath;
  await writeFile(cfgPath, content, "utf-8");

  return new Promise((resolve) => {
    const proc = spawn(exe, ["-c", cfgPath], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      shell: process.platform === "win32",
    });
    child = proc;
    let stderr = "";
    proc.stdout?.on("data", () => {});
    proc.stderr?.on("data", (chunk) => { stderr += chunk.toString(); });

    proc.on("error", (err) => {
      child = null;
      resolve({ success: false, configPath: cfgPath, error: err.message });
    });

    proc.on("exit", (code) => {
      child = null;
      unlink(PID_FILE).catch(() => {});
      if (code !== 0 && code != null) {
        resolve({ success: false, configPath: cfgPath, error: stderr.trim() || `进程退出码 ${code}` });
      }
    });

    setTimeout(() => {
      if (child?.killed) return;
      if (child?.pid != null) {
        writeFile(PID_FILE, String(child.pid), "utf-8").catch(() => {});
        resolve({ success: true, configPath: cfgPath });
      }
    }, 800);
  });
}

export function stopOverseasFrpc(): { success: boolean; error?: string } {
  try {
    if (child && !child.killed) {
      child.kill("SIGKILL");
      child = null;
    }
    unlink(PID_FILE).catch(() => {});
    return { success: true };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function isOverseasFrpcRunning(): boolean {
  return child != null && !child.killed;
}

export function getOverseasConfigPath(): string | null {
  return configPath;
}

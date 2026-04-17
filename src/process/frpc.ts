import { spawn, execSync, type ChildProcess } from "child_process";
import { writeFile, unlink } from "fs/promises";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";

const FRP_DIR = join(tmpdir(), "frp-manager");
const PID_FILE = join(FRP_DIR, "frpc.pid");
import type { CommonConfig, Proxy } from "../types/index.js";
import { generateFrpcIni } from "../config/generate.js";

const CONFIG_FILENAME = "frpc.generated.ini";

let child: ChildProcess | null = null;
let configPath: string | null = null;

function killAllFrpc(): void {
  try {
    if (process.platform === "win32") {
      execSync("taskkill /F /IM frpc.exe", { stdio: "ignore" });
    } else {
      execSync("pkill -9 frpc", { stdio: "ignore" });
    }
  } catch {}
  child = null;
}

/**
 * 获取当前生成的配置文件路径（若存在）
 */
export function getGeneratedConfigPath(): string | null {
  return configPath;
}

/**
 * 根据公共配置与已启用代理生成 ini 并启动 frpc
 * @param common 公共配置
 * @param proxies 代理列表（仅 enabled 且 remote_port 不为空的会写入配置）
 * @param frpcPath 可执行文件路径，默认 "frpc"
 */
export async function startFrpc(
  common: CommonConfig,
  proxies: Proxy[],
  frpcPath: string = "frpc"
): Promise<{ success: boolean; configPath: string; error?: string }> {
  killAllFrpc();
  await new Promise((r) => setTimeout(r, 1000));
  const enabled = proxies.filter((p) => p.enabled && p.remote_port != null);
  const content = generateFrpcIni(common, proxies);
  const { mkdir } = await import("fs/promises");
  await mkdir(FRP_DIR, { recursive: true });
  const cfgPath = join(FRP_DIR, CONFIG_FILENAME);
  configPath = cfgPath;
  await writeFile(cfgPath, content, "utf-8");
  return new Promise((resolve) => {
    const proc = spawn(frpcPath, ["-c", cfgPath], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      shell: process.platform === "win32",
    });
    child = proc;
    let stdout = "";
    let stderr = "";
    proc.stdout?.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    proc.stderr?.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    proc.on("error", (err) => {
      child = null;
      resolve({
        success: false,
        configPath: cfgPath,
        error: err.message,
      });
    });
    proc.on("exit", (code) => {
      child = null;
      unlink(PID_FILE).catch(() => {});
      if (code !== 0 && code != null) {
        const out = [stdout, stderr].filter(Boolean).join("\n").trim();
        resolve({
          success: false,
          configPath: cfgPath,
          error: out || `进程退出码 ${code}`,
        });
      }
    });
    // 稍等确认进程未立刻崩溃再返回成功
    setTimeout(() => {
      if (child?.killed) return;
      if (child?.pid != null) {
        writeFile(PID_FILE, String(child.pid), "utf-8").catch(() => {});
        resolve({ success: true, configPath: cfgPath });
      }
    }, 800);
  });
}

/**
 * 停止当前 frpc 进程（含本进程启动的或 PID 文件中记录的进程）
 */
export function stopFrpc(): { success: boolean; error?: string } {
  try {
    killAllFrpc();
    unlink(PID_FILE).catch(() => {});
    return { success: true };
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    return { success: false, error: err };
  }
}

/**
 * 是否正在运行（含本进程启动的或 PID 文件中记录的进程）
 */
export function isFrpcRunning(): boolean {
  if (child != null && !child.killed) return true;
  try {
    if (process.platform === "win32") {
      const out = execSync("tasklist /FI \"IMAGENAME eq frpc.exe\" /NH", { encoding: "utf-8" });
      return out.includes("frpc.exe");
    } else {
      execSync("pgrep frpc", { stdio: "ignore" });
      return true;
    }
  } catch {
    return false;
  }
}

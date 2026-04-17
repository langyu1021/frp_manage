# Frp 内网穿透管理工具

集中管理 frp 配置，支持**多服务器**（国内 + 国外）、按需启用代理、端口池自动分配。提供 **REST API**、**Web 管理界面**与 **MCP**。

## 快速开始

```bash
npm install
npm run build
node dist/index.js
```

浏览器打开 **http://127.0.0.1:38472** 进入 Web 管理界面。

## 配置

### 环境变量

复制 `.env.example` 为 `.env`，按需修改：

```ini
# 默认管理员凭据（首次启动时写入 data/admin.json，之后以 admin.json 为准）
ADMIN_USERNAME=admin
ADMIN_PASSWORD=changeme

# 服务端口（默认 38472）
# FRP_MANAGER_PORT=38472

# API Key（留空则自动生成，存入 data/api-key.json）
# FRP_MANAGER_API_KEY=
```

| 变量 | 说明 |
|------|------|
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | 首次启动时写入 `data/admin.json`，之后以该文件为准 |
| `FRP_MANAGER_PORT` | API 监听端口，默认 38472 |
| `FRP_MANAGER_API_KEY` | API 鉴权密钥，未设置时从 `data/api-key.json` 读取或自动生成 |
| `FRPC_PATH` | frpc 可执行文件路径，未设置时使用 `frpc.exe`（项目根目录） |
| `FRP_MANAGER_API_URL` | MCP 连接 API 的地址，默认 `http://127.0.0.1:38472` |

### frpc 可执行文件

将 `frpc.exe`（或 `frpc`）放在项目根目录，或通过 `FRPC_PATH` 环境变量指定路径。

### 数据文件

| 路径 | 说明 |
|------|------|
| `data/state.json` | 公共配置、代理列表、端口池、国外服务器配置 |
| `data/admin.json` | Web 登录凭据 |
| `data/api-key.json` | API 密钥（首次启动自动生成） |

## 功能

### 多服务器管理

支持国内和国外两套 frps 服务器，各自独立配置和启停：

- 新增代理时选择**目标服务器**（国内 / 国外）
- 国内代理使用端口池自动分配远程端口
- 国外代理不受端口池限制，自由指定远程端口
- 启动时按服务器分组，各自生成独立的 frpc 配置

### 进程管理

- 启动 frpc 前自动清理所有残留进程（`taskkill /F /IM frpc.exe`），避免重复注册
- 停止操作同样按进程名强杀，不依赖 PID 文件
- 运行状态检测使用 `tasklist` 查询，跨 Node 重启仍可感知

### Web 界面

- 登录认证
- 代理列表：状态标签、服务器标识（国内/国外）、外网地址一键复制
- 启动/停止/重启 frpc
- 系统配置（国内/国外通用配置、端口池范围）
- 极简工业风 UI，支持亮暗主题

### 端口池

自定义远程端口区间，新增国内代理时自动分配可用端口。

## API 摘要

鉴权方式：登录 Token 或 `Authorization: Bearer <API_KEY>`。

| 接口 | 说明 |
|------|------|
| `POST /api/auth/login` | 登录（无需鉴权） |
| `GET /api/auth/check` | 检查登录状态（无需鉴权） |
| `GET/PUT /api/common` | 公共配置 |
| `GET /api/proxies` | 代理列表 |
| `POST /api/proxies` | 新增代理（支持 `server` 字段） |
| `PATCH/DELETE /api/proxies/:id` | 修改/删除代理 |
| `POST /api/proxies/:id/enable` | 启用代理 |
| `POST /api/proxies/:id/disable` | 停用代理 |
| `GET /api/port-pool` | 端口池信息 |
| `PUT /api/port-pool/ranges` | 设置端口范围 |
| `POST /api/frpc/start` | 启动 frpc |
| `POST /api/frpc/stop` | 停止 frpc |
| `GET /api/frpc/status` | 运行状态 |

## MCP 配置

1. 启动 API 服务：`node dist/index.js`
2. 在 MCP 配置文件中添加：

```json
{
  "mcpServers": {
    "frp-manager": {
      "command": "node",
      "args": ["E:/VibeCoding/frp_manage/dist/mcp-server.js"],
      "env": {
        "FRP_MANAGER_API_KEY": "从 data/api-key.json 复制 apiKey"
      }
    }
  }
}
```

可用 MCP 工具：`frp_list_proxies`、`frp_add_proxy`、`frp_delete_proxy`、`frp_enable_proxy`、`frp_disable_proxy`、`frp_start`、`frp_stop`、`frp_get_status`、`frp_get_port_pool`、`frp_set_port_pool_ranges`、`frp_get_common_config`。

## 脚本命令

| 命令 | 说明 |
|------|------|
| `npm run build` | 编译 TypeScript |
| `node dist/index.js` | 启动服务（API + Web） |
| `npm run mcp` | 仅运行 MCP Server（需先启动 API） |

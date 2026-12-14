# AegisChat

**简体中文** | [English](README_EN.md)

> **零知识端到端加密 · 可选后量子混合协商（ML-KEM-768）· 阅后即焚与一键撤回 · Ubuntu 终端风格实时聊天系统**

AegisChat 是一个完全在客户端本地完成加解密的实时聊天应用。服务器仅充当加密数据的**盲中继（Blind Relay）**，不存数据库、不记录聊天历史、也无法窥探任何明文内容。

---

## ✨ 核心特性

- **零知识与阅后即焚**：无账号注册、无数据库持久化、无历史消息；刷新或离开房间即彻底清空会话内存。
- **🔥 阅后即焚、一键撤回与离开销毁**：
  - **1–10 秒阅后即焚**：长按发送按钮（≥ 420ms）或右键点击发送按钮设置 `1–10s` 倒计时（支持文本、图片与文件）；**对方实际查看消息后**开始倒计时，桌面通知自动隐藏正文（显示 `[阅后即焚消息]`），到期自动清理消息记录、DOM 与文件传输缓存（后台标签页切回前台时自动补算过期）。
  - **一键撤回我发的消息**：点击顶栏 **「撤回」** 按钮，立即撤回自己在本房间发送的所有消息与文件（含在途文件分片），在仅后量子模式下也会同步通知所有已连接成员清除。
  - **离开自动销毁**：成员离开或本端退出房间时，自动销毁其发送的消息与文件传输缓存。
- **双安全等级，按房切换**：
  - **经典 E2EE（默认）**：X25519 密钥协商 + XChaCha20-Poly1305 AEAD 认证加密，零额外加载开销。
  - **🛡 后量子混合模式（可选）**：在房间内一键叠加 **X25519 + ML-KEM-768（NIST 标准）** 混合密钥协商，抵御“先窃取、后解密（HNDL）”威胁；ML-KEM WASM 模块按需懒加载。
- **全终端 TUI 交互体验**：
  - Ubuntu GNOME Terminal 风格登录窗口与 WeeChat / irssi 风格单行终端日志消息流（`[时间] <发送者> 内容`）。
  - 内置 **5 套终端配色方案**（Ubuntu / Tokyo / Nord / Matrix / Yaru），支持与白天/暗夜模式独立组合。
  - 纯 CSS 零开销点阵与居中盾牌水印背景；表情选择器与词库本地打包、点击时懒加载，零第三方 CDN 依赖。
- **丰富的加密传输**：支持群聊、端到端私聊、图片与大文件分片加密传输、预约房间二维码与一键分享加密链接。
- **可独立审计的源码页（`/source/`）**：每次构建自动打包当前版本源码 `source.zip`，并生成所有源码与线上静态资源的 SHA-256 校验哈希，供用户随时核验线上运行代码与公开源码一致。

---

## 🔥 阅后即焚、一键撤回与离开销毁

- **开启 1–10 秒阅后即焚**：
  - 在输入框旁的发送按钮上**长按（≥ 420ms）**或**右键点击**，即可弹出 `1–10s` 阅后即焚选择器（选择 `关闭` 可恢复普通消息）。
  - 开启后输入框与按钮会显示当前倒计时提示（`🔥 {sec}s`），发送文本、图片或文件均会携带严格校验的 `burnTtl`（仅接受 `1–10` 整数秒）。
  - 倒计时**仅在接收方打开并查看对应房间时开始**；若在后台标签页或切房期间超时，切回时立即触发清理，同时通知弹窗不会泄露正文内容。
- **一键撤回（`recall_all`）**：
  - 点击房间顶栏的 **「撤回」** 按钮，向房间内所有已连接成员广播 `recall_all` 控制指令，立即清除自己在本房间发送的全部消息、图片与文件（并递增 `purgeEpoch` 中断在途分片传输）。
- **离开房间自动销毁**：
  - 当任意成员断开或离开房间时，本端自动执行 `purgePeerMessages`，清除该成员在本房间留存的消息、图片与文件缓存，并在系统日志中提示 `离开了对话（其发送的消息已自动销毁）`。

---

## 🔐 密码学与安全设计

### 1. 传输与端到端加密
| 层级 | 机制 | 说明 |
| --- | --- | --- |
| 服务端中继通道 | RSA-2048 身份公钥 + **AES-256-GCM** | 保护客户端与中继节点间的信令封装，服务端临时密钥仅存内存并定期轮换 |
| 经典端到端会话 | **X25519** + **HKDF-SHA256** + **XChaCha20-Poly1305** | 绑定房间哈希、双方身份与方向性 AAD（`fromId>toId`），防止反射、篡改与重放 |
| 后量子混合会话 | **X25519 + ML-KEM-768** 双向混合 + 密钥确认（`pqok`） | 经典与后量子任一算法未被攻破即保持安全；支持乱序握手收敛 |
| 房间口令增强 | **PBKDF2-HMAC-SHA256（300,000 次迭代）** | 以房间哈希为盐派生高熵因子混入会话密钥，口令错误自然隔离且服务端不可见 |

### 2. 防降级、身份核验与客户端防护
- **严格会话级后量子与防降级隔离**：后量子状态仅作用于当前会话（刷新页面重新加入时默认回到经典模式，不跨会话残留）；开启后若对端主动降级，本端拒绝降级并保持后量子密钥隔离（顶栏提示为黄色），同时支持对端在当前房间内重新开启后量子无缝恢复通信。
- **长期身份签名与 TOFU 安全码**：握手包附带身份签名；客户端通过 TOFU 机制记录对端身份指纹，支持线下比对安全码，指纹变更时主动告警。
- **Web 运行时纵深防护**：
  - 严格 `Content-Security-Policy`（`script-src 'self' 'wasm-unsafe-eval'` + 内联防闪烁脚本精确 SHA-256 哈希，禁止内联脚本注入）。
  - WebSocket 握手严格校验 `Origin`，防御跨站 WebSocket 劫持（CSWSH）。
  - 图片渲染限定 `data:image/*;base64` 白名单；文件分片传输实施单发送方并发上限与空闲自动清理。

### 3. 安全边界说明
- 端到端加密保护的是**消息与文件内容的机密性与完整性**；
- 中继服务器仍可观测网络层元数据（连接 IP、房间哈希活跃时段、在线人数、密文体积与发送频率）；
- 开启后量子模式仅保护切换之后的新消息，不会追溯保护此前已发送的历史流量；高敏感场景请线下核对双方安全码。

---

## 🚀 下载源码与部署说明

无需依赖任何第三方代码托管平台，直接下载本站源码审计页提供的源码压缩包即可独立构建和部署。

### 第一步：下载并校验源码包

1. 访问源码审计页 `/source/`，点击页面中的 **「下载源码包 (`source.zip`)」** 获取完整源码。
2. （可选）核对压缩包的 `SHA-256` 校验值与审计页公布的哈希一致：

```bash
# Linux / macOS
sha256sum source.zip

# Windows (PowerShell)
Get-FileHash source.zip -Algorithm SHA256
```

3. 解压源码包并进入目录：

```bash
unzip source.zip -d aegischat
cd aegischat
```

---

### 方式一：Cloudflare Workers + Durable Objects 部署（推荐）

需要本地安装 **Node.js 18+** 与可用的 Cloudflare 账号：

```bash
# 1. 安装依赖
npm install

# 2. 登录 Cloudflare（浏览器授权）
npx wrangler login

# 3. 构建前端静态资源与 /source/ 源码审计页
npm run build

# 4. 部署到 Cloudflare Workers
npm run deploy
```

> 如需自定义域名或修改 Worker 名称，可在部署前编辑根目录下的 `wrangler.jsonc` / `wrangler.toml` 配置。

---

### 方式二：Docker 容器部署（自建服务器）

镜像内置 Nginx（含完整安全响应头与 CSP）与独立 Node.js WebSocket 盲中继服务，一条命令即可启动：

```bash
# 1. 构建镜像
docker build -t aegischat .

# 2. 启动容器（映射到宿主机 8080 端口，建议前置 HTTPS 反向代理）
docker run -d --name aegischat --restart unless-stopped -p 8080:80 aegischat
```

---

### 方式三：本地开发与调试

```bash
# 安装依赖
npm install

# 构建并使用 Wrangler 在本地模拟 Cloudflare Workers + Durable Objects
npm run build
npx wrangler dev
```

如需单独运行 Node.js WebSocket 盲中继服务：

```bash
cd server
npm install
node server.js
```

---

## 📁 目录结构

> 完整技术原理、加解密与后量子握手时序图、安全边界以及相比上游 NodeCrypt 的详细改动说明，请参阅：[技术架构与安全设计文档 (`docs/ARCHITECTURE.md`)](docs/ARCHITECTURE.md) 与 [安全审计与修复记录 (`docs/SECURITY_AUDIT.md`)](docs/SECURITY_AUDIT.md)。

```text
.
├── client/                 # 前端源码（HTML / 终端主题 CSS / 加密与 UI 模块）
│   ├── css/                # landing.css / dark.css / quantum.css 等样式
│   └── js/                 # AegisChat.js 核心协议、crypto/、pq/、终端 UI 与设置
├── docs/                   # 技术架构与安全审计文档（ARCHITECTURE.md / SECURITY_AUDIT.md）
├── worker/                 # Cloudflare Workers 入口与 ChatRoom Durable Object
├── server/                 # 独立 Node.js WebSocket 盲中继服务（用于 Docker / 自建）
├── source-page/            # /source/ 源码审计与哈希核验页面
├── scripts/                # build-source-page.mjs 源码打包与哈希生成脚本
├── Dockerfile              # 多阶段 Docker 构建文件（Nginx + Node 中继）
└── vite.config.js          # 前端构建与代码分包配置
```

---

## 📄 开源许可

本项目遵循根目录 [LICENSE](LICENSE) 协议开源。

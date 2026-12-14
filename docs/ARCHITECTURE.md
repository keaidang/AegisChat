# AegisChat 技术架构与安全设计文档

> **版本基线**：AegisChat（基于 NodeCrypt 深度安全重构与全终端化改版）
> **核心定位**：零知识盲中继 · 端到端认证加密（E2EE）· 可选后量子混合协商（ML-KEM-768）· Ubuntu TUI 实时通信系统

---

## 1. 系统概述与设计原则

AegisChat 是一个纯前端密码学驱动的实时聊天系统，遵循以下四项核心架构原则：

1. **零知识盲中继（Zero-Knowledge Blind Relay）**：所有密钥协商、身份签名与消息加解密均在浏览器客户端本地完成；服务端仅负责转发密文帧，无法获取房间口令、会话密钥或消息明文。
2. **无持久化与阅后即焚（Ephemeral & Zero-History）**：服务端不接入任何数据库，在线成员列表与临时中继密钥仅驻留内存；客户端离开或刷新页面即销毁会话密钥，新加入成员无法拉取任何历史消息。
3. **双安全等级与按需开销**：默认采用零额外依赖的经典 X25519 + XChaCha20-Poly1305 模式；支持按房间一键升级至 **X25519 + ML-KEM-768** 混合后量子模式，WASM 算法模块按需懒加载。
4. **可独立审计（Self-Verifiable Source）**：构建管线自动生成 `/source/` 源码审计页、`source.zip` 源码包以及所有源码与线上静态构建产物的 SHA-256 哈希清单。

---

## 2. 技术栈与系统拓扑

### 2.1 技术栈清单

| 层级 | 技术 / 组件 | 版本 / 规格 | 核心职责 |
| --- | --- | --- | --- |
| **前端核心** | 原生 ES2022+ Modules + CSS Variables | 无重型框架 | 轻量、易审计、极低攻击面 |
| **对称认证加密** | `@noble/ciphers` (`xchacha20poly1305`) | `^2.5.0` | 端到端正文 AEAD 认证加密（256-bit 密钥 + 192-bit 随机 Nonce） |
| **经典密钥协商** | `elliptic` (Curve25519 / X25519) + WebCrypto | `^6.6.1` | 客户端间 ECDH 协商、服务端通道 ECDH-P384 与 AES-256-GCM |
| **后量子 KEM** | `@rabbit-company/ml-kem` (WASM) | `^1.0.0` | NIST FIPS 203 **ML-KEM-768** 密钥封装/解封装（按需懒加载） |
| **哈希与 KDF** | WebCrypto (`HKDF-SHA256`, `PBKDF2`) + `js-sha256` | `^0.11.0` | 会话密钥派生、房间口令慢哈希（300,000 次迭代）、安全码指纹 |
| **安全与渲染** | `dompurify` + `qrcode` + `fflate` | `^3.2.6` / `^1.5.4` / `^0.8.2` | XSS 净化、预约房间二维码生成、源码包 ZIP 打包 |
| **本地离线组件** | `emoji-picker-element` + `emoji-picker-element-data` + `@dicebear/micah` | `^1.26.3` / `^1.9.0` / `^9.2.2` | 零第三方 CDN 的本地表情懒加载、本地 SVG 头像生成 |
| **边缘后端（主）** | Cloudflare Workers + Durable Objects (`ChatRoom`) | `wrangler ^4.16.1` | 全球边缘 WebSocket 盲中继、房间状态隔离、CSP 安全响应头 |
| **自托管后端（备）** | Node.js `ws` + Nginx（多阶段 `Dockerfile`） | Node 20 / Alpine | 独立容器部署，与 Workers 协议及安全响应头完全同步 |
| **构建与审计** | Vite 6 + `scripts/build-source-page.mjs` | `^6.3.5` | 生产代码分包压缩、自动生成 `/source/` 审计页与 SHA-256 清单 |

### 2.2 系统整体架构与零知识边界

```mermaid
flowchart TD
    subgraph ClientA["客户端 A (浏览器明文信任域)"]
        UI_A["Ubuntu TUI 界面 / 终端主题"]
        Proto_A["AegisChat 协议引擎"]
        Crypto_A["密码学层: X25519 + ML-KEM-768 + XChaCha20-Poly1305"]
        ID_A["长期身份签名 + 会话/核验 TOFU"]
        UI_A <--> Proto_A
        Proto_A <--> Crypto_A
        Proto_A <--> ID_A
    end

    subgraph Relay["服务端盲中继区 (不可信网络 / 零明文)"]
        Edge["Cloudflare Worker / Nginx (CSP + Origin 校验)"]
        DO["ChatRoom Durable Object / Node ws (RSA-2048 + AES-256-GCM 传输封装)"]
        Edge <--> DO
    end

    subgraph ClientB["客户端 B (浏览器明文信任域)"]
        UI_B["Ubuntu TUI 界面 / 终端主题"]
        Proto_B["AegisChat 协议引擎"]
        Crypto_B["密码学层: X25519 + ML-KEM-768 + XChaCha20-Poly1305"]
        ID_B["长期身份签名 + 会话/核验 TOFU"]
        UI_B <--> Proto_B
        Proto_B <--> Crypto_B
        Proto_B <--> ID_B
    end

    Proto_A <== "WSS 密文帧 (中继层 AES-256-GCM + 端到端层 XChaCha20)" ==> Edge
    Edge <== "WSS 密文帧 (服务端无法解密内层密文)" ==> Proto_B
```

---

## 3. 核心技术原理与加解密流程

### 3.1 三层加密与密钥派生架构

AegisChat 的单条消息在网络传输中经过**内外双层加密**与**严格域隔离密钥派生**：

1. **外层：客户端 ↔ 中继节点传输层（防止链路嗅探与伪造信令）**
   - 中继节点启动时在内存中生成临时 **RSA-2048** 密钥对（24 小时自动轮换，不落盘）。
   - 客户端连接 WebSocket 后，通过 **ECDH (P-384)** 与服务端协商临时共享密钥，随后所有信令外层封装均采用 **AES-256-GCM**（随机 12 字节 IV + 认证标签）加密传输。
2. **内层（默认）：经典端到端会话（X25519 + XChaCha20-Poly1305）**
   - 客户端进入房间时，对房间名做 `SHA-256` 得到频道路由 ID；若设置了房间口令，则通过 **PBKDF2-HMAC-SHA256（300,000 次迭代，房间哈希作盐）** 派生高熵口令因子 `pwdFactor`。
   - 成员两两交换带**长期身份签名**的 X25519 公钥，计算经典共享秘密 `ecdhSecret`。
   - 经 **HKDF-SHA256** 将 `ecdhSecret || pwdFactor` 绑定套件标识、房间哈希与双方公钥，派生出 32 字节端到端会话密钥 `classicKey`。
3. **内层（可选）：后量子混合会话（X25519 + ML-KEM-768）**
   - 开启后量子模式时，客户端懒加载 `@rabbit-company/ml-kem` WASM 模块，为每个对端生成独立 ML-KEM-768 密钥对并执行双向封装（`ssOut` + `ssIn`）。
   - 混合密钥派生输入同时包含：`X25519 共享秘密 || ML-KEM 双向共享秘密 (按 clientId 字典序拼接) || PBKDF2(房间口令)`，经 HKDF-SHA256 派生出 `pqKey`。
   - **安全增益保证**：只要 X25519 与 ML-KEM-768 中至少有一种未被攻破，会话密钥即保持安全（防御 HNDL 攻击）。

### 3.2 建立连接、经典握手与消息传输时序图

```mermaid
sequenceDiagram
    participant A as 客户端 A
    participant S as 盲中继 (Worker DO / Node)
    participant B as 客户端 B

    Note over A,S: 1. 传输通道建立 (外层 AES-256-GCM)
    A->>S: WebSocket 连接 (Origin 校验)
    S->>A: 下发临时 RSA-2048 公钥 + ECDH P-384 公钥
    A->>S: 上报客户端 ECDH P-384 公钥 + 加入房间哈希 (a:"j")
    Note over A,S: 双方派生外层 AES-256-GCM 通道密钥

    Note over A,B: 2. 成员发现与带签名经典握手 (_pkgSent 原子保序)
    S->>A: 广播房间成员列表 (a:"l" / a:"l+")
    A->>S: 发送带身份签名的 X25519 握手包 (a:"w" / 单播 a:"c")
    S->>B: 转发握手包
    B->>S: 若未发过握手则先发单播签名握手 (a:"c")
    S->>A: 转发握手包
    Note over A,B: 双方验签 + 检查 TOFU 安全码 + HKDF 派生 classicKey

    A->>S: 加密发送昵称 (a:"u")
    B->>S: 加密发送昵称 (a:"u")

    Note over A,B: 3. 端到端加密消息收发
    A->>A: 构造方向性 AAD ("A>B|room|suite|seq") + XChaCha20-Poly1305 加密
    A->>S: 外层 AES-256-GCM 封装转发 (a:"m")
    S->>B: 外层解封并重封给 B (服务端看不到内层明文)
    B->>B: 校验方向性 AAD 与单调防重放序号 -> 解密并渲染日志行
```

### 3.3 后量子混合升级、乱序收敛与降级隔离时序图

```mermaid
sequenceDiagram
    participant A as 客户端 A (发起/保持 PQC)
    participant S as 盲中继
    participant B as 客户端 B (先升级 -> 后降级 -> 再原地重开)

    Note over A,B: 阶段 1: 双向 ML-KEM-768 混合协商
    A->>B: [经 classicKey 加密] a:"pq" (v:2, kemPub_A)
    B->>A: [经 classicKey 加密] a:"pq" (v:2, kemPub_B)
    A->>B: [经 classicKey 加密] a:"pqct" (ct_for_B, 封装 ss_AB)
    B->>A: [经 classicKey 加密] a:"pqct" (ct_for_A, 封装 ss_BA)
    Note over A,B: 双方混合 X25519 + ss_AB + ss_BA -> HKDF 派生 pqKey
    A->>B: [经 pqKey 加密] a:"pqok" (显式密钥确认)
    B->>A: [经 pqKey 加密] a:"pqok" (显式密钥确认)
    Note over A,B: 双方状态 -> active (绿标后量子)

    Note over A,B: 阶段 2: B 主动降级, A 拒绝静默降级并强隔离
    B->>A: a:"pqoff" (B 本地强制退回经典模式)
    Note over A: A 拦截降级: ch.shared 锁定在 pqKey, pqState = "downgraded" (黄标提醒)
    B-->>A: [classicKey 加密] 普通消息 a:"m" (A 拒绝用经典密钥解密, 直接丢弃)
    A-->>B: [pqKey 加密] 消息 (B 无法解密, 显示后量子占位提示)

    Note over A,B: 阶段 3: B 不刷新页面, 原地重新开启后量子
    B->>A: [classicKey 加密] 握手控制包 a:"pq" (v:2, 新 kemPub_B')
    Note over A: A 仅对 pq/pqct/pqok 控制包允许经典密钥解包, 发起新一轮重协商
    A->>B: a:"pq" + a:"pqct" -> 双方派生新 pqKey' + a:"pqok"
    Note over A,B: 双方重新收敛至 active, 无缝恢复加密通信
```

### 3.4 单对端后量子状态机

```mermaid
stateDiagram-v2
    [*] --> off: 经典握手完成 (classicKey)
    off --> pending: 本端点击开启 PQC / 发送 a:"pq"
    pending --> active: 收到对端 kemPub + pqct 并通过 pqok 确认
    active --> downgraded: 收到对端 a:"pqoff" (本端仍开启 PQC, 锁定 pqKey 隔离)
    downgraded --> active: 对端原地重开 PQC (控制包重协商并 pqok 确认)
    active --> off: 本端显式授权强制关闭 PQC
    downgraded --> off: 本端显式授权强制关闭 PQC
    pending --> off: 本端显式关闭 PQC
```

### 3.5 关键防攻击与竞态设计细节

- **方向性 AAD 与防重放**：每条端到端密文绑定方向性附加认证数据 `fromId>toId`，并维护按对端独立的发送/接收单调计数器，彻底阻断服务端或中间人将 A 发给 B 的密文**反射回 A**或**重放旧包**。
- **原子握手保序（`_pkgSent`）**：在成员列表 `l`/`l+` 异步签名期间若对端 `a:'c'` 抢先到达，通道通过原子标记 `_pkgSent` 严格保证己方的签名握手包（`a:'w'` 或单播 `a:'c'`）**永远先于** `a:'u'` / `a:'pq'` 发出，杜绝无签名拒连竞态。
- **早到消息缓冲（`_handshakeInflight` + `_earlyMsgs`）**：经典握手尚未完成时若收到对端先发来的 `a:'u'` 或消息包，先缓存到 `_earlyMsgs` 队列，握手派生完成后立即按序回放。
- **分层 TOFU 身份安全码核验**：
  - 未人工核验的匿名成员采用**会话内内存绑定**（`_sessionPeerBindings`），同一会话中若被中间人替换公钥立即触发 `safety_changed` 告警，同时避免匿名/无痕新窗口重用常见昵称时的误报。
  - 经用户线下比对并点击标记核验的对端，其绑定持久化至 `aegis_peer_bindings`，后续任何会话中若公钥变更均强制告警。

---

## 4. 安全边界与威胁模型

> **核心原则**：理解“能防什么”与“不能防什么”，比盲目信任加密更重要。

| 威胁场景 | AegisChat 防护能力 | 实现依据 |
| --- | --- | --- |
| 服务端/运营商窃听或篡改聊天正文与文件 | **完全防御** | 端到端 XChaCha20-Poly1305 AEAD + 方向性 AAD |
| 攻击者长期录包待量子计算破解（HNDL） | **开启 PQC 后防御** | X25519 + ML-KEM-768 混合密钥派生 |
| 恶意服务端静默将后量子降级回经典 | **完全防御** | 套件绑定进 HKDF 密钥 + 锁定 `pqKey` 强隔离 |
| 跨站 WebSocket 劫持（CSWSH）与 XSS 注入 | **纵深防御** | 服务端 Origin 校验 + 严格 CSP（SHA-256 脚本哈希）+ DOMPurify |
| 流量分析（IP、在线人数、活跃时段、密文大小） | **无法消除** | 盲中继架构固有元数据边界，需依赖 Tor/VPN 等网络层匿名工具 |
| 切换后量子前已发出的历史流量 | **不追溯保护** | 仅保护升级完成后的新会话消息 |

---

## 5. 相比上游 NodeCrypt 的全面改动清单

相比上游原版 NodeCrypt，AegisChat 在**密码学协议、并发稳定性、运行时安全、工程化交付、UI/UX**五个维度进行了系统性重构：

### 5.1 密码学与协议重构

| 维度 | 上游 NodeCrypt | AegisChat 现版 |
| --- | --- | --- |
| 中继传输加密 | 旧版 AES-CBC（无认证标签） | 统一升级为 **AES-256-GCM**（Worker 与 Node `server.js` 双端同步） |
| 端到端正文加密 | 基础对称加密，无方向性 AAD | **XChaCha20-Poly1305** AEAD + 方向性 AAD (`fromId>toId`) + 防重放序号 |
| 后量子加密 | 无 | 新增可选 **X25519 + ML-KEM-768** 混合协商 + `pqok` 密钥确认 + 会话级防降级隔离 |
| 房间口令派生 | 简单哈希/异或 | **PBKDF2-HMAC-SHA256（300,000 次迭代）** 混入 HKDF 密钥派生 |
| 身份核验 | 无安全码与签名验证 | 长期身份签名 + 成对安全码 + 分层 TOFU（会话内防篡改 + 核验后跨会话持久化） |
| 后量子生命周期 | N/A | 严格**会话级**（刷新后回归经典模式，不跨无痕窗口残留），并支持降级对端**原地重开后量子**无缝恢复 |

### 5.2 并发竞态与协议稳定性修复
- 修复经典握手期间 `a:'u'` 先于密钥派生到达导致丢失的问题（引入 `_handshakeInflight` + `_earlyMsgs` 队列）。
- 修复 `l`/`l+` 与 `a:'c'` 并发时 `a:'u'`/`a:'pq'` 抢跑在签名握手包之前导致对端误报“缺少身份签名”的竞态（引入原子 `_pkgSent` 标记）。
- 修复后量子并发 `encapsulate`/`decapsulate` 覆盖本地 `kemPriv` 导致的密钥不匹配死循环（引入 `_encInflight`/`_decInflight`、重试协议 `v: 2` 及 `_wipePqSecrets(..., { keepKem: true })`）。
- 修复独立 Node.js 中继 `server/server.js` 在 `ws@8` 下 `Buffer` 帧解析异常与协议落后问题。

### 5.3 Web 运行时安全加固
- **严格 CSP 策略**：`worker/index.js` 与 `Dockerfile` Nginx 配置同步启用 `script-src 'self' 'wasm-unsafe-eval' 'sha256-...'`，完全禁止任意内联脚本；`/source/` 审计页脚本外置至 `source-page/app.js`。
- **CSWSH 防护**：WebSocket 升级严格校验 `Origin` 头。
- **富媒体与文件传输加固**：聊天图片强制 `data:image/*;base64` 白名单；文件分片传输增加单发送方并发上限与超时空闲清理，防止内存耗尽。

### 5.4 全终端 TUI 界面重构与体验升级
- **Ubuntu GNOME Terminal 风格首页**：移除旧版高饱和蓝紫渐变与冗余药丸标签，重构为 `aegis@node: ~/session` 终端窗口卡片、闪烁橙色光标、`user $` / `room $` / `key $` 命令行输入框与密码显隐，修复移动端字母裁切并独立校准桌面端比例。
- **WeeChat / irssi 全终端聊天界面**：
  - 彻底移除旧版卡通涂鸦壁纸与聊天气泡，改为整窗 `aegis@e2ee: ~/channels — bash` 外框 + 单行终端日志流（`[SYS]` 与 `[时间] <发送者> 消息`）+ 底部停靠式 `$ ` 命令行输入栏。
  - 纯 CSS 零开销背景：22×22px 全屏点阵 + 上层居中 `AEGIS // E2EE` 盾牌线稿水印（暗色/浅色双适配）。
- **5 套内置终端配色方案**：移除原版 7 张臃肿的 Base64 彩虹壁纸（缩减 20 KB JS 体积），在终端化设置侧栏提供 **Ubuntu / Tokyo / Nord / Matrix / Yaru** 5 套实时切换色板，且与顶栏白天/暗夜切换独立解耦。
- **本地离线化与新品牌图标**：表情选择器与词库本地打包、点击时按需懒加载（零 CDN 请求）；全新设计 Ubuntu 茄紫终端盾 `>_` SVG 图标并同步应用至主站与 `/source/`。

### 5.5 源码审计与独立交付体系
- 重构 `/source/` 为类 GitHub 仓库浏览界面（文件树、首页自动渲染 `README.md`、带行号代码阅读器、独立的“审计与哈希核验”标签页）。
- 重写 `README.md` 与 `LICENSE`，提供基于 `source.zip` 下载与 SHA-256 校验的完全去中心化自托管部署指南（Cloudflare Workers / Docker / 本地开发）。

### 5.6 阅后即焚、一键撤回与离开销毁（Ephemeral Messaging）
- **1–10 秒阅后即焚（`burnTtl`）**：`setupSendBurnControl` 支持发送按钮长按（≥ 420ms）或右键弹出 `1–10s` 倒计时选择器（附输入提示条与占位符状态提示）；接收端严格校验 `burnTtl` 为 `1–10` 整数，倒计时仅在对应房间激活且消息可见时启动（`burnExpiresAt`），并在切回前台/切回房间时立即结算过期消息；通知提示自动遮蔽正文为 `[阅后即焚消息]`。
- **一键撤回（`recall_all`）**：发送端通过 `sendRecallAll()` 广播 `recall_all` 控制指令（在 `pqOnly` 模式下亦对已建连对端放行），双端同步清除该发送者在本房间的文本、图片、DOM 节点及 `fileTransfers` 缓存，并通过递增 `purgeEpoch` 中断在途文件分片发送。
- **离开房间自动销毁**：对端断开或主动离开时调用 `purgePeerMessages(..., { reason: 'leave' })` 清理其消息与文件缓存，并提示 `离开了对话（其发送的消息已自动销毁）`。

---

## 6. 核心源码文件索引

- **协议与加密核心**：
  - `client/js/AegisChat.js`（端到端协议状态机、经典/后量子握手、TOFU 核验）
  - `client/js/crypto/suites.js` / `client/js/crypto/hkdf.js` / `client/js/crypto/identity.js`（套件、HKDF 派生、身份签名与安全码）
  - `client/js/pq/kem.js` / `client/js/pq/vendor-mlkem.mjs`（ML-KEM-768 懒加载封装）
- **盲中继与部署**：
  - `worker/index.js`（Cloudflare Worker + `ChatRoom` Durable Object + CSP）
  - `server/server.js` / `Dockerfile`（独立 Node.js 中继与容器配置）
- **终端 UI 与主题**：
  - `client/index.html` / `client/css/landing.css` / `client/css/dark.css`
  - `client/js/util.theme.js` / `client/js/util.settings.js` / `client/js/util.emoji.js`
- **构建与源码审计**：
  - `scripts/build-source-page.mjs` / `source-page/index.html` / `source-page/app.js`

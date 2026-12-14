# AegisChat / NodeCrypt 安全审计与 Bug 修复汇总

> **基线范围**：`c44da7c` → `10b54dd`  
> **审计日期**：2026-12-14  
> **修复内容**：安全加固 6 项（`9d3680f`）+ 功能与边界 Bug 修复 9 类（`10b54dd`）

---

## 一、安全加固（Commit `9d3680f`）

**提交信息**：`security: harden classic HKDF, replay checks, SVG sanitization, relay limits, and container baseline`  
**改动规模**：8 个文件，+173 / -138 行

| 编号 | 安全问题 | 修复方案 | 涉及文件 |
| --- | --- | --- | --- |
| **S1** | **经典会话密钥直接 `xorHex`**（与架构文档 HKDF 声明不一致，且 `Math.min` 存在长度截断隐患） | 新增 `_classicKeyFor(ch)`，统一使用 `HKDF-SHA256` 将 `xss \|\| password` 绑定房间哈希（`salt`）、双方排序后的 X25519 公钥（`sid`）及域标签 `aegis-classic-v2\|` 派生 32 字节会话密钥，替换全部 5 处调用（握手建立、降级重升探测、`revertPq`、`sendClientControl`、`pqoff` 回退）。 | `client/js/AegisChat.js` |
| **S2** | **Node 中继缺少前置载荷上限与独立僵尸清理**（大帧易致 OOM，连接打满后不触发回收） | 为 `ws.Server` 配置 `maxPayload: MAX_MSG_BYTES` 前置帧上限；将超时僵尸连接回收抽离为 `cleanupStaleConnections()` 并由 15 秒 `setInterval` 独立调度。 | `server/server.js` |
| **S3** | **端到端重放校验可被省略序号绕过**（仅在 `typeof obj.n === 'number'` 时校验） | 在 `decryptClientMessage()` 中对受 `ch` 保护的消息强制要求 `Number.isInteger(obj.n)`（严格递增）及 `Number.isFinite(obj.ts)`（±5 分钟窗口内），缺失即拒收。 | `client/js/AegisChat.js` |
| **S4** | **头像 SVG 使用正则剥离 `<script>` 后写入 `innerHTML`**（存在绕过风险） | 在 `util.string.js` 新增基于 `DOMPurify.sanitize(..., { USE_PROFILES: { svg: true, svgFilters: true } })` 的 `sanitizeSVG()`，替换全部 3 处头像渲染点。 | `client/js/util.string.js`<br>`client/js/chat.js`<br>`client/js/room.js`<br>`client/js/ui.js` |
| **S5** | **中继 RSA 私钥落盘、Node 缺少轮换、本地存储暴露明文房间哈希** | 1. Worker 侧移除 `state.storage` 对 RSA 私钥的持久化，改用纯内存不可导出 `CryptoKey` + 24h 空闲轮换，并清理旧版残留。<br>2. Node 侧同步补充 24h 空闲 RSA 密钥轮换。<br>3. 客户端移除 `setPqOnly()` 向 `localStorage` 写入 `nodecrypt_pq_<channel>_only`；`aegis_peer_bindings` 改用本机身份公钥加盐哈希键 `v2:sha256(...)`，并自动迁移旧明文键。 | `worker/index.js`<br>`server/server.js`<br>`client/js/AegisChat.js` |
| **S6** | **容器基础镜像 EOL、root 运行及生产环境暴露调试入口** | `Dockerfile` 升级至 `node:22-alpine` 与 `alpine:3.21`，新增非特权用户 `aegis` 并通过 `libcap` 授予 Nginx 80 端口绑定权限；`window.__aegisPqTest` 仅在 URL 包含 `?debug` 时挂载。 | `Dockerfile`<br>`client/js/AegisChat.js` |

---

## 二、功能与边界 Bug 修复（Commit `10b54dd`）

**提交信息**：`fix: resolve multi-room index drift, DO eviction deadlock, background file transfers, and UI listener leaks`  
**改动规模**：9 个文件，+177 / -121 行

| 编号 | Bug 描述 | 修复方案 | 涉及文件 |
| --- | --- | --- | --- |
| **B1** | **退出房间导致闭包索引错位**（`splice` 后数组左移，引发多房间消息串流与丢包） | `joinRoom()` 回调改用 `const getIdx = () => roomsData.indexOf(newRd)` 动态索引，并判空已退出的房间（`i >= 0`），彻底消除静态下标漂移。 | `client/js/room.js` |
| **B2** | **Worker 满载时无法触发超时连接回收**（`MAX_CLIENTS` 提前 `return` 阻断 `cleanupOldConnections`） | 抽离幂等 `_removeClient(clientId)` 与同步驱逐 `_evictStaleClients()`（不依赖远端回复 Close 帧即可立刻释放 `clients`/`channels` 槽位）；在 `MAX_CLIENTS` 检查前同步驱逐僵尸连接，并补充 Durable Object `alarm()` 后台定时清理与 24h 空闲密钥轮换。 | `worker/index.js` |
| **B3** | **后台房间收到的文件分片被丢弃**（切回房间后仅显示无响应的下载按钮） | `handleFileMessage()` 新增 `isActiveRoom` 参数：后台房间始终接收并缓存分片，仅在当前激活房间时渲染卡片（不污染当前房间 DOM）；`renderFileMessage()` 在 `transfer` 不存在时隐藏失效下载按钮。 | `client/js/room.js`<br>`client/js/util.file.js`<br>`client/js/chat.js` |
| **B4** | **主登录页密码框剥离符号，且切换语言后过滤规则丢失**（与弹窗/分享链接规则冲突） | 新增 `bindLoginFormInputs()` 统一绑定 `userName`/`roomName`（`preventSpaceInput`）与 `password`（`sanitizeSecretInput`），在 `initLoginForm` 与 `regenerateLoginForm` 中均调用，移除 `main.js` 中对 `#password` 的错误拦截与重复绑定。 | `client/js/ui.js`<br>`client/js/main.js` |
| **B5** | **两处未定义函数引发运行时 `ReferenceError`**（`setStatus`、`updateFileListDisplay`） | 移除 `room.js` 中未定义的 `setStatus(...)`（改为 `console.warn`），避免中断 `onResult(false)` 回调；将 `util.fileUpload.js` 中的 `updateFileListDisplay()` 修正为 `updateFileList()`。 | `client/js/room.js`<br>`client/js/util.fileUpload.js` |
| **B6** | **文件上传列表未转义文件名**（本地 HTML 注入风险） | 对 `file.name` 与 `fileId` 使用 `escapeHTML()` 转义，文件统计摘要改用 `textContent`。 | `client/js/util.fileUpload.js` |
| **B7** | **模态框自动填充分享链接 ID 拼反**（`'-modal' + 'roomName'` 永远返回 `null`） | 将 `autofillRoomPwd()` 中的元素查询修正为 `'roomName' + formPrefix` 与 `'password' + formPrefix`。 | `client/js/ui.js` |
| **B8** | **多处全局事件监听器泄漏**（`renderMainHeader`、图片预览弹窗、文件上传弹窗） | `setupMobileUIHandlers` 与 `setupMoreBtnMenu` 改用 `AbortController` 回收旧的 `window`/`document` 监听；`showImageModal` 统一通过 `closeModal()` 执行 `cleanup()` 并移除无效的 `'remove'` 事件；删除 `util.fileUpload.js` 重复绑定的 `document` 拖拽监听。 | `client/js/ui.js`<br>`client/js/chat.js`<br>`client/js/util.fileUpload.js` |
| **B9** | **其他边界逻辑缺陷**（`destruct` 空引用、系统消息双写、私聊昵称二次转义、默认主题旧值） | 1. `AegisChat.destruct()` 对 `this.connection` 判空。<br>2. `handlePeerPqRequest` 调用 `addSystemMsg(msg, true)` 避免重复写入 `rd.messages`。<br>3. 私聊目标传入原始 `rawName`，移除 `updateChatInputStyle` 中多余的 `escapeHTML`。<br>4. `DEFAULT_SETTINGS.theme` 由 `'theme1'` 修正为 `'ubuntu'`。 | `client/js/AegisChat.js`<br>`client/js/room.js`<br>`client/js/ui.js`<br>`client/js/chat.js`<br>`client/js/util.settings.js` |

---

## 三、部署与验收要点

1. **协议兼容性**：S1（经典模式 HKDF-SHA256 派生）与 S3（强制整数 `n` 与 `ts`）属于端到端协议加固，部署后需确保通信双方均刷新加载新版前端即可正常互通。
2. **线上快速验收**：
   - 验证响应头（CSP / HSTS / X-Frame-Options）及跨站 WebSocket `Origin` 拦截（预期返回 `403`）。
   - 验证非 `?debug` 访问时 `typeof window.__aegisPqTest === "undefined"`，带 `?debug` 时为 `"function"`。
   - 多房间场景下测试：同时加入房间 A/B → 退出 A → 在 B 收发消息与文件，确认无串流、无丢包；在后台房间接收文件后切回确认可正常下载。
   - Docker 部署确认非 root 用户 `aegis` 下 Nginx（80 端口）与 Node 中继（`127.0.0.1:8088`）均正常启动。

// AegisChat Technical Deep-Dive Page — Theme, i18n, and TOC controller
// 严格外置脚本，零内联 JS，完全符合 worker/index.js 的严苛 CSP

const I18N = {
	zh: {
		page_title: 'AegisChat 技术详解 — 零知识端到端加密架构',
		back_home: '返回首页',
		nav_sub: '技术详解',
		nav_source: '开源审计',
		toc_heading: '目录导航',
		toc_arch: '01 · 部署与盲中继架构',
		toc_flow: '02 · 消息加密旅程',
		toc_pqc: '03 · 后量子与防降级',
		toc_burn: '04 · 阅后即焚与撤回',
		toc_bounds: '05 · 透明的安全边界',
		toc_verify: '06 · 零代码自证指南',
		toc_env_title: '当前部署环境',
		toc_env_desc: 'Cloudflare Workers + Durable Objects（纯内存零数据库）',

		hero_title: '不看代码也能懂：AegisChat 如何做到连运营者都看不见你的消息？',
		hero_desc: '本页完整公开 vjjj.de 当前运行版本（Cloudflare Workers 边缘部署）的加密原理、数据流向、销毁机制与真实安全边界，用通俗图示把一切摆在明面上。',
		stat_db_val: '0 数据库',
		stat_db_lbl: '不存消息、不存密码、不存账号',
		stat_layers_val: '3 层加密',
		stat_layers_lbl: '外层 AES-GCM + 内层 XChaCha20',
		stat_pbkdf2_val: '300,000x',
		stat_pbkdf2_lbl: 'PBKDF2 慢哈希保护房间口令',
		stat_pqc_val: 'ML-KEM-768',
		stat_pqc_lbl: '可选 NIST FIPS 203 后量子混合协商',

		s1_title: '当前部署架构：Cloudflare 盲中继',
		s1_lead: 'vjjj.de 运行在 Cloudflare 全球边缘网络上，由静态前端资源（Assets）与单一内存态 WebSocket 中继（ChatRoom Durable Object）组成，整个后端没有接入任何数据库或云存储。',
		s1_analogy: '💡 通俗理解：把 Cloudflare 服务器想象成一名「蒙眼快递员」——你的浏览器先把消息装进只有收件人能打开的保险箱，再套一层防拆快递袋交给它。它只负责把包裹转递到同一个房间里，既没有保险箱钥匙，也不会把包裹留底。',
		s1_cap: '图 1 · 当前 vjjj.de（Cloudflare Workers + Durable Object）零知识盲中继拓扑',
		s1_t1_h: 'Worker 边缘安全闸口',
		s1_t1_p: '所有连接先经 Worker 校验 Origin（防跨站 WebSocket 劫持）并下发严格 CSP 响应头（禁止任意内联脚本、禁止 iframe 嵌入、禁用地理位置/摄像头/麦克风/录屏权限）。',
		s1_t2_h: '纯内存临时中继密钥',
		s1_t2_p: 'ChatRoom Durable Object 启动时在内存中生成临时 RSA-2048 密钥（不可导出、绝不落盘到 storage），用于建立外层加密隧道；单房上限 30 人、全站上限 200 并发、单条消息上限 8MB。',
		s1_t3_h: '零落盘、零历史消息',
		s1_t3_p: '服务端仅在内存中维护当前在线的 socket 映射。没有任何聊天记录表、文件表或用户表；你离开房间或刷新页面后，服务端和本地都不会留下历史记录。',

		s2_title: '一条消息的完整加密旅程',
		s2_lead: '从你输入文字、图片或文件，到对方屏幕显示出来，数据在浏览器本地依次完成 4 道密码学保护，全程明文从未离开过设备内存。',
		s2_cap: '图 2 · 客户端本地加密封包、盲中继转发与接收端验签解密流程',
		s2_st1_t: 'STEP 1 · 房间口令本地慢哈希',
		s2_st1_h: '服务端永远不知道你的房间名和密码',
		s2_st1_p: '房间名先经 SHA-256 哈希后作为路由 ID；房间密码则在浏览器本地做 300,000 次 PBKDF2-HMAC-SHA256 迭代，直接混入会话密钥派生。同名但密码不同的房间彻底无法互通。',
		s2_st2_t: 'STEP 2 · 长期身份签名防掉包',
		s2_st2_h: 'ECDSA P-256 签名 + 分层 TOFU 安全码',
		s2_st2_p: '每次成员交换 X25519 临时公钥时，都会附带本地 ECDSA P-256 长期身份密钥的数字签名。若中继节点企图替换公钥实施中间人攻击，验签会直接失败并拒连；双方还可随时线下核对安全码。',
		s2_st3_t: 'STEP 3 · 端到端认证加密（AEAD）',
		s2_st3_h: 'XChaCha20-Poly1305 + 方向性 AAD',
		s2_st3_p: '双方通过 X25519 + HKDF-SHA256 派生出独立会话密钥，使用 256-bit 密钥与 192-bit 随机 Nonce 加密正文。密文强制绑定方向标签（A>B）与单调递增序号，任何篡改、重放或反射攻击都会直接报错丢弃。',
		s2_st4_t: 'STEP 4 · 外层传输隧道封装',
		s2_st4_h: 'ECDH P-384 + AES-256-GCM 链路加密',
		s2_st4_p: '在 HTTPS/WSS 之上，客户端与 Cloudflare Worker 之间还额外建立了一层 ECDH P-384 + AES-256-GCM 信令隧道，隐藏中继控制帧结构并防止链路层篡改。',

		s3_title: '可选后量子加密（PQC）与防降级机制',
		s3_lead: '经典椭圆曲线加密目前非常安全，但未来大规模量子计算机可能破解它。攻击者现在录下加密流量、等未来再解密的威胁被称为「先窃取、后解密（HNDL）」。',
		s3_analogy: '💡 通俗理解：普通模式是 1 把高强度机械锁（X25519）；开启后量子模式后，会再加 1 把抗量子密码锁（ML-KEM-768）。只要两把锁里哪怕只有一把没被攻破，你的消息依然安全。',
		s3_cap: '图 3 · X25519 + ML-KEM-768 混合升级、显式密钥确认与防静默降级隔离流程',
		s3_st1_t: '按需懒加载 · 零平时负担',
		s3_st1_h: '默认关闭，点击顶栏 🛡 一键开启',
		s3_st1_p: '平时不下载后量子模块；只有当你需要长期抗量子保密时，浏览器才按需加载约 0.6–1MB 的 ML-KEM-768（NIST FIPS 203）WebAssembly 模块并在房间内原地重协商，无需刷新页面。',
		s3_st2_t: '强防降级 · 拒绝静默退回',
		s3_st2_h: '锁定 pqKey + 可选 PQC-only 隔离',
		s3_st2_p: '套件标识被硬绑定进 HKDF 密钥派生，并通过 pqok 包做显式密钥确认。若对端主动降级，本端会锁定 pqKey 并隔离对方，绝不静默退回经典模式；开启「仅后量子」后，未升级成员只会看到加密占位提示，杜绝经典副本泄露。',

		s4_title: '阅后即焚、一键撤回与离房销毁',
		s4_lead: '除了传输加密，AegisChat 还提供面向会话内存的即时销毁机制，确保敏感消息不会在双端屏幕或浏览器缓存中停留。',
		s4_cap: '图 4 · 三种即时销毁机制的触发条件与清理闭环',
		s4_c1_h: '🔥 1–10s 阅后即焚（可见后计时）',
		s4_c1_p: '长按（或右键）发送按钮设定 1–10 秒查看时间。考虑到网络延迟，倒计时在接收端「页面处于前台且该房间可见」时才启动；桌面通知自动隐藏正文为 [阅后即焚消息]。',
		s4_c2_h: '🧹 一键撤回自己全部消息',
		s4_c2_p: '点击顶栏撤回按钮，向房间内所有已建连对端广播加密的 recall_all 指令（按底层已认证 clientId 校验，无法伪造），双端立即清除文字、图片、全屏预览窗与文件分片缓存。',
		s4_c3_h: '🚪 离开房间自动销毁',
		s4_c3_p: '无论是点「退出」还是直接关闭浏览器标签页，服务端广播离开事件 l- 后，房间内其他成员会自动销毁你此前发送的全部消息与未下载的文件缓存。',

		s5_title: '诚实透明的安全边界：能防什么 vs 不能防什么',
		s5_lead: '没有任何系统是“绝对无敌”的。真正值得信任的安全工具，应该把能力边界如实告诉你，而不是夸大宣传。',
		th_threat: '安全场景 / 威胁',
		th_status: '防护状态',
		th_detail: '技术依据与客观说明',
		b1_t: '服务端 / 运营商窃听或篡改聊天正文与文件',
		b1_s: '完全防御',
		b1_d: '端到端 XChaCha20-Poly1305 AEAD + 方向性 AAD，中继仅见密文，改 1 比特即验签失败。',
		b2_t: '服务器被黑客入侵或要求导出历史聊天库',
		b2_s: '完全防御',
		b2_d: '无数据库架构，Cloudflare Durable Object 仅存内存态在线连接，无任何历史消息可导出。',
		b3_t: '恶意中继掉包公钥或静默降级后量子加密',
		b3_s: '完全防御',
		b3_d: 'ECDSA P-256 握手签名 + TOFU 安全码 + HKDF 套件绑定与降级隔离。',
		b4_t: '攻击者长期录包，等待未来量子计算机破解（HNDL）',
		b4_s: '开启 PQC 防御',
		b4_d: '开启 🛡 后量子模式后采用 X25519 + ML-KEM-768 混合派生；但不追溯保护开启前的旧消息。',
		b5_t: '网络元数据（IP、在线时间、房间活跃度、密文大小）',
		b5_s: '架构固有边界',
		b5_d: '盲中继必须知道连接来源与目标房间哈希才能转发。如需隐藏真实 IP，请配合 VPN 或 Tor 使用。',
		b6_t: '接收方本人用手机拍照、物理录屏或手动复制保存',
		b6_s: '无法技术杜绝',
		b6_d: '已屏蔽浏览器打印/导出 PDF 与 display-capture 权限，但无法阻止受信端设备外的物理拍摄；请只与信任的人通信。',

		s6_title: '给小白的「3 步零代码自证指南」',
		s6_lead: '不需要懂编程，只需用浏览器自带的开发者工具，3 分钟就能亲眼验证我们没有说谎。',
		v1_h: '亲眼看到发出去的全是密文',
		v1_p: '在电脑浏览器按 F12 打开开发者工具 → 切到 Network（网络）→ 筛选 WS（WebSocket）→ 点击连接后切到 Messages（消息）。在房间里发一句 "hello"，你会发现传给服务器的只有一串随机加密字符，完全找不到 "hello" 或你的房间密码。',
		v2_h: '确认没有数据库与第三方追踪脚本',
		v2_p: '在 Network（网络）面板刷新首页，你会看到所有 JS、CSS、字体和表情包全部来自当前域名 vjjj.de，没有任何第三方统计、广告或外部 CDN 请求。',
		v3_h: '一键核对「公开源码 = 线上运行代码」',
		v3_p: '点击下方按钮打开 /source/ 源码审计页，既可以像 GitHub 一样在线浏览全部代码、下载确定性打包的 source.zip，也可以在「审计与哈希核验」中比对浏览器正在运行的每个 JS/CSS 文件的 SHA-256 哈希值。',
		v3_btn: '前往 /source/ 源码审计页 →',

		footer_note: '本页仅描述 vjjj.de 当前 Cloudflare Workers 部署版本 · ISC 开源协议',
		footer_home: '返回聊天首页',
		footer_source: '源码审计',

		// SVG Labels
		svg1_ca_t: '用户 A 浏览器',
		svg1_ca_s: '明文仅存在于此内存',
		svg1_ca_1: '1. PBKDF2 口令派生',
		svg1_ca_2: '2. X25519 (+ ML-KEM)',
		svg1_ca_3: '3. XChaCha20 加密正文',
		svg1_cf_t: 'Cloudflare 边缘盲中继',
		svg1_cf_s: '零数据库 · 无法解密正文',
		svg1_cf_1: 'Worker: Origin + 严格 CSP',
		svg1_cf_2: 'ChatRoom DO: 内存态转发',
		svg1_cf_3: '临时 RSA-2048 (绝不落盘)',
		svg1_cb_t: '用户 B 浏览器',
		svg1_cb_s: '明文仅存在于此内存',
		svg1_cb_1: '1. 验签 + 防重放序号',
		svg1_cb_2: '2. 本地解密并渲染',
		svg1_cb_3: '3. 阅后即焚 / 离房清空',
		svg1_wire: 'WSS 双层密文帧（外层 AES-256-GCM · 内层 XChaCha20-Poly1305）',

		svg2_n1_t: '房间口令 & 身份',
		svg2_n1_s: 'PBKDF2 30万次 + ECDSA 签名',
		svg2_n2_t: '内层点对点密文',
		svg2_n2_s: 'XChaCha20-Poly1305 + AAD',
		svg2_n3_t: '外层中继隧道',
		svg2_n3_s: 'ECDH P-384 + AES-256-GCM',
		svg2_n4_t: 'Cloudflare 盲转发',
		svg2_n4_s: '剥离外层 → 仅见内层密文',
		svg2_n5_t: '对端验签解密',
		svg2_n5_s: '校验 AAD/序号 → 还原明文',

		svg3_n1_t: '经典会话 (默认)',
		svg3_n1_s: 'X25519 + XChaCha20',
		svg3_n2_t: '点击 🛡 开启 PQC',
		svg3_n2_s: '懒加载 ML-KEM-768 WASM',
		svg3_n3_t: '混合密钥派生',
		svg3_n3_s: 'HKDF(X25519 || ML-KEM || PWD)',
		svg3_n4_t: 'pqok 显式确认',
		svg3_n4_s: '进入抗量子保护 (绿标)',
		svg3_n5_t: '防静默降级隔离',
		svg3_n5_s: '若对端降级 → 锁定 pqKey 拒绝经典消息',

		svg4_t1_t: '🔥 1-10s 阅后即焚',
		svg4_t1_s: '接收端可见时才启动读秒',
		svg4_t2_t: '🧹 一键撤回',
		svg4_t2_s: '广播 recall_all 控制指令',
		svg4_t3_t: '🚪 离开房间 / 关页',
		svg4_t3_s: '复用服务端 l- 离开广播',
		svg4_out_t: '统一本地彻底清理闭环',
		svg4_out_s: '移除 DOM 气泡 · 清空内存数组 · 释放文件分片缓存 · 关闭全屏图片预览'
	},
	en: {
		page_title: 'AegisChat Technical Deep-Dive — Zero-Knowledge E2EE Architecture',
		back_home: 'Back Home',
		nav_sub: 'Tech Deep-Dive',
		nav_source: 'Source Audit',
		toc_heading: 'Contents',
		toc_arch: '01 · Deployment & Blind Relay',
		toc_flow: '02 · Message Crypto Journey',
		toc_pqc: '03 · Post-Quantum & Anti-Downgrade',
		toc_burn: '04 · Ephemeral & Auto-Purge',
		toc_bounds: '05 · Honest Security Boundaries',
		toc_verify: '06 · Zero-Code Self-Verification',
		toc_env_title: 'Live Deployment',
		toc_env_desc: 'Cloudflare Workers + Durable Objects (Memory-only, zero DB)',

		hero_title: 'No Code Required: How AegisChat Ensures Even the Operator Cannot Read Your Messages',
		hero_desc: 'This page transparently explains the live vjjj.de deployment (Cloudflare Workers edge architecture) — its encryption layers, visual data flows, self-destruct lifecycle, and honest threat boundaries.',
		stat_db_val: '0 Database',
		stat_db_lbl: 'No messages, passwords, or accounts stored',
		stat_layers_val: '3 Layers',
		stat_layers_lbl: 'Outer AES-GCM + Inner XChaCha20',
		stat_pbkdf2_val: '300,000x',
		stat_pbkdf2_lbl: 'PBKDF2 iterations for room password',
		stat_pqc_val: 'ML-KEM-768',
		stat_pqc_lbl: 'Optional NIST FIPS 203 hybrid PQC',

		s1_title: 'Live Deployment Architecture: Cloudflare Blind Relay',
		s1_lead: 'vjjj.de runs on Cloudflare\'s global edge network using static Assets and a single memory-only WebSocket relay (ChatRoom Durable Object). No database or persistent object storage is attached.',
		s1_analogy: '💡 Plain-English Analogy: Think of the Cloudflare server as a blindfolded courier — your browser locks each message inside a safe only your peer can open, then puts it in a tamper-evident bag. The courier only passes boxes between peers in the same room; it has no key and keeps no copy.',
		s1_cap: 'Fig 1 · Live vjjj.de (Cloudflare Workers + Durable Object) Zero-Knowledge Blind Relay Topology',
		s1_t1_h: 'Worker Edge Security Gate',
		s1_t1_p: 'Every WebSocket upgrade is checked for same-origin (blocking CSWSH). Strict CSP headers block arbitrary inline scripts, iframes, and geolocation/camera/mic/screen-capture permissions.',
		s1_t2_h: 'Memory-Only Ephemeral Relay Keys',
		s1_t2_p: 'The ChatRoom Durable Object generates a non-extractable RSA-2048 keypair strictly in RAM (never persisted to storage) for outer tunnel setup. Hard limits: 30 peers/room, 200 concurrent clients, 8MB max frame.',
		s1_t3_h: 'Zero Persistence & Zero History',
		s1_t3_p: 'Only active socket references live in memory. There are no message tables, file tables, or user tables. Refreshing or leaving wipes your local session immediately.',

		s2_title: 'The Complete Encryption Journey of a Message',
		s2_lead: 'Before a single byte leaves your device, your browser applies four cryptographic layers locally. Plaintext never leaves your device memory.',
		s2_cap: 'Fig 2 · Local Encryption, Blind Relay Forwarding, and Peer Verification Flow',
		s2_st1_t: 'STEP 1 · Local Slow Password Derivation',
		s2_st1_h: 'The server never sees your room name or password',
		s2_st1_p: 'Room names are SHA-256 hashed for routing. Room passwords undergo 300,000 PBKDF2-HMAC-SHA256 iterations locally and feed directly into session key derivation. Same room name with a different password is a completely isolated room.',
		s2_st2_t: 'STEP 2 · Signed Handshakes Against MITM',
		s2_st2_h: 'ECDSA P-256 Identity Signatures + Tiered TOFU',
		s2_st2_p: 'Every X25519 ephemeral public key is signed by a local ECDSA P-256 identity key. If a malicious relay swaps keys, verification fails immediately. Peers can also compare pairwise safety numbers out-of-band.',
		s2_st3_t: 'STEP 3 · Authenticated E2EE (AEAD)',
		s2_st3_h: 'XChaCha20-Poly1305 + Directional AAD',
		s2_st3_p: 'Peers derive pairwise keys via X25519 + HKDF-SHA256 and encrypt payloads with 256-bit keys and 192-bit random nonces. Directional AAD (A>B) and monotonic sequence counters block tampering, replay, and reflection attacks.',
		s2_st4_t: 'STEP 4 · Outer Relay Tunnel',
		s2_st4_h: 'ECDH P-384 + AES-256-GCM Transport Wrapper',
		s2_st4_p: 'On top of TLS/WSS, each client establishes an ECDH P-384 + AES-256-GCM control channel with the Worker, protecting relay signaling frames from inspection or modification.',

		s3_title: 'Optional Post-Quantum Encryption (PQC) & Anti-Downgrade',
		s3_lead: 'Classical elliptic-curve cryptography is secure today, but future quantum computers could decrypt traffic recorded now — known as Harvest-Now-Decrypt-Later (HNDL).',
		s3_analogy: '💡 Plain-English Analogy: Classical mode uses one strong mechanical lock (X25519). Enabling PQC adds a second quantum-resistant lock (ML-KEM-768). Even if one lock is ever broken in the future, the other still keeps your messages safe.',
		s3_cap: 'Fig 3 · X25519 + ML-KEM-768 Hybrid Upgrade, Explicit Key Confirmation, and Downgrade Isolation',
		s3_st1_t: 'On-Demand Lazy Loading',
		s3_st1_h: 'Off by default, one click on 🛡 to upgrade',
		s3_st1_p: 'Zero overhead when off. When enabled, the browser downloads the ~0.6–1MB ML-KEM-768 (NIST FIPS 203) WebAssembly module once and re-negotiates every pairwise session in place without reloading.',
		s3_st2_t: 'No Silent Downgrades',
		s3_st2_h: 'Locked pqKey + Optional PQC-Only Mode',
		s3_st2_p: 'The cipher suite is cryptographically bound into HKDF and confirmed via pqok. If a peer downgrades, your client locks pqKey and isolates them. PQC-only mode sends only a placeholder to non-upgraded peers, preventing classical-copy leaks.',

		s4_title: 'Burn-After-Reading, One-Click Recall & Purge on Leave',
		s4_lead: 'Beyond transport security, AegisChat actively wipes sensitive messages and file chunks from browser memory on both ends.',
		s4_cap: 'Fig 4 · Lifecycle of Ephemeral Destruction Triggers and Unified Cleanup',
		s4_c1_h: '🔥 1–10s Burn-After-Reading (Starts When Viewed)',
		s4_c1_p: 'Hold (or right-click) Send to pick 1–10s. To handle network latency fairly, the countdown starts only when the recipient has the page in foreground and the room open. Notifications mask content as [Burn-after-reading message].',
		s4_c2_h: '🧹 One-Click Recall All My Messages',
		s4_c2_p: 'Tap Recall in the top bar to broadcast an encrypted recall_all command (strictly authenticated by sender clientId), instantly erasing text, images, fullscreen modals, and file transfer caches on all peers.',
		s4_c3_h: '🚪 Auto-Purge on Room Leave',
		s4_c3_p: 'Whether you click Exit or close the browser tab, the relay\'s standard leave event (l-) automatically triggers every remaining peer to destroy all messages and cached files you sent.',

		s5_title: 'Honest Security Boundaries: What It Protects vs. What It Cannot',
		s5_lead: 'No system is magic. Real transparency means clearly stating both strong guarantees and inherent architectural limits.',
		th_threat: 'Scenario / Threat',
		th_status: 'Protection',
		th_detail: 'Technical Basis & Honest Limits',
		b1_t: 'Relay server or ISP reading/tampering with messages or files',
		b1_s: 'Fully Protected',
		b1_d: 'End-to-end XChaCha20-Poly1305 AEAD + directional AAD. Relay only sees ciphertext; 1-bit modification fails verification.',
		b2_t: 'Server compromise or forced chat history export',
		b2_s: 'Fully Protected',
		b2_d: 'Zero-database architecture. The Durable Object holds only active RAM connections — there is no history to dump.',
		b3_t: 'Malicious relay swapping keys or silently downgrading PQC',
		b3_s: 'Fully Protected',
		b3_d: 'ECDSA P-256 handshake signatures + TOFU safety numbers + HKDF suite binding & downgrade isolation.',
		b4_t: 'Harvest-Now-Decrypt-Later (future quantum adversary)',
		b4_s: 'Protected w/ PQC',
		b4_d: 'Enabling 🛡 PQC mixes X25519 + ML-KEM-768. Does not retroactively protect messages sent before enabling.',
		b5_t: 'Network metadata (IP address, online times, ciphertext size)',
		b5_s: 'Inherent Limit',
		b5_d: 'A blind relay must route WebSocket connections by room hash. Pair with a VPN or Tor if you need network-layer anonymity.',
		b6_t: 'Recipient taking a physical photo or copying text manually',
		b6_s: 'Out of Scope',
		b6_d: 'Browser printing/PDF export and display-capture permissions are blocked, but physical cameras cannot be prevented by software.',

		s6_title: '3-Step Zero-Code Self-Verification for Everyone',
		s6_lead: 'You do not need to read source code to verify these claims. Your browser\'s built-in tools let you confirm them in under 3 minutes.',
		v1_h: 'Watch the encrypted traffic yourself',
		v1_p: 'Press F12 → open Network → filter by WS (WebSocket) → click the connection and open Messages. Send "hello" in a room: you will only see opaque encrypted frames — never "hello" or your room password.',
		v2_h: 'Confirm zero third-party trackers',
		v2_p: 'Reload the homepage with Network open. Every script, stylesheet, font, and emoji asset loads directly from vjjj.de with zero analytics, ads, or external CDNs.',
		v3_h: 'Verify Live Code Matches Published Source',
		v3_p: 'Open the /source/ audit page below to browse every source file, download the deterministic source.zip, and compare SHA-256 hashes against the live JS/CSS assets running in your browser.',
		v3_btn: 'Open /source/ Audit Page →',

		footer_note: 'Documents the live vjjj.de Cloudflare Workers deployment · ISC Open Source License',
		footer_home: 'Back to Chat',
		footer_source: 'Source Audit',

		// SVG Labels
		svg1_ca_t: 'Client A Browser',
		svg1_ca_s: 'Plaintext lives only in RAM',
		svg1_ca_1: '1. PBKDF2 Password KDF',
		svg1_ca_2: '2. X25519 (+ ML-KEM)',
		svg1_ca_3: '3. XChaCha20 AEAD Encrypt',
		svg1_cf_t: 'Cloudflare Edge Blind Relay',
		svg1_cf_s: 'Zero DB · Cannot decrypt body',
		svg1_cf_1: 'Worker: Origin + Strict CSP',
		svg1_cf_2: 'ChatRoom DO: RAM-only relay',
		svg1_cf_3: 'Ephemeral RSA-2048 (no disk)',
		svg1_cb_t: 'Client B Browser',
		svg1_cb_s: 'Plaintext lives only in RAM',
		svg1_cb_1: '1. Verify sig & replay seq',
		svg1_cb_2: '2. Decrypt & render locally',
		svg1_cb_3: '3. Burn timer / leave purge',
		svg1_wire: 'WSS Double-Encrypted Frame (Outer AES-256-GCM · Inner XChaCha20-Poly1305)',

		svg2_n1_t: 'Password & Identity',
		svg2_n1_s: 'PBKDF2 300k + ECDSA Sig',
		svg2_n2_t: 'Inner E2EE Cipher',
		svg2_n2_s: 'XChaCha20-Poly1305 + AAD',
		svg2_n3_t: 'Outer Relay Tunnel',
		svg2_n3_s: 'ECDH P-384 + AES-256-GCM',
		svg2_n4_t: 'Cloudflare Relay',
		svg2_n4_s: 'Unwraps outer · Blind to inner',
		svg2_n5_t: 'Peer Verification',
		svg2_n5_s: 'Checks AAD/Seq · Decrypts',

		svg3_n1_t: 'Classical (Default)',
		svg3_n1_s: 'X25519 + XChaCha20',
		svg3_n2_t: 'Tap 🛡 Enable PQC',
		svg3_n2_s: 'Lazy-load ML-KEM-768 WASM',
		svg3_n3_t: 'Hybrid Key KDF',
		svg3_n3_s: 'HKDF(X25519 || ML-KEM || PWD)',
		svg3_n4_t: 'pqok Confirmation',
		svg3_n4_s: 'Active Quantum Shield',
		svg3_n5_t: 'Anti-Downgrade Lock',
		svg3_n5_s: 'Peer downgrades → locks pqKey & isolates',

		svg4_t1_t: '🔥 1-10s Burn Timer',
		svg4_t1_s: 'Starts only when visible',
		svg4_t2_t: '🧹 One-Click Recall',
		svg4_t2_s: 'Encrypted recall_all broadcast',
		svg4_t3_t: '🚪 Room Leave / Close',
		svg4_t3_s: 'Server l- leave broadcast',
		svg4_out_t: 'Unified Local Memory Wipe',
		svg4_out_s: 'Remove DOM · Purge RAM history · Wipe file chunks · Close image modal'
	}
};

function safeGetLS(key) {
	try { return localStorage.getItem(key); } catch { return null; }
}
function safeSetLS(key, val) {
	try { localStorage.setItem(key, val); } catch { /* ignore */ }
}

function detectLanguage() {
	try {
		const raw = safeGetLS('settings');
		if (raw) {
			const parsed = JSON.parse(raw);
			if (parsed && (parsed.language === 'zh' || parsed.language === 'en')) {
				return parsed.language;
			}
		}
	} catch { /* ignore */ }

	const candidates = [];
	if (Array.isArray(navigator.languages)) candidates.push(...navigator.languages);
	if (navigator.language) candidates.push(navigator.language);
	for (const c of candidates) {
		if (typeof c !== 'string' || !c.trim()) continue;
		const p = c.trim().toLowerCase().replace(/_/g, '-').split('-')[0];
		if (p === 'zh' || p === 'cmn' || p === 'yue' || p === 'wuu') return 'zh';
		if (p === 'en') return 'en';
	}
	return 'en';
}

function applyThemeFromStorage() {
	const savedScheme = safeGetLS('aegis_color_scheme');
	const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
	const scheme = (savedScheme === 'light' || savedScheme === 'dark')
		? savedScheme
		: (prefersDark ? 'dark' : 'light');
	document.documentElement.setAttribute('data-color-scheme', scheme);

	try {
		const raw = safeGetLS('settings');
		if (raw) {
			const cfg = JSON.parse(raw);
			if (cfg && cfg.theme) {
				document.documentElement.setAttribute('data-term-theme', cfg.theme);
			}
		}
	} catch { /* ignore */ }
	updateThemeBtn(scheme);
}

function updateThemeBtn(scheme) {
	const btn = document.getElementById('theme-toggle');
	if (!btn) return;
	btn.textContent = scheme === 'dark' ? '☀️' : '🌙';
	btn.title = scheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
}

let currentLang = detectLanguage();

function applyLanguage(lang) {
	currentLang = (lang === 'zh' || lang === 'en') ? lang : 'en';
	const dict = I18N[currentLang];
	document.documentElement.lang = currentLang === 'zh' ? 'zh-CN' : 'en';
	document.title = dict.page_title;

	document.querySelectorAll('[data-t]').forEach((el) => {
		const key = el.getAttribute('data-t');
		if (key && dict[key] !== undefined) {
			el.textContent = dict[key];
		}
	});

	const langBtn = document.getElementById('lang-toggle');
	if (langBtn) {
		langBtn.textContent = currentLang === 'zh' ? 'EN' : '中文';
	}
}

function setupTocHighlight() {
	const sections = Array.from(document.querySelectorAll('section[id]'));
	const links = Array.from(document.querySelectorAll('.toc-list a, .mobile-toc a'));
	if (!sections.length || !links.length || typeof IntersectionObserver === 'undefined') return;

	const setActive = (id) => {
		links.forEach((a) => {
			a.classList.toggle('active', a.getAttribute('href') === '#' + id);
		});
	};

	const observer = new IntersectionObserver((entries) => {
		for (const entry of entries) {
			if (entry.isIntersecting) {
				setActive(entry.target.id);
				break;
			}
		}
	}, { rootMargin: '-18% 0px -65% 0px', threshold: 0.01 });

	sections.forEach((sec) => observer.observe(sec));
	setActive(sections[0].id);
}

function init() {
	applyThemeFromStorage();
	applyLanguage(currentLang);
	setupTocHighlight();

	const themeBtn = document.getElementById('theme-toggle');
	if (themeBtn) {
		themeBtn.addEventListener('click', () => {
			const cur = document.documentElement.getAttribute('data-color-scheme') === 'light' ? 'light' : 'dark';
			const next = cur === 'dark' ? 'light' : 'dark';
			document.documentElement.setAttribute('data-color-scheme', next);
			safeSetLS('aegis_color_scheme', next);
			updateThemeBtn(next);
		});
	}

	const langBtn = document.getElementById('lang-toggle');
	if (langBtn) {
		langBtn.addEventListener('click', () => {
			const next = currentLang === 'zh' ? 'en' : 'zh';
			applyLanguage(next);
			try {
				const raw = safeGetLS('settings');
				const cfg = raw ? JSON.parse(raw) : {};
				if (cfg && typeof cfg === 'object') {
					cfg.language = next;
					safeSetLS('settings', JSON.stringify(cfg));
				}
			} catch { /* ignore */ }
		});
	}
}

if (document.readyState === 'loading') {
	document.addEventListener('DOMContentLoaded', init);
} else {
	init();
}

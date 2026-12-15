// Simple i18n utility for AegisChat
// AegisChat 简单国际化工具

// Language definitions
// 语言定义
const LANGUAGES = {
	en: {
		code: 'en',
		name: 'English',
		translations: {
			// Meta tags for SEO
			'meta.description': 'AegisChat - True end-to-end encrypted chat system, no database, all messages encrypted locally, server only relays encrypted data, supports Cloudflare Workers, Docker, self-hosting and local development.',
			'meta.keywords': 'end-to-end encryption, security, chat, WebSocket, Cloudflare Workers, JavaScript, E2EE, anonymous communication, AES, ECDH, RSA, ChaCha20, security, open source, AegisChat, shuaiplus',
			'meta.og_title': 'AegisChat - End-to-End Encrypted Chat System',
			'meta.og_description': 'AegisChat is a zero-knowledge, end-to-end encrypted open source chat system where all encryption and decryption is done locally on the client side, and servers cannot access plaintext. Supports multi-platform deployment, secure, anonymous, no message history.',
			'meta.twitter_title': 'AegisChat - End-to-End Encrypted Chat System',
			'meta.twitter_description': 'AegisChat is a zero-knowledge, end-to-end encrypted open source chat system where all encryption and decryption is done locally on the client side, and servers cannot access plaintext.',
			
			// Login and main UI
			'ui.enter_node': 'Enter a Room',
			'ui.username': 'Username',
			'ui.node_name': 'Room Name',
			'ui.node_password': 'Room Password',
			'ui.optional': '(optional)',
			'ui.enter': 'Enter',
			'ui.connecting': 'Connecting...',
			'ui.node_exists': 'Room already exists',
			'ui.my_name': 'My Name',
			'ui.members': 'Members',
			'ui.message': 'Message',
			'ui.private_message_to': 'Private Message to',
			'ui.me': ' (me)',
			'ui.anonymous': 'Anonymous',
			'ui.start_private_chat': 'Select for private chat',
			'ui.quick_or': 'or one-click enter',
			'ui.quick_public': 'Quick Start (Public)',
			'ui.quick_encrypted': 'Quick Start (Encrypted)',
			'ui.quick_appointment': '📅 Book a Room (QR)',
			'ui.link_copied': 'Encrypted room link copied — share it so others can join',
			'ui.tagline_prefix': 'End-to-End Encrypted · Burn After Reading · Optional',
			'ui.tagline_pqc': 'Post-Quantum (PQC)',
			'ui.status_line': '[E2EE] Zero-Knowledge Blind Relay · Ephemeral · ML-KEM-768',
			'ui.tech_guide': 'Tech Details',
			'ui.source_audit': 'Source Audit',
			// Post-quantum mode
			'quantum.menu_enable': 'Enable post-quantum encryption',
			'quantum.menu_disable': 'Disable post-quantum mode',
			'quantum.badge_on': 'Post-quantum (PQC)',
			'quantum.badge_off': 'Encrypted',
			'quantum.status_quantum': 'Post-quantum (PQC)',
			'quantum.status_partial': 'Partly upgraded',
			'quantum.status_classical': 'Classical E2EE',
			'quantum.modal_title': 'Enable post-quantum (PQC) encryption?',
			'quantum.locked_placeholder': '🔒 This is a post-quantum (PQC) message. Upgrade the protocol to view it.',
			'quantum.modal_body': 'This will switch the room to a quantum-resistant key exchange (X25519 + ML-KEM-768).',
			'quantum.modal_renegotiate': 'All members must re-negotiate: every one-on-one session key will be re-derived in place (no page reload). Past messages are not retroactively protected.',
			'quantum.modal_overhead': 'Cost for members who enable it:',
			'quantum.modal_overhead_wasm': 'Browser downloads a one-time ~0.6-1 MB WebAssembly crypto module.',
			'quantum.modal_overhead_size': 'Handshake public keys grow from 32 B to ~1.2 KB per member (~30x wire size).',
			'quantum.modal_overhead_cpu': 'A few ms of extra CPU per peer during handshake (one-time).',
			'quantum.modal_compat': 'Members on an older client cannot negotiate post-quantum and will be shown as "not ready" — the room will not silently claim to be quantum.',
			'quantum.modal_downgrade': 'Once enabled, this mode cannot be silently downgraded by the server. Disabling requires explicit local confirmation.',
			'quantum.cancel': 'Cancel',
			'quantum.confirm': 'Enable & re-negotiate',
			'quantum.load_notready': 'Post-quantum module unavailable, staying on classical encryption.',
			'quantum.enabled_msg': 'Post-quantum mode requested. Waiting for all members to finish re-negotiation.',
			'quantum.allready_msg': 'All members are quantum-resistant.',
			'quantum.await_members': 'Quantum mode ready. Waiting for other members.',
			'quantum.partial_msg': 'Quantum with {pq}/{total} peers; others not enabled.',
			'quantum.peer_request': '{name} is requesting post-quantum mode. Tap the 🛡 button (top-right) to enable and upgrade.',
			'quantum.btn_enable': '🛡 Enable post-quantum',
			'quantum.btn_tooltip_off': 'Click to enable post-quantum encryption for this room',
			'quantum.btn_tooltip_on': 'Post-quantum mode is on; click to view / disable',
			'quantum.downgrade_confirm_title': 'Disable post-quantum mode?',
			'quantum.downgrade_warn': 'This lowers security to classical E2EE. Sessions already recorded could later be broken by a quantum adversary. If other members keep post-quantum enabled, you will be isolated from them until you re-enable post-quantum (or they also downgrade).',
			'quantum.downgrade_confirm': 'I understand, downgrade',
			'quantum.downgrade_blocked': '🛡 Blocked downgrade request from {name}: post-quantum remains active and this peer is now isolated (messages blocked). To resume, they can re-enable post-quantum, or you can manually disable post-quantum.',
			'quantum.explain_link': 'What is post-quantum encryption?',
			'quantum.explain_title': 'About post-quantum encryption',
			'quantum.explain_threat_t': 'Why now: Harvest-Now-Decrypt-Later',
			'quantum.explain_threat_b': "Today's key exchange (Curve25519/P-384) and RSA are breakable by Shor's algorithm on a future quantum computer. Attackers can record your ciphertext now and decrypt it later, once quantum machines exist. This mode defends against that.",
			'quantum.explain_kem_t': 'ML-KEM-768 hybrid key exchange',
			'quantum.explain_kem_b': 'Session keys are derived from X25519 (classical) + ML-KEM-768 (the NIST-standard post-quantum KEM). Even if one breaks in the future, the other still protects you — security only goes up.',
			'quantum.explain_aead_t': 'Authenticated encryption (AEAD) + HKDF',
			'quantum.explain_aead_b': 'End-to-end messages use XChaCha20-Poly1305 AEAD (tamper-evident, with room/endpoint AAD and replay protection) instead of unauthenticated ChaCha20, and the relay channel uses AES-256-GCM; post-quantum session keys are derived via HKDF with key confirmation, so a silent downgrade breaks decryption instead of passing unnoticed.',
			'quantum.explain_cost_t': 'What you pay for it',
			'quantum.explain_cost_b': 'The first time you enable it, your browser downloads a one-time ~0.6-1MB WebAssembly crypto module; handshake public keys grow from 32B to about 1.2KB per member; each peer spends a few extra ms of CPU during re-negotiation. The server does not pay extra (Workers support ML-KEM natively).',
			'quantum.explain_scope_t': 'Scope and limits',
			'quantum.explain_scope_b': 'It protects the long-term confidentiality of message bodies only. It does not hide metadata (who is in a room, message size/timing) and does not retroactively protect messages sent before enabling it.',
			'quantum.explain_close': 'Got it',
			'identity.safety_btn': 'Verify safety number (anti man-in-the-middle)',
			'identity.warning': '⚠️ Cannot verify {name}\'s identity signature; the connection may be intercepted by a man-in-the-middle. Session refused.',
			'identity.mark_verified': 'Mark as verified',
			'identity.verified_done': 'Marked this member\'s identity as verified.',
			
			// Settings panel
			'settings.title': 'Settings',
			'settings.notification': 'Notification Settings',
			'settings.theme': 'Theme Settings',
			'settings.language': 'Language Settings',
			'settings.desktop_notifications': 'Desktop Notifications',
			'settings.sound_notifications': 'Sound Notifications',
			'settings.language_switch': 'Language',
			'settings.chinese': 'Chinese',
			'settings.english': 'English',
			
			// File upload and transfer
			'file.selected_files': 'Selected Files',
			'file.clear_all': 'Clear All',
			'file.cancel': 'Cancel',
			'file.send_files': 'Send Files',			'file.sending': 'Sending',
			'file.receiving': 'Receiving',
			'file.files': 'files',
			'file.total': 'Total',
			'file.files_selected': '{count} files selected, {size} total',
			'file.upload_files': 'Upload Files',
			'file.attach_file': 'Attach file',
			'file.no_password_required': 'No password required',
			'file.drag_drop': 'Drag and drop files here',
			'file.or': 'or',
			'file.browse_files': 'browse files',
			
			// Notifications and messages
			'notification.enabled': 'Notifications enabled',
			'notification.alert_here': 'You will receive alerts here.',
			'notification.not_supported': 'Notifications are not supported by your browser.',
			'notification.allow_browser': 'Please allow notifications in your browser settings.',
			'notification.image': '[image]',
			'notification.private': '(Private)',
			
			// Actions and menu
			'action.share': 'Share',
			'action.exit': 'Exit',
			'action.recall_mine': 'Recall My Messages',
			'action.recall_mine_short': 'Recall',
			'action.recall_mine_title': 'Recall all messages I sent in this room',
			'burn.title': '🔥 Burn after reading (starts when viewed)',
			'burn.off': 'OFF',
			'burn.send_tooltip': 'Click to send · Hold for 1-10s burn timer',
			'burn.hold_tip': '🔥 Hold Send for 1-10s burn timer',
			'burn.placeholder_hint': 'Message · Hold Send for burn timer',
			'burn.placeholder_active': '🔥 {sec}s burn active · Type message',
			'burn.set_on': '🔥 Burn timer: {sec}s (starts on view)',
			'burn.set_off': 'Burn-after-reading disabled',
			'burn.notification_hidden': '[Burn-after-reading message]',
			'action.emoji': 'Emoji',
			'action.settings': 'Settings',
			'action.back': 'Back',
			'action.copied': 'Copied to clipboard!',
			'action.share_copied': 'Share link copied!',
			'action.copy_failed': 'Copy failed, text:',
			'action.copy_url_failed': 'Copy failed, url:',
			'action.nothing_to_copy': 'Nothing to copy',
			'action.copy_not_supported': 'Copy not supported in this environment',
			'action.action_failed': 'Action failed. Please try again.',
			'action.cannot_share': 'Cannot share:',
					// System messages
			'system.security_warning': '⚠️ This link uses an old format. Room data is not encrypted.',
			'system.file_send_failed': 'Failed to send files:',
			'system.joined': 'joined the conversation',
			'system.left': 'left the conversation',
			'system.left_purged': 'left (messages purged)',
			'system.recalled_mine': 'Recalled {count} message(s)',
			'system.recalled_none': 'No sent messages to recall',
			'system.peer_recalled': '{name} recalled all messages',
			'system.secured': 'connection secured',
			'system.private_message_failed': 'Cannot send private message to',
			'system.private_file_failed': 'Cannot send private file to',
			'system.user_not_connected': 'User might not be fully connected.',
					// Help page
			'help.title': 'User Guide',
			'help.back_to_login': 'Back to Login',
			'help.usage_guide': 'User Guide',
			'help.what_is_AegisChat': '🔐 What is AegisChat?',			'help.what_is_AegisChat_desc': 'AegisChat is a true zero-knowledge end-to-end encrypted chat system. With a database-free architecture, all messages are encrypted locally on your device, and the server serves only as an encrypted data relay, unable to access any plaintext. It runs in two security levels: classical E2EE (default) and an optional post-quantum mode.',
			'help.pq': '🛡 Post-quantum encryption (optional)',
			'help.pq_desc': 'AegisChat can switch a room to a quantum-resistant key exchange (X25519 + ML-KEM-768). It is off by default; turn it on per room via the 🛡 toggle when you need long-term secrecy.',
			'help.pq_why': 'Why',
			'help.pq_why_desc': "Today's elliptic-curve / RSA key exchange is breakable by a future quantum computer. Attackers can record your encrypted traffic now and decrypt it later (Harvest-Now-Decrypt-Later). This mode defends against that.",
			'help.pq_how': 'How',
			'help.pq_how_desc': 'Session keys combine X25519 (classical) with ML-KEM-768 (NIST FIPS 203 post-quantum KEM) via HKDF with key confirmation. Message bodies use XChaCha20-Poly1305 AEAD and the relay uses AES-256-GCM; optional PQC-only mode blocks classical copies to non-upgraded peers, and silent downgrades fail decryption.',
			'help.pq_cost': 'Cost',
			'help.pq_cost_desc': 'Enabling downloads a one-time ~0.6-1MB WebAssembly module, grows handshake public keys from 32B to ~1.2KB per member, and adds a few ms CPU per peer during re-negotiation. The server pays nothing extra.',
			'help.pq_note_title': 'Note',
			'help.pq_note': 'It protects the long-term confidentiality of message bodies only; it does not hide metadata and does not retroactively protect earlier messages. All members must be on a post-quantum-capable client.',
			'help.how_to_start': '🚀 Quick Start',
			'help.step_username': 'Enter Username',
			'help.step_username_desc': 'Choose a display name for the room, can be any name you like',
			'help.step_node_name': 'Set Room Name',
			'help.step_node_name_desc': 'Unique identifier for the room, equivalent to room number',
			'help.step_password': 'Set Room Password',
			'help.step_password_desc': 'Used to distinguish different rooms while participating in encryption process to enhance security',
			'help.step_join': 'Click "Join Room"',
			'help.step_join_desc': 'System will automatically generate encryption keys and start secure chatting',
			'help.security_features': '🔑 Security Features',
			'help.e2e_encryption': '🛡️ Authenticated E2EE (AEAD)',
			'help.e2e_encryption_desc': 'Uses X25519 key exchange + XChaCha20-Poly1305 AEAD (directional AAD & anti-replay) for messages and AES-256-GCM for the relay; tamper-evident and readable only by peers',
			'help.identity_auth': '🔏 Identity Signing & Anti-MITM',
			'help.identity_auth_desc': 'Handshakes are signed with ECDSA P-256 identity keys (TOFU) to block relay key substitution, with pairwise safety numbers for out-of-band verification',
			'help.burn_after_reading': '🔥 Burn After Reading (1–10s)',
			'help.burn_after_reading_desc': 'Hold (or right-click) Send to set a 1–10s self-destruct timer; countdown starts only when viewed by the recipient, automatically wiping text, images, and file caches',
			'help.recall_and_purge': '🧹 One-Click Recall & Purge on Leave',
			'help.recall_and_purge_desc': 'Recall all messages and files you sent in a room with one click; leaving a room or closing the tab automatically destroys all your sent messages on peers',
			'help.password_enhanced_encryption': '🔐 Password-Enhanced Isolation',
			'help.password_enhanced_encryption_desc': 'Room password directly participates in key derivation, isolating rooms with the same name but different passwords',
			'help.no_history': '🚫 Zero History & Anti-Print',
			'help.no_history_desc': 'No database, all messages live only in session memory, notifications hide burn-message bodies, and browser printing/PDF export is blocked',
			'help.anonymous_communication': '🎭 Complete Anonymity',
			'help.anonymous_communication_desc': 'No account registration required, no personal information collected',
			'help.source_verifiable': '🔍 Verifiable Source & Self-Hosting',
			'help.source_verifiable_desc': 'Supports self-hosting; the /source/ audit page publishes source code, deterministic source.zip, and SHA-256 hashes of live deployed assets',
			'help.usage_tips': '💡 Usage Tips',
			'help.important_note': '⚠️ Important Note',
			'help.room_isolation_note': 'Same room name but different passwords are two completely independent rooms that cannot communicate with each other.',
			'help.tip_burn_timer': 'Ephemeral & Recall',
			'help.tip_burn_timer_desc': 'Hold Send to configure 1–10s burn-after-reading; tap the top-bar Recall button anytime to clear all messages you sent',
			'help.tip_private_chat': 'Private Chat & QR Booking',
			'help.tip_private_chat_desc': 'Click a member for 1-on-1 encrypted chat, or use Quick Start / QR Booking to generate strong random room credentials',
			'help.tip_group_chat': 'Group Chat',
			'help.tip_group_chat_desc': 'Use simple and memorable room names and passwords for easy multi-user joining',
			'help.tip_security_reminder': 'Security Reminder',
			'help.tip_security_reminder_desc': 'Both room name and password must be exactly the same to enter the same room',
			'help.tip_password_strategy': 'Password Strategy',
			'help.tip_password_strategy_desc': 'Recommend using strong passwords containing letters, numbers and symbols',

			// Legal & compliance notice
			'legal.banner': 'By using this service, you agree to comply with all applicable laws in your jurisdiction.',
			'legal.link': 'Legal Notice',
			'legal.title': 'Legal & Compliance Notice (VJJJ.DE / AegisChat)',
			'legal.sec1_t': '1. Purpose & Technical Neutrality',
			'legal.sec1_b': 'This site (vjjj.de) is an open-source (ISC-licensed) end-to-end encrypted (E2EE) communication tool provided for legitimate privacy protection, security research, and technical exchange.',
			'legal.sec2_t': '2. Compliance with Local Laws',
			'legal.sec2_b': 'You are solely responsible for ensuring that your use of this service complies with all applicable laws and regulations in your jurisdiction (and your peers\' jurisdictions). If the use of encrypted communication tools is restricted or prohibited in your region, please do not use this service.',
			'legal.sec3_t': '3. Zero-Knowledge Architecture & Liability',
			'legal.sec3_b': 'All encryption and decryption happen locally on client devices with no message database. The relay server only forwards ciphertext, holds no decryption keys, and cannot view, moderate, or recover any content. Users bear sole legal responsibility for all content they transmit; the operator and contributors assume no liability for user conduct.',
			'legal.sec4_t': '4. Service "As Is"',
			'legal.sec4_b': 'This service is provided "AS IS" without warranty of any kind. The operator reserves the right to restrict access or discontinue the service at any time without prior notice.',
			'legal.sec5_t': '5. Contact',
			'legal.sec5_b': 'For compliance inquiries or infrastructure-level reports, please contact: abuse@vjjj.de.',

			// Contact author (PGP encrypted email)
			'contact.link': 'Contact',
			'contact.title': 'Contact Author (PGP Only)',
			'contact.badge': 'PGP ENCRYPTED EMAIL ONLY',
			'contact.email_label': 'Email',
			'contact.key_meta': 'RSA-4096 · Key ID 1BB841E6 · Expires 2028-12-14',
			'contact.fp_label': 'PGP Fingerprint (40-hex)',
			'contact.rule_title': 'Before You Email',
			'contact.rule_1': 'Encrypt your message with the PGP public key below. Unencrypted plaintext emails may be ignored.',
			'contact.rule_2': 'Attach or paste your own PGP public key so I can send an encrypted reply.',
			'contact.rule_3': 'Do not put sensitive details in the Subject line (email headers are not PGP-encrypted).',
			'contact.copy_email': 'Copy',
			'contact.copy_fp': 'Copy Fingerprint',
			'contact.copy_key': 'Copy PGP Key',
			'contact.download_key': 'Download pgp.txt',
			'contact.copied': 'Copied ✓',
			'contact.copy_fail': 'Copy failed — download pgp.txt',
			'contact.loading': 'Loading...'
		}
	},
	zh: {
		code: 'zh',
		name: '中文',
		translations: {
			// Meta tags for SEO
			'meta.description': 'AegisChat - 真正的端到端加密聊天系统，无数据库，所有消息本地加密，服务器仅做加密数据中转，支持 Cloudflare Workers、Docker、自托管和本地开发。',
			'meta.keywords': '端到端加密, 安全, 聊天, WebSocket, Cloudflare Workers, JavaScript, E2EE, 匿名通信, AES, ECDH, RSA, ChaCha20, 安全, 开源, AegisChat, shuaiplus',
			'meta.og_title': 'AegisChat - 端到端加密聊天系统',
			'meta.og_description': 'AegisChat 是一个端到端加密的开源聊天系统，所有加密解密均在客户端本地完成，服务器无法获取明文。支持多平台部署，安全、匿名、无历史消息。',
			'meta.twitter_title': 'AegisChat - 端到端加密聊天系统',
			'meta.twitter_description': 'AegisChat 是一个端到端加密的开源聊天系统，所有加密解密均在客户端本地完成，服务器无法获取明文。',
			
			// Login and main UI
			'ui.enter_node': '进入新的房间',
			'ui.username': '用户名',
			'ui.node_name': '房间名称',
			'ui.node_password': '房间密码',
			'ui.optional': '（可选）',
			'ui.enter': '确定进入',
			'ui.connecting': '连接中...',
			'ui.node_exists': '此房间已存在',
			'ui.my_name': '我的名字',
			'ui.members': '在线成员',
			'ui.message': '消息',
			'ui.private_message_to': '私信给',
			'ui.me': '（我）',
			'ui.anonymous': '匿名用户',
			'ui.start_private_chat': '选择用户开始私信',
			'ui.quick_or': '或一键进入',
			'ui.quick_public': '快速开始（公开）',
			'ui.quick_encrypted': '快速开始（加密）',
			'ui.quick_appointment': '📅 预约房间（生成二维码）',
			'ui.link_copied': '加密房间链接已复制,发给朋友即可加入',
			'ui.tagline_prefix': '端到端加密 · 阅后即焚 · 可选',
			'ui.tagline_pqc': '后量子加密(PQC)',
			'ui.status_line': '[E2EE] 零知识盲中继 · 阅后即焚 · ML-KEM-768',
			'ui.tech_guide': '技术详解',
			'ui.source_audit': '开源审计',
			// 后量子模式
			'quantum.menu_enable': '开启后量子加密',
			'quantum.menu_disable': '关闭后量子模式',
			'quantum.badge_on': '后量子(PQC)',
			'quantum.badge_off': '已加密',
			'quantum.status_quantum': '后量子加密(PQC)',
			'quantum.status_partial': '部分升级',
			'quantum.status_classical': '经典端到端加密',
			'quantum.modal_title': '开启后量子加密(PQC)?',
			'quantum.locked_placeholder': '🔒 这是一条后量子加密(PQC)消息,升级到后量子协议后可查看。',
			'quantum.modal_body': '这会把该房间切换到后量子密钥协商(X25519 + ML-KEM-768)。',
			'quantum.modal_renegotiate': '需要全员重新协商:每一对点对点会话密钥都会就地重新派生(不刷新页面)。切换前的历史消息不会被追溯保护。',
			'quantum.modal_overhead': '开启成员需承担的开销:',
			'quantum.modal_overhead_wasm': '浏览器一次性下载约 0.6–1 MB 的 WebAssembly 加密模块。',
			'quantum.modal_overhead_size': '握手公钥由每人 32 字节增长到约 1.2 KB(链路上约 30×)。',
			'quantum.modal_overhead_cpu': '握手时每成员多花几毫秒 CPU(一次性)。',
			'quantum.modal_compat': '使用旧版客户端的成员无法协商后量子,会被标记为"未就绪"——房间绝不会谎称已进入后量子。',
			'quantum.modal_downgrade': '开启后服务器无法静默降级;关闭需本地显式确认。',
			'quantum.cancel': '取消',
			'quantum.confirm': '开启并重新协商',
			'quantum.load_notready': '后量子模块不可用,保持经典加密。',
			'quantum.enabled_msg': '已请求后量子模式,等待全员完成重协商。',
			'quantum.allready_msg': '所有成员均已后量子。',
			'quantum.await_members': '后量子已就绪,等待其他成员。',
			'quantum.partial_msg': '已与 {pq}/{total} 个对端后量子,其余未开启。',
			'quantum.peer_request': '{name} 正在请求后量子模式,点击右上角 🛡 可开启升级。',
			'quantum.btn_enable': '🛡 开启后量子',
			'quantum.btn_tooltip_off': '点击为本房间开启后量子加密',
			'quantum.btn_tooltip_on': '后量子已开启;点击查看/关闭',
			'quantum.downgrade_confirm_title': '关闭后量子模式?',
			'quantum.downgrade_warn': '这将把安全级别降回经典端到端。已录制的会话将来可能被量子攻击破解。若房间内其他成员仍保持后量子，降级后将被隔离无法收发消息，重新开启后量子即可恢复。',
			'quantum.downgrade_confirm': '我已理解,降级',
			'quantum.downgrade_blocked': '🛡 已拦截来自 {name} 的降级请求：你仍开启着后量子加密，已将其隔离（无法收发消息）。如需恢复，请让对方重新开启后量子，或在本端手动关闭后量子。',
			'quantum.explain_link': '什么是后量子加密？',
			'quantum.explain_title': '关于后量子加密',
			'quantum.explain_threat_t': '为什么要做：先窃取、后解密（HNDL）',
			'quantum.explain_threat_b': '当前的密钥协商（Curve25519 / P-384）和 RSA，将来会被量子计算机的 Shor 算法攻破。攻击者可以现在就录下你的密文，等量子机器成熟后再解密。本模式就是防御这种攻击。',
			'quantum.explain_kem_t': 'ML-KEM-768 混合密钥协商',
			'quantum.explain_kem_b': '会话密钥由 X25519（经典）+ ML-KEM-768（NIST 标准化的后量子 KEM）混合派生。即使将来其中一个被攻破，另一个仍能兜底——安全性只增不减。',
			'quantum.explain_aead_t': '认证加密（AEAD）+ HKDF',
			'quantum.explain_aead_b': '端到端正文采用 XChaCha20-Poly1305 认证加密（可检测篡改，绑定房间/通信双方 AAD 与防重放序号）替代无认证的 ChaCha20，中继通道采用 AES-256-GCM；后量子会话密钥经 HKDF 派生并带密钥确认，任何静默降级都会直接失败而不会被悄悄放行。',
			'quantum.explain_cost_t': '开启的代价',
			'quantum.explain_cost_b': '首次开启时浏览器一次性下载约 0.6–1MB 的 WebAssembly 加密模块；握手公钥由每人 32 字节增长到约 1.2KB；每位成员在重协商时多花几毫秒 CPU。服务器不增加额外成本（Workers 原生支持 ML-KEM）。',
			'quantum.explain_scope_t': '范围与局限',
			'quantum.explain_scope_b': '它只保护消息正文的长期机密性，不隐藏元数据（谁在哪个房间、消息大小/时序），也不追溯保护开启之前已发送的消息。',
			'quantum.explain_close': '我知道了',
			'identity.safety_btn': '核对安全码(防中间人)',
			'identity.warning': '⚠️ 无法验证 {name} 的身份签名,连接可能被中间人劫持,已拒绝建立会话。',
			'identity.mark_verified': '标记已验证',
			'identity.verified_done': '已标记该成员身份为已验证。',
			
			// Settings panel
			'settings.title': '设置',
			'settings.notification': '通知设置',
			'settings.theme': '主题设置',
			'settings.language': '语言设置',
			'settings.desktop_notifications': '桌面通知',
			'settings.sound_notifications': '声音通知',
			'settings.language_switch': '语言',
			'settings.chinese': '中文',
			'settings.english': 'English',
			
			// File upload and transfer
			'file.selected_files': '已选择的文件',
			'file.clear_all': '清空所有',
			'file.cancel': '取消',
			'file.send_files': '发送文件',			'file.sending': '发送中',
			'file.receiving': '接收中',
			'file.files': '个文件',
			'file.total': '总计',
			'file.files_selected': '选中 {count} 个文件，总计 {size}',
			'file.upload_files': '上传文件',
			'file.attach_file': '附加文件',
			'file.no_password_required': '无需密码',
			'file.drag_drop': '拖拽文件到此处',
			'file.or': '或',
			'file.browse_files': '浏览文件',
			
			// Notifications and messages
			'notification.enabled': '通知已启用',
			'notification.alert_here': '您将在此处收到通知。',
			'notification.not_supported': '您的浏览器不支持通知功能。',
			'notification.allow_browser': '请在浏览器设置中允许通知。',
			'notification.image': '[图片]',
			'notification.private': '（私信）',
			
			// Actions and menu
			'action.share': '分享',
			'action.exit': '退出',
			'action.recall_mine': '撤回我发的消息',
			'action.recall_mine_short': '撤回',
			'action.recall_mine_title': '一键撤回我在本房间发送的所有消息',
			'burn.title': '🔥 阅后即焚（对方查看后计时）',
			'burn.off': '关闭',
			'burn.send_tooltip': '点击发送 · 长按设置 1-10s 阅后即焚',
			'burn.hold_tip': '🔥 长按发送设 1-10s 阅后即焚',
			'burn.placeholder_hint': '输入消息 · 长按发送设倒计时',
			'burn.placeholder_active': '🔥 {sec}s 阅后即焚 · 输入消息',
			'burn.set_on': '🔥 阅后即焚 {sec}s（查看后计时）',
			'burn.set_off': '已关闭阅后即焚',
			'burn.notification_hidden': '[阅后即焚消息]',
			'action.emoji': '表情',
			'action.settings': '设置',
			'action.back': '返回',
			'action.copied': '已复制到剪贴板！',
			'action.share_copied': '分享链接已复制！',
			'action.copy_failed': '复制失败，文本：',
			'action.copy_url_failed': '复制失败，链接：',
			'action.nothing_to_copy': '没有内容可复制',
			'action.copy_not_supported': '此环境不支持复制功能',
			'action.action_failed': '操作失败，请重试。',
			'action.cannot_share': '无法分享：',
					// System messages
			'system.security_warning': '⚠️ 此链接使用旧格式，房间数据未加密。',
			'system.file_send_failed': '文件发送失败：',
			'system.joined': '加入了对话',
			'system.left': '离开了对话',
			'system.left_purged': '已离开（消息已销毁）',
			'system.recalled_mine': '已撤回全部消息（{count} 条）',
			'system.recalled_none': '当前没有可撤回的消息',
			'system.peer_recalled': '{name} 已撤回全部消息',
			'system.secured': '已建立端到端安全连接',
			'system.private_message_failed': '无法发送私信给',
			'system.private_file_failed': '无法发送私密文件给',
			'system.user_not_connected': '用户可能未完全连接。',
			
			// Help page
			'help.title': '使用说明',
			'help.back_to_login': '返回登录',
			'help.usage_guide': '使用说明',
			'help.what_is_AegisChat': '🔐 什么是 AegisChat？',			'help.what_is_AegisChat_desc': 'AegisChat 是一个真正的端到端加密聊天系统。采用无数据库架构，所有消息在您的设备上本地加密，服务器仅作为加密数据的中转站，无法获取任何明文。它提供两种安全等级：经典端到端加密（默认）与可选的后量子加密模式。',
			'help.pq': '🛡 后量子加密（可选）',
			'help.pq_desc': 'AegisChat 可将房间切换为后量子的密钥协商（X25519 + ML-KEM-768）。它默认关闭，当你需要长期保密时，通过 🛡 开关按房间开启。',
			'help.pq_why': '为什么',
			'help.pq_why_desc': '当前的椭圆曲线 / RSA 密钥交换，将来会被量子计算机攻破。攻击者可现在录下你的加密流量、日后解密（先窃取、后解密 HNDL）。本模式用于防御这种攻击。',
			'help.pq_how': '怎么做',
			'help.pq_how_desc': '会话密钥由 X25519（经典）+ ML-KEM-768（NIST FIPS 203 后量子 KEM）经 HKDF 混合派生并带密钥确认，正文使用 XChaCha20-Poly1305 AEAD 认证加密，中继通道使用 AES-256-GCM；支持开启「仅后量子（PQC-only）」杜绝向未升级成员发送经典副本，任何静默降级都会直接解密失败。',
			'help.pq_cost': '代价',
			'help.pq_cost_desc': '开启时浏览器一次性下载约 0.6–1MB 的 WebAssembly 模块，握手公钥由每人 32 字节增长到约 1.2KB，重协商时每成员多花几毫秒 CPU。服务器不增加额外成本。',
			'help.pq_note_title': '说明',
			'help.pq_note': '它只保护消息正文的长期机密性，不隐藏元数据，也不追溯保护开启前的旧消息。需要所有成员都使用支持后量子的客户端。',
			'help.how_to_start': '🚀 快速开始',
			'help.step_username': '输入用户名',
			'help.step_username_desc': '选择一个在房间中显示的昵称，可以是任何您喜欢的名称',
			'help.step_node_name': '设置房间名',
			'help.step_node_name_desc': '房间的唯一标识符，相当于房间号',
			'help.step_password': '设置房间密码',
			'help.step_password_desc': '用于区分不同房间，同时参与加密过程，提升安全性',
			'help.step_join': '点击"加入房间"',
			'help.step_join_desc': '系统将自动生成加密密钥，开始安全聊天',
			'help.security_features': '🔑 安全特性',
			'help.e2e_encryption': '🛡️ 认证端到端加密（AEAD）',
			'help.e2e_encryption_desc': '采用 X25519 密钥协商与 XChaCha20-Poly1305 认证加密（含方向性 AAD 与防重放序号），中继通道采用 AES-256-GCM，防篡改且仅通信双方可解密',
			'help.identity_auth': '🔏 身份签名与防中间人',
			'help.identity_auth_desc': '握手阶段使用长期身份密钥（ECDSA P-256）签名验签（TOFU），拒绝中继掉包公钥，并支持成员间核对安全码',
			'help.burn_after_reading': '🔥 阅后即焚（1–10s 可见后计时）',
			'help.burn_after_reading_desc': '长按（或右键）发送按钮可设置 1–10 秒查看时间，接收端实际可见时才开始倒计时，到期自动销毁文字、图片与文件缓存',
			'help.recall_and_purge': '🧹 一键撤回与离房销毁',
			'help.recall_and_purge_desc': '支持顶栏一键撤回自己在本房间发出的全部消息与文件；离开房间或关闭页面时，对端将自动销毁你发出的所有内容',
			'help.password_enhanced_encryption': '🔐 密码增强与房间隔离',
			'help.password_enhanced_encryption_desc': '房间密码直接参与密钥派生，同名不同密码的房间彼此完全隔离',
			'help.no_history': '🚫 零历史记录与防留痕',
			'help.no_history_desc': '无数据库架构，消息仅存于内存；阅后即焚通知自动隐藏正文，并屏蔽浏览器打印与导出 PDF',
			'help.anonymous_communication': '🎭 完全匿名',
			'help.anonymous_communication_desc': '无需注册账户，不收集任何个人信息',
			'help.source_verifiable': '🔍 源码可审计与自托管',
			'help.source_verifiable_desc': '支持独立自托管部署，/source/ 审计页公开源码、确定性打包及线上运行产物的 SHA-256 哈希核验',
			'help.usage_tips': '💡 使用技巧',
			'help.important_note': '⚠️ 重要提示',
			'help.room_isolation_note': '相同房间名但不同密码的是两个完全独立的房间，无法相互通信。',
			'help.tip_burn_timer': '阅后即焚与撤回',
			'help.tip_burn_timer_desc': '长按发送按钮开启 1–10 秒阅后即焚；随时可点顶栏撤回按钮清空自己发出的全部消息',
			'help.tip_private_chat': '私信与预约房间',
			'help.tip_private_chat_desc': '点击成员可发起一对一加密私信，也可通过“快速开始”或“预约房间（二维码）”生成随机高强度凭据',
			'help.tip_group_chat': '群聊',
			'help.tip_group_chat_desc': '使用简单易记的房间名和密码，方便多人加入',
			'help.tip_security_reminder': '安全提醒',
			'help.tip_security_reminder_desc': '房间名和密码都需要完全一致才能进入同一个房间',
			'help.tip_password_strategy': '密码策略',
			'help.tip_password_strategy_desc': '建议使用包含字母、数字和符号的强密码',

			// Legal & compliance notice
			'legal.banner': '使用本服务即表示您承诺遵守所在国家及地区的适用法律法规。',
			'legal.link': '合规声明',
			'legal.title': '合规与免责声明（VJJJ.DE / AegisChat）',
			'legal.sec1_t': '1. 工具定位与技术中立',
			'legal.sec1_b': '本站（vjjj.de）是基于开源协议（ISC）部署的端到端加密（E2EE）通信工具，仅用于合法的个人隐私保护、安全研究与技术交流。',
			'legal.sec2_t': '2. 遵守所在地法律',
			'legal.sec2_b': '使用本服务前，请确保您及通信双方的使用行为符合各自所在国家及地区的全部适用法律法规。若您所在地区的法律对加密通信工具的使用有特殊限制或禁止性规定，请勿使用本服务。',
			'legal.sec3_t': '3. 零知识架构与责任边界',
			'legal.sec3_b': '本系统采用客户端本地加密与无数据库设计，中继节点仅转发密文，不持有解密密钥，无法查看、审查或恢复任何通信内容。用户对其发送、接收及分享的全部内容自行承担独立法律责任，本站及开源贡献者不承担任何连带责任。',
			'legal.sec4_t': '4. 服务现状与终止权利',
			'legal.sec4_b': '本服务按“现状（AS IS）”提供，不作可用性或持续运营承诺。运营方保留在必要时随时调整、限制访问或停止服务的权利。',
			'legal.sec5_t': '5. 联系与反馈',
			'legal.sec5_b': '如有合规咨询或基础设施层面的滥用反馈，请联系：abuse@vjjj.de。',

			// 联系作者（PGP 加密邮件）
			'contact.link': '联系作者',
			'contact.title': '联系作者（仅限 PGP 加密邮件）',
			'contact.badge': '仅接受 PGP 端到端加密邮件',
			'contact.email_label': '联系邮箱',
			'contact.key_meta': 'RSA-4096 · Key ID 1BB841E6 · 有效期至 2028-12-14',
			'contact.fp_label': 'PGP 公钥指纹（40 位核验）',
			'contact.rule_title': '发信须知',
			'contact.rule_1': '请务必使用下方 PGP 公钥加密邮件正文后再发送，未加密的明文邮件可能会被直接忽略。',
			'contact.rule_2': '请在邮件中附上你自己的 PGP 公钥（附件或正文），以便作者加密回信。',
			'contact.rule_3': '邮件主题（Subject）默认不加密，请勿在标题中填写任何敏感信息。',
			'contact.copy_email': '复制',
			'contact.copy_fp': '复制指纹',
			'contact.copy_key': '复制完整公钥',
			'contact.download_key': '下载 pgp.txt',
			'contact.copied': '已复制 ✓',
			'contact.copy_fail': '复制失败，请直接下载',
			'contact.loading': '读取中...'
		}
	}
};

// Current language
// 当前语言
let currentLanguage = 'en';

// Get translation for a key
// 获取翻译文本
export function t(key, fallback = key) {
	const lang = LANGUAGES[currentLanguage];
	if (lang && lang.translations && lang.translations[key]) {
		return lang.translations[key];
	}
	return fallback;
}

// Set current language
// 设置当前语言
export function setLanguage(langCode) {
	if (LANGUAGES[langCode]) {
		currentLanguage = langCode;
		// Update document language attribute
		// 更新文档语言属性
		document.documentElement.lang = langCode;
		
		// Update static HTML texts
		// 更新HTML中的静态文本
		updateStaticTexts();
		
		// Dispatch language change event for other components to listen
		// 派发语言变更事件供其他组件监听
		window.dispatchEvent(new CustomEvent('languageChange', { 
			detail: { language: langCode } 
		}));
	}
}

// Get current language
// 获取当前语言
export function getCurrentLanguage() {
	return currentLanguage;
}

// Get all available languages
// 获取所有可用语言
export function getAvailableLanguages() {
	return Object.keys(LANGUAGES).map(code => ({
		code,
		name: LANGUAGES[code].name
	}));
}

// Initialize i18n with settings
// 根据设置初始化国际化
export function initI18n(settings) {
	if (settings && settings.language) {
		setLanguage(settings.language);
	} else {
		// Auto-detect browser language
		// 自动检测浏览器语言
		const browserLang = detectBrowserLanguage();
		setLanguage(browserLang);
	}
}

// Detect browser language and return supported language code
// 检测浏览器全局语言并返回支持的语言代码（简体/繁体等中文变体均匹配中文，英文及其他语种默认英文）
function detectBrowserLanguage() {
	const candidates = [];
	if (typeof navigator !== 'undefined') {
		if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
			candidates.push(...navigator.languages);
		}
		if (navigator.language) candidates.push(navigator.language);
		if (navigator.userLanguage) candidates.push(navigator.userLanguage);
		if (navigator.browserLanguage) candidates.push(navigator.browserLanguage);
	}

	for (const raw of candidates) {
		if (typeof raw !== 'string' || !raw.trim()) continue;
		const normalized = raw.trim().toLowerCase().replace(/_/g, '-');
		const primary = normalized.split('-')[0];
		// 匹配简体中文、繁体中文及各类中文地区/方言标签（zh-CN / zh-TW / zh-HK / zh-MO / zh-SG / zh-Hans / zh-Hant / cmn / yue / wuu）
		if (primary === 'zh' || primary === 'cmn' || primary === 'yue' || primary === 'wuu') {
			return 'zh';
		}
		if (primary === 'en') {
			return 'en';
		}
	}

	// Default fallback to English
	return 'en';
}

// Update static HTML text elements
// 更新HTML中的静态文本元素
export function updateStaticTexts() {
	// 如果DOM还没准备好，等待DOM准备好再更新
	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', () => updateStaticTexts());
		return;
	}
	
	// Update login title
	const loginTitle = document.getElementById('login-title');
	if (loginTitle) {
		loginTitle.textContent = t('ui.enter_node', 'Enter a Room');
	}
		// Update login form content with new translations
	const loginFormContainer = document.getElementById('login-form');
	if (loginFormContainer) {
		// Use a custom event to trigger form regeneration instead of dynamic import
		// 使用自定义事件触发表单重新生成，而不是动态导入
		window.dispatchEvent(new CustomEvent('regenerateLoginForm'));
	}
	
	// Update sidebar username label
	const sidebarUsername = document.getElementById('sidebar-username');
	if (sidebarUsername) {
		// Use a custom event to update sidebar username instead of dynamic import
		// 使用自定义事件更新侧边栏用户名，而不是动态导入
		window.dispatchEvent(new CustomEvent('updateSidebarUsername'));
	}
	// Update "Enter a Room" text in sidebar
	const joinRoomText = document.getElementById('join-room-text');
	if (joinRoomText) {
		joinRoomText.textContent = t('ui.enter_node', 'Enter a Room');
	}
	
	// Update Members title in rightbar
	const membersTitle = document.getElementById('members-title');
	if (membersTitle) {
		membersTitle.textContent = t('ui.members', 'Members');
	}
	
	// Update settings title
	const settingsTitle = document.getElementById('settings-title');
	if (settingsTitle) {
		settingsTitle.textContent = t('settings.title', 'Settings');
	}
	
	// Update message placeholder
	const messagePlaceholder = document.querySelector('.input-field-placeholder');
	if (messagePlaceholder) {
		messagePlaceholder.textContent = t('ui.message', 'Message');
	}
	
	// Update attach button title
	const attachBtn = document.querySelector('.chat-attach-btn');
	if (attachBtn) {
		attachBtn.title = t('file.attach_file', 'Attach file');
	}
	
	// Update emoji button title
	const emojiBtn = document.querySelector('.chat-emoji-btn');
	if (emojiBtn) {
		emojiBtn.title = t('action.emoji', 'Emoji');
	}
		// Update settings button title
	const settingsBtn = document.getElementById('settings-btn');
	if (settingsBtn) {
		settingsBtn.title = t('action.settings', 'Settings');
		settingsBtn.setAttribute('aria-label', t('action.settings', 'Settings'));
	}
		// Update back button title
	const backBtn = document.getElementById('settings-back-btn');
	if (backBtn) {
		backBtn.title = t('action.back', 'Back');
		backBtn.setAttribute('aria-label', t('action.back', 'Back'));
	}
	
	// Update all elements with data-i18n attribute
	// 更新所有具有data-i18n属性的元素
	const i18nElements = document.querySelectorAll('[data-i18n]');
	i18nElements.forEach(element => {
		const key = element.getAttribute('data-i18n');
		if (key) {
			element.textContent = t(key, element.textContent || key);
		}
	});
	
	// Update all elements with data-i18n-title attribute
	// 更新所有具有data-i18n-title属性的元素
	const i18nTitleElements = document.querySelectorAll('[data-i18n-title]');
	i18nTitleElements.forEach(element => {
		const key = element.getAttribute('data-i18n-title');
		if (key) {
			element.title = t(key, element.title || key);
		}
	});
	
	// Update meta tags
	// 更新meta标签
	updateMetaTags();
}

// Update meta tags with current language
// 使用当前语言更新meta标签
function updateMetaTags() {
	// Update description meta tag
	const metaDescription = document.querySelector('meta[name="description"]');
	if (metaDescription) {
		metaDescription.content = t('meta.description', metaDescription.content);
	}
	
	// Update keywords meta tag
	const metaKeywords = document.querySelector('meta[name="keywords"]');
	if (metaKeywords) {
		metaKeywords.content = t('meta.keywords', metaKeywords.content);
	}
	
	// Update og:title meta tag
	const metaOgTitle = document.querySelector('meta[property="og:title"]');
	if (metaOgTitle) {
		metaOgTitle.content = t('meta.og_title', metaOgTitle.content);
	}
	
	// Update og:description meta tag
	const metaOgDescription = document.querySelector('meta[property="og:description"]');
	if (metaOgDescription) {
		metaOgDescription.content = t('meta.og_description', metaOgDescription.content);
	}
	
	// Update twitter:title meta tag
	const metaTwitterTitle = document.querySelector('meta[name="twitter:title"]');
	if (metaTwitterTitle) {
		metaTwitterTitle.content = t('meta.twitter_title', metaTwitterTitle.content);
	}
	
	// Update twitter:description meta tag
	const metaTwitterDescription = document.querySelector('meta[name="twitter:description"]');
	if (metaTwitterDescription) {
		metaTwitterDescription.content = t('meta.twitter_description', metaTwitterDescription.content);
	}
}

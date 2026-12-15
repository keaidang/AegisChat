// AegisChat core cryptographic client for secure chat
// AegisChat 安全聊天的核心加密客户端

import {
	sha256
} from 'js-sha256';
import {
	ec as elliptic
} from 'elliptic';
import {
	Buffer
} from 'buffer';
// 后量子/加固改造:套件协商、长期身份密钥、AEAD、HKDF、惰性 KEM seam
import {
	SUITE,
	capabilities,
	pickMutual,
	canTransition,
	rank,
	getFloor,
	raiseFloor,
	clearFloor
} from './crypto/suites.js';
import {
	ensureKem
} from './pq/kem.js';
// PQ 会话密钥协商所需的纯 JS HKDF + 拼接
import {
	hkdf,
	concat
} from './crypto/hkdf.js';
// H2:客户端之间的消息改用认证加密。v2f 升级为 XChaCha20-Poly1305(24 字节随机 nonce),
// 消除长生命周期 pairwise 密钥下 12 字节随机 nonce 的生日碰撞风险(@noble 文档明确警告)。
import {
	xchacha20poly1305
} from '@noble/ciphers/chacha.js';
// v2h:服务器↔客户端通道改用 AES-GCM(替换原来无 MAC 的 AES-256-CBC + 零填充)
import {
	gcm
} from '@noble/ciphers/aes.js';
// H1:长期身份密钥 + 握手签名/验签 + 带外安全码
import {
	getIdentityPublicB64,
	signB64,
	verifyB64,
	pairSafetyNumber
} from './crypto/identity.js';
window.Buffer = Buffer;

// Main AegisChat class for secure communication
// 用于安全通信的 AegisChat 主类
class AegisChat {
	// Initialize AegisChat instance
	// 初始化 AegisChat 实例
	constructor(config = {}, callbacks = {}) {
		this.config = {
			rsaPublic: config.rsaPublic || '',
			wsAddress: config.wsAddress || '',
			reconnectDelay: config.reconnectDelay || 3000,
			pingInterval: config.pingInterval || 20000,
			debug: config.debug || false,
		};
		this.callbacks = {
			onServerClosed: callbacks.onServerClosed || null,
			onServerSecured: callbacks.onServerSecured || null,
			onClientSecured: callbacks.onClientSecured || null,
			onClientList: callbacks.onClientList || null,
			onClientMessage: callbacks.onClientMessage || null,
			onQuantumChange: callbacks.onQuantumChange || null,
			onPeerPqRequest: callbacks.onPeerPqRequest || null,
			onIdentityWarning: callbacks.onIdentityWarning || null,
			onServerKeyChanged: callbacks.onServerKeyChanged || null,
		};
		// ---- 后量子模式状态(默认全关 → 与现有经典行为逐字节一致,零回归) ----
		this.quantum = {
			requested: false,        // 用户是否已开启后量子模式
			pqOnly: false,           // 房间级"仅后量子":开启后消息只发给已协商 PQC 的对端,其余显示占位提示
			kemReady: false,         // liboqs-wasm 是否已加载就绪
			loadReason: '',          // 未就绪原因(用于如实上报,绝不谎称已后量子)
			generation: 0,           // 重协商代号,防旧握手被重放"降级"
			perPeer: Object.create(null),             // clientId -> { suite, floor }
		};
		// 真实 ML-KEM 实例(开启后量子且模块就绪时填充)
		this.kemImpl = null;
		this.SERVER_KEY_STORAGE = 'nodecrypt_server_key';
		try {
			this.clientEc = new elliptic('curve25519')
		} catch (error) {
			this.logEvent('constructor', error, 'error')
		}
		this.serverKeys = null;
		this.serverShared = null;
		this.myClientId = null;
		this.credentials = null;
		this.connection = null;
		this.reconnect = null;
		this.ping = null;
		// 安全:Phase3-2 本连接的 clientId(由 server-key 告知)
		this.myClientId = null;
		// 安全:P2-7 用无原型对象。serverDecrypted.c 由服务器提供,若为 '__proto__'/'constructor',
		// 普通对象会取到 Object.prototype 并被写入 peerIdPub,随后 for...in 把继承属性枚举成"成员"。
		this.channel = Object.create(null);
		this._sessionPeerBindings = Object.create(null);
		this.setCredentials = this.setCredentials.bind(this);
		this.connect = this.connect.bind(this);
		this.destruct = this.destruct.bind(this);
		this.onOpen = this.onOpen.bind(this);
		this.onMessage = this.onMessage.bind(this);
		this.onError = this.onError.bind(this);
		this.onClose = this.onClose.bind(this);
		this.logEvent = this.logEvent.bind(this);
		this.isOpen = this.isOpen.bind(this);
		this.isClosed = this.isClosed.bind(this);
		this.startReconnect = this.startReconnect.bind(this);
		this.stopReconnect = this.stopReconnect.bind(this);
		this.startPing = this.startPing.bind(this);
		this.stopPing = this.stopPing.bind(this);
		this.disconnect = this.disconnect.bind(this);
		this.sendMessage = this.sendMessage.bind(this);
		this.sendChannelMessage = this.sendChannelMessage.bind(this);
		this.encryptServerMessage = this.encryptServerMessage.bind(this);
		this.decryptServerMessage = this.decryptServerMessage.bind(this);
		this.encryptClientMessage = this.encryptClientMessage.bind(this);
		this.decryptClientMessage = this.decryptClientMessage.bind(this)
	}

	// Set user credentials (username, channel, password)
	// 设置用户凭证（用户名、频道、密码）
	// 安全:v2g 房间口令改用慢 KDF(PBKDF2-HMAC-SHA256,300k 迭代,房间名哈希作盐)。
	// 原实现是单次无盐 SHA-256:能算出 xss 的主动中继可对弱口令做廉价离线爆破。
	// 300k 迭代在浏览器约 +0.1~0.2s,仅进房时执行一次。
	async setCredentials(username, channel, password) {
		this.logEvent('setCredentials');
		try {
			const channelHash = sha256(channel);
			const salt = new TextEncoder().encode('aegis-room-v2|' + channelHash);
			const baseKey = await crypto.subtle.importKey(
				'raw', new TextEncoder().encode(String(password || '')), 'PBKDF2', false, ['deriveBits']
			);
			const bits = await crypto.subtle.deriveBits(
				{ name: 'PBKDF2', salt: salt, iterations: 300000, hash: 'SHA-256' }, baseKey, 256
			);
			this.credentials = {
				username: username,
				channel: channelHash,
				password: Buffer.from(new Uint8Array(bits)).toString('hex')
			}
		} catch (error) {
			this.logEvent('setCredentials', error, 'error');
			return (false)
		}
		return (true)
	}

	// Connect to the server
	// 连接到服务器
	connect() {
		if (!this.credentials) {
			return (false)
		}
		this.logEvent('connect', this.config.wsAddress);
		this.stopReconnect();
		this.stopPing();
		this.serverKeys = null;
		this.serverShared = null;
		this.myClientId = null;
		// 安全:P2-7 用无原型对象。serverDecrypted.c 由服务器提供,若为 '__proto__'/'constructor',
		// 普通对象会取到 Object.prototype 并被写入 peerIdPub,随后 for...in 把继承属性枚举成"成员"。
		this.channel = Object.create(null);
		this._sessionPeerBindings = Object.create(null);
		try {
			this.connection = new WebSocket(this.config.wsAddress);
			this.connection.onopen = this.onOpen;
			this.connection.onmessage = this.onMessage;
			this.connection.onerror = this.onError;
			this.connection.onclose = this.onClose
		} catch (error) {
			this.logEvent('connect', error, 'error');
			return (false)
		}
		return (true)
	}

	// 安全:P2-11 尽力清零 per-peer 密钥缓冲(JS 字符串不可变无法清零;Uint8Array/Buffer 可 fill(0))。
	// 局限:这是"尽力而为",无法保证引擎不在别处留副本,不构成对内存转储/冷启动的强保证。
	// opts.keepKem=true 时保留本端 kemPriv(用于对端更换 kemPub 时的单向重协商,避免双方互相重置死循环)。
	_wipePqSecrets(ch, opts) {
		if (!ch) return
		const keepKem = !!(opts && opts.keepKem);
		const fields = keepKem ? ['pqKey', 'ssOut', 'ssIn'] : ['pqKey', 'ssOut', 'ssIn', 'kemPriv'];
		for (const k of fields) {
			const v = ch[k]
			// 若 ch.shared 正指向 pqKey 且即将回退/销毁,注意勿在仍活跃时误清零 ch.shared
			if (v && v !== ch.shared && typeof v.fill === 'function' && typeof v.length === 'number') {
				try { v.fill(0) } catch (e) { /* ignore */ }
			}
			ch[k] = null
		}
		if (!keepKem) {
			ch.kemPub = null;
			ch._kemInflight = null;
		}
		ch._encInflight = false;
		ch._decInflight = false;
	}

	// Clean up and disconnect
	// 清理并断开连接
	destruct() {
		this.logEvent('destruct');
		this.stopReconnect();
		this.stopPing();
		this.reconnect = null;
		this.ping = null;
		this.config = {
			rsaPublic: '',
			wsAddress: '',
			reconnectDelay: 3000,
			pingInterval: 15000,
			debug: false,
		};
		this.callbacks.onServerClosed = null;
		this.callbacks.onServerSecured = null;
		this.callbacks.onClientSecured = null;
		this.callbacks.onClientList = null;
		this.callbacks.onClientMessage = null;
		this.clientEc = null;
		this.serverKeys = null;
		this.serverShared = null;
		this.myClientId = null;
		this.credentials = null;
		if (this.connection) {
			this.connection.onopen = null;
			this.connection.onmessage = null;
			this.connection.onerror = null;
			this.connection.onclose = null;
			try {
				if (typeof this.connection.removeAllListeners === 'function') {
					this.connection.removeAllListeners()
				}
			} catch (error) {
				this.logEvent('destruct', error, 'error')
			}
			try {
				this.connection.close()
			} catch (error) {
				this.logEvent('destruct', error, 'error')
			}
			this.connection = null;
		}
		// 安全:P2-11 断开前清零所有 per-peer 密钥缓冲,再丢弃 channel 引用。
		try {
			for (const clientId in this.channel) this._wipePqSecrets(this.channel[clientId]);
		} catch (error) {
			this.logEvent('destruct', error, 'error')
		}
		// 安全:P2-7 用无原型对象。serverDecrypted.c 由服务器提供,若为 '__proto__'/'constructor',
		// 普通对象会取到 Object.prototype 并被写入 peerIdPub,随后 for...in 把继承属性枚举成"成员"。
		this.channel = Object.create(null);
		this._sessionPeerBindings = Object.create(null);
		return (true)
	}

	// WebSocket open event handler
	// WebSocket 连接打开事件处理
	async onOpen() {
		this.logEvent('onOpen');
		this.startPing();
		try {
			this.serverKeys = await crypto.subtle.generateKey({
				name: 'ECDH',
				namedCurve: 'P-384'
			}, false, ['deriveKey', 'deriveBits']);
			this.serverShared = null;
			this.sendMessage(Buffer.from(await crypto.subtle.exportKey('raw', this.serverKeys.publicKey)).toString('hex'))
		} catch (error) {
			this.logEvent('onOpen', error, 'error')
		}
	}

	// WebSocket message event handler
	// WebSocket 消息事件处理
	async onMessage(event) {
		if (!event || !this.isString(event.data)) {
			return
		}
		if (event.data === 'pong') {
			return
		}
		this.logEvent('onMessage', event.data);
		try {
			const data = JSON.parse(event.data);
			if (data.type === 'server-key') {
				// 安全:Phase3-2 服务端告知本连接的 clientId(P2-22)
				if (typeof data.self === 'string' && data.self) { this.myClientId = data.self; }
				const result = await this.handleServerKey(data.key);
				if (!result) {
					return
				}
			}
		} catch (e) {}
		if (!this.serverShared) {
			const parts = event.data.split('|');
			if (!parts[0] || !parts[1]) {
				return
			}
			try {
				if (await crypto.subtle.verify({
						name: 'RSASSA-PKCS1-v1_5'
					}, await crypto.subtle.importKey('spki', Buffer.from(this.config.rsaPublic, 'base64'), {
						name: 'RSASSA-PKCS1-v1_5',
						hash: {
							name: 'SHA-256'
						}
					}, false, ['verify']), Buffer.from(parts[1], 'base64'), Buffer.from(parts[0], 'hex')) === true) {
					this.serverShared = Buffer.from(await crypto.subtle.deriveBits({
						name: 'ECDH',
						namedCurve: 'P-384',
						public: await crypto.subtle.importKey('raw', Buffer.from(parts[0], 'hex'), {
							name: 'ECDH',
							namedCurve: 'P-384'
						}, true, [])
					}, this.serverKeys.privateKey, 384)).slice(8, 40);
					this.sendMessage(this.encryptServerMessage({
						a: 'j',
						p: this.credentials.channel
					}, this.serverShared));
					if (this.callbacks.onServerSecured) {
						try {
							this.callbacks.onServerSecured()
						} catch (error) {
							this.logEvent('onMessage-server-secured-callback', error, 'error')
						}
					}
				}
			} catch (error) {
				this.logEvent('onMessage', error, 'error')
			}
			return
		}
		const serverDecrypted = this.decryptServerMessage(event.data, this.serverShared);
		// 安全:P0-1 只记中继层动作类型,不 dump 载荷
		this.logEvent('onMessage-server', serverDecrypted && serverDecrypted.a ? ('a=' + serverDecrypted.a) : 'n/a');
		if (!this.isObject(serverDecrypted) || !this.isString(serverDecrypted.a)) {
			return
		}
		// 安全:Phase3-2 支持完整列表(l)与增量(l+ 加入 / l- 离开),配合服务端消除 O(N²) 广播
		if ((serverDecrypted.a === 'l' || serverDecrypted.a === 'l+' || serverDecrypted.a === 'l-') && this.isArray(serverDecrypted.p)) {
			try {
				let payloads = {};
				if (serverDecrypted.a === 'l') {
					// 完整列表:清掉已不在房间的,再为新成员建通道
					for (const clientId in this.channel) {
						if (serverDecrypted.p.indexOf(clientId) < 0) {
							if (this.channel[clientId] && this.channel[clientId].pqRetry) { clearInterval(this.channel[clientId].pqRetry) }
							delete(this.channel[clientId]);
							delete(this.quantum.perPeer[clientId])
						}
					}
					for (const clientId of serverDecrypted.p) {
						if (!this.channel[clientId]) {
							this.channel[clientId] = { username: null, keys: this.clientEc.genKeyPair(), shared: null, _pkgSent: false };
							const pkg = await this._signedPackage(this.channel[clientId].keys.getPublic('hex'));
							if (this.channel[clientId] && !this.channel[clientId]._pkgSent) {
								payloads[clientId] = pkg;
							}
						}
					}
				} else if (serverDecrypted.a === 'l+') {
					for (const clientId of serverDecrypted.p) {
						if (typeof clientId !== 'string' || !clientId) continue;
						if (!this.channel[clientId]) {
							this.channel[clientId] = { username: null, keys: this.clientEc.genKeyPair(), shared: null, _pkgSent: false };
							const pkg = await this._signedPackage(this.channel[clientId].keys.getPublic('hex'));
							if (this.channel[clientId] && !this.channel[clientId]._pkgSent) {
								payloads[clientId] = pkg;
							}
						}
					}
				} else {
					// l- :成员离开
					for (const clientId of serverDecrypted.p) {
						const ch = this.channel[clientId];
						if (!ch) continue;
						if (ch.pqRetry) { clearInterval(ch.pqRetry) }
						delete(this.channel[clientId]);
						delete(this.quantum.perPeer[clientId])
					}
				}
				// 同步过滤已在 await 期间经由单播 a:'c' 发过握手的对端,并原子置 _pkgSent=true 后立刻发送 a:'w'
				const finalPayloads = {};
				for (const cid in payloads) {
					if (this.channel[cid] && !this.channel[cid]._pkgSent) {
						finalPayloads[cid] = payloads[cid];
						this.channel[cid]._pkgSent = true;
					}
				}
				if (Object.keys(finalPayloads).length > 0) {
					this.sendMessage(this.encryptServerMessage({
						a: 'w',
						p: finalPayloads,
					}, this.serverShared))
				}
			} catch (error) {
				this.logEvent('onMessage-list', error, 'error')
			}
			if (this.callbacks.onClientList) {
				let clients = [];
				for (const clientId in this.channel) {
					if (this.channel[clientId].shared && this.channel[clientId].username) {
						clients.push({
							clientId: clientId,
							username: this.channel[clientId].username
						})
					}
				}
				try {
					// 安全:Phase3-2 传入自身 id(P2-22:原先 selfId 恒为 undefined,成员列表永远看不到自己)
					this.callbacks.onClientList(clients, this.myClientId)
				} catch (error) {
					this.logEvent('onMessage-client-list-callback', error, 'error')
				}
			}
			// 成员加入/退出后重算后量子统计(否则徽章停在旧人数)
			this.emitQuantum()
			return
		}
		if (!this.isString(serverDecrypted.p) || !this.isString(serverDecrypted.c)) {
			return
		}
		if (serverDecrypted.a === 'c' && (!this.channel[serverDecrypted.c] || !this.channel[serverDecrypted.c].shared)) {
			const peerId = serverDecrypted.c;
			// 安全:并发守卫 —— 当握手包仍在 await _verifyPackage / _signedPackage 时,对端可能已立即
			// 发来首条加密消息(如 a:'u' 用户名);先暂存待 shared 建立后按序回放,避免被误当握手包丢弃。
			if (this.channel[peerId] && this.channel[peerId]._handshakeInflight) {
				if (!this.channel[peerId]._earlyMsgs) this.channel[peerId]._earlyMsgs = [];
				if (this.channel[peerId]._earlyMsgs.length < 16) {
					this.channel[peerId]._earlyMsgs.push(serverDecrypted.p);
				}
				return
			}
			try {
				if (!this.channel[peerId]) {
					this.channel[peerId] = {
						username: null,
						keys: this.clientEc.genKeyPair(),
						shared: null,
						_pkgSent: false,
						_handshakeInflight: true,
					};
				} else {
					this.channel[peerId]._handshakeInflight = true;
				}
				// 安全:确保本端签名握手包一定先于 a:'u' / a:'pq' 发出。
				// 若 l/l+ 正在 await _signedPackage 尚未发 a:'w',这里立刻补发单播握手并置 _pkgSent=true,
				// 避免对端先收到 a:'u'(无 '.')而被误判为无签名握手包拒绝。
				if (!this.channel[peerId]._pkgSent) {
					this.channel[peerId]._pkgSent = true;
					this.sendMessage(this.encryptServerMessage({
						a: 'c',
						p: await this._signedPackage(this.channel[peerId].keys.getPublic('hex')),
						c: peerId
					}, this.serverShared))
				}
				// H1:验签对端握手包。伪造/结构错误 → 疑似中继掉包,拒绝建立该会话
				const pkg = await this._verifyPackage(serverDecrypted.p);
				if (!this.channel[peerId]) return;
				if (pkg.status === 'forged' || pkg.status === 'bad') {
					this.logEvent('onMessage-client', 'identity verification failed: ' + pkg.status, 'error');
					if (this.callbacks.onIdentityWarning) {
						try { this.callbacks.onIdentityWarning(peerId, pkg.status) } catch (e) { /* ignore */ }
					}
					return
				}
				// 'verified' 合法;'legacy' 无签名 → 见下
				// 安全:P0-3 剥签名攻击 —— 中继把签名段截掉会让握手包退化成裸公钥(status='legacy')。
				// 仅后量子(pqOnly,默认)模式下直接拒绝并告警;否则允许互操作但一定触发"未验证"告警。
				if (pkg.status === 'legacy') {
					if (this.quantum && this.quantum.pqOnly) {
						this.logEvent('onMessage-client', 'rejected unsigned (legacy) handshake under pqOnly', 'error');
						if (this.callbacks.onIdentityWarning) {
							try { this.callbacks.onIdentityWarning(peerId, 'legacy_blocked') } catch (e) { /* ignore */ }
						}
						return
					}
					this.logEvent('onMessage-client', 'peer handshake unsigned (legacy)', 'error');
					if (this.callbacks.onIdentityWarning) {
						try { this.callbacks.onIdentityWarning(peerId, 'legacy') } catch (e) { /* ignore */ }
					}
				}
				this.channel[peerId].peerIdPub = pkg.idPub || null;
				this.channel[peerId].identityVerified = (pkg.status === 'verified');
				// 安全:P2-9 bn.js 的 toString('hex') 会剥掉前导零,必须 padStart 补 0。
				// 原 padEnd(64,'8') 在首字节为 0(概率 1/256)时会把共享秘密最后一字节覆盖成常量 0x88。
				const _xssHex = this.channel[peerId].keys.derive(this.clientEc.keyFromPublic(pkg.xpub, 'hex').getPublic()).toString('hex').padStart(64, '0').substr(0, 64);
				// 缓存原始 X25519 秘密(hex),供经典与 PQ 混合密钥派生复用
				this.channel[peerId].xssHex = _xssHex;
				this.channel[peerId].peerXpk = pkg.xpub;
				this.channel[peerId].shared = this._classicKeyFor(this.channel[peerId]);
				// 安全:v2e 新会话密钥 → 重置接收序号(旧 epoch 的重放消息在新密钥下本就解不开)
				this.channel[peerId].lastInSeq = 0;
				this.sendMessage(this.encryptServerMessage({
					a: 'c',
					p: this.encryptClientMessage({
						a: 'u',
						p: this.credentials.username
					}, this.channel[peerId].shared, peerId, this.channel[peerId]),
					c: peerId
				}, this.serverShared))
				// 记录本会话内对端套件状态(不从 localStorage 自动跨刷新强开后量子,刷新后保持默认经典由用户手动开启)
				this.quantum.perPeer[peerId] = {
					suite: SUITE.CLASSICAL,
					floor: SUITE.CLASSICAL,
					peerIdentity: this.channel[peerId].peerIdPub || null
				};
				// 若本机已开启后量子且模块就绪,则在该会话建立后发起 PQ 协商
				if (this.quantum.requested && this.kemImpl) {
					this.beginPq(peerId)
				}
				// 回放握手期间提前到达的端到端加密消息(如 a:'u')
				const early = this.channel[peerId]._earlyMsgs;
				if (early && early.length > 0) {
					this.channel[peerId]._earlyMsgs = null;
					for (const p of early) {
						if (!this.channel[peerId] || !this.channel[peerId].shared) break;
						this._handleEncryptedClientPayload(peerId, p);
					}
				}
			} catch (error) {
				this.logEvent('onMessage-client', error, 'error')
			} finally {
				if (this.channel[peerId]) {
					this.channel[peerId]._handshakeInflight = false;
				}
			}
			return
		}
		if (serverDecrypted.a === 'c' && this.channel[serverDecrypted.c] && this.channel[serverDecrypted.c].shared) {
			this._handleEncryptedClientPayload(serverDecrypted.c, serverDecrypted.p);
		}
	}

	_handleEncryptedClientPayload(peerId, encryptedPayload) {
		const ch = this.channel[peerId];
		if (!ch || !ch.shared) return;
		let clientDecrypted = this.decryptClientMessage(encryptedPayload, ch.shared, peerId, ch);
		// 安全:当对端曾降级(downgraded/pqReupgrading)但本端仍开启后量子时,
		// 本端 ch.shared 保持旧 pqKey 绝不降级;但允许用经典密钥"仅解密"对端重新发起的
		// PQ 握手控制消息(pq/pqct/pqok),让对端重新点"开启后量子"时无需刷新即可就地恢复 PQC。
		// 严格白名单:任何非 PQ 握手控制包(尤其是 a:'m' 经典聊天消息)一律丢弃,绝不破坏强隔离。
		if (
			(!this.isObject(clientDecrypted) || !this.isString(clientDecrypted.a)) &&
			(ch.pqState === 'downgraded' || ch.pqReupgrading) &&
			this.quantum.requested &&
			this.kemImpl &&
			ch.xssHex &&
			ch.peerXpk &&
			this.credentials
		) {
			const classicKey = this._classicKeyFor(ch);
			const probe = this.decryptClientMessage(encryptedPayload, classicKey, peerId, ch);
			if (this.isObject(probe) && (probe.a === 'pq' || probe.a === 'pqct' || probe.a === 'pqok')) {
				if (ch.pqState === 'downgraded') ch.pqReupgrading = true;
				clientDecrypted = probe;
			}
		}
		// 安全:P0-1 只记动作/类型,绝不 dump 端到端明文
		this.logEvent('onMessage-client', clientDecrypted && clientDecrypted.a ? ('a=' + clientDecrypted.a + (clientDecrypted.t ? (' t=' + clientDecrypted.t) : '')) : 'n/a');
		if (!this.isObject(clientDecrypted) || !this.isString(clientDecrypted.a)) {
			return
		}
		// ---- PQ 协商控制消息(在既有会话密钥保护下交换)----
		if (clientDecrypted.a === 'pq' || clientDecrypted.a === 'pqct' || clientDecrypted.a === 'pqok' || clientDecrypted.a === 'pqoff') {
			this.handlePqMessage(peerId, clientDecrypted)
			return
		}
		if (clientDecrypted.a === 'u' && this.isString(clientDecrypted.p) && clientDecrypted.p.match(/\S+/) && !ch.username) {
			ch.username = clientDecrypted.p.replace(/^\s+/, '').replace(/\s+$/, '');
			if (this.callbacks.onClientSecured) {
				try {
					this.callbacks.onClientSecured({
						clientId: peerId,
						username: ch.username
					})
				} catch (error) {
					this.logEvent('onMessage-client-secured-callback', error, 'error')
				}
			}
			// 安全:v2i 拿到对端用户名后执行 TOFU 身份绑定检查(检测同房间同名成员的身份公钥替换)
			this._autoCheckSafety(peerId);
			// 新对端会话建立:若本机已开启 PQ,补发协商;并刷新房间徽章(把该对端计入 total)
			if (this.quantum.requested && this.kemImpl) {
				this.beginPq(peerId)
			}
			this.emitQuantum()
			return
		}
		if (!ch.username) {
			return
		}
		if (clientDecrypted.a === 'm' && this.isString(clientDecrypted.t) && (this.isString(clientDecrypted.d) || this.isObject(clientDecrypted.d))) {
			if (this.callbacks.onClientMessage) {
				try {
					this.callbacks.onClientMessage({
						clientId: peerId,
						username: ch.username,
						type: clientDecrypted.t,
						data: clientDecrypted.d
					})
				} catch (error) {
					this.logEvent('onMessage-client-message-callback', error, 'error')
				}
			}
		}
	}

	// WebSocket error event handler
	// WebSocket 错误事件处理
	async onError(event) {
		this.logEvent('onError', event, 'error');
		this.disconnect();
		if (this.credentials) {
			this.startReconnect()
		}
		if (this.callbacks.onServerClosed) {
			try {
				this.callbacks.onServerClosed()
			} catch (error) {
				this.logEvent('onError-server-closed-callback', error, 'error')
			}
		}
	}

	// WebSocket close event handler
	// WebSocket 关闭事件处理
	async onClose(event) {
		this.logEvent('onClose', event);
		this.disconnect();
		if (this.credentials) {
			this.startReconnect()
		}
		if (this.callbacks.onServerClosed) {
			try {
				this.callbacks.onServerClosed()
			} catch (error) {
				this.logEvent('onClose-server-closed-callback', error, 'error')
			}
		}
	}

	// Log events for debugging
	// 记录事件日志用于调试
	logEvent(source, message, level) {
		if (this.config.debug) {
			const date = new Date(),
				dateString = date.getFullYear() + '-' + ('0' + (date.getMonth() + 1)).slice(-2) + '-' + ('0' + date.getDate()).slice(-2) + ' ' + ('0' + date.getHours()).slice(-2) + ':' + ('0' + date.getMinutes()).slice(-2) + ':' + ('0' + date.getSeconds()).slice(-2);
			console.log('[' + dateString + ']', (level ? level.toUpperCase() : 'INFO'), source + (message ? ':' : ''), (message ? message : ''))
		}
	}

	// Check if connection is open
	// 检查连接是否已打开
	isOpen() {
		return (this.connection && this.connection.readyState && this.connection.readyState === WebSocket.OPEN ? true : false)
	}

	// Check if connection is closed
	// 检查连接是否已关闭
	isClosed() {
		return (!this.connection || !this.connection.readyState || this.connection.readyState === WebSocket.CLOSED ? true : false)
	}

	// Start reconnect timer
	// 启动重连定时器
	startReconnect() {
		this.stopReconnect();
		this.logEvent('startReconnect');
		this.reconnect = setTimeout(() => {
			this.reconnect = null;
			this.connect()
		}, this.config.reconnectDelay)
	}

	// Stop reconnect timer
	// 停止重连定时器
	stopReconnect() {
		if (this.reconnect) {
			this.logEvent('stopReconnect');
			clearTimeout(this.reconnect);
			this.reconnect = null
		}
	}

	// Start ping timer
	// 启动心跳定时器
	startPing() {
		this.stopPing();
		this.logEvent('startPing');
		this.ping = setInterval(() => {
			this.sendMessage('ping')
		}, this.config.pingInterval)
	}

	// Stop ping timer
	// 停止心跳定时器
	stopPing() {
		if (this.ping) {
			this.logEvent('stopPing');
			clearInterval(this.ping);
			this.ping = null
		}
	}

	// Disconnect from server
	// 从服务器断开连接
	disconnect() {
		this.stopReconnect();
		this.stopPing();
		if (!this.isClosed()) {
			try {
				this.logEvent('disconnect');
				this.connection.close()
			} catch (error) {
				this.logEvent('disconnect', error, 'error')
			}
		}
	}

	// Send a message to the server
	// 向服务器发送消息
	sendMessage(message) {
		try {
			if (this.isOpen()) {
				this.connection.send(message);
				return (true)
			}
		} catch (error) {
			this.logEvent('sendMessage', error, 'error')
		}
		return (false)
	}

	// Send a message to all channels
	// 向所有频道发送消息
	sendChannelMessage(type, data) {
		if (this.serverShared) {
			try {
				let payloads = {};
				for (const clientId in this.channel) {
					if (this.channel[clientId].shared && this.channel[clientId].username) {
						// 房间级"仅后量子"或该对端存在持久化 PQ 下限:未协商 PQC 的对端只收到占位标记,真实内容不发经典副本
						// 撤回控制指令(recall_all)不含新正文,放行给所有已建连对端以确保此前消息可被同步清除
						const locked = (type !== 'recall_all') && (this.quantum.pqOnly || !!this.channel[clientId].floorRequiresPq) && !this.peerIsPq(clientId);
						payloads[clientId] = this.encryptClientMessage(
							locked ? { a: 'm', t: 'pq_locked', d: {} } : { a: 'm', t: type, d: data },
							this.channel[clientId].shared,
							clientId,
							this.channel[clientId]
						);
						if (payloads[clientId].length === 0) {
							return (false)
						}
					}
				}
				if (Object.keys(payloads).length > 0) {
					const payload = this.encryptServerMessage({
						a: 'w',
						p: payloads,
					}, this.serverShared);
					if (!this.isOpen() || payload.length === 0 || payload.length > (8 * 1024 * 1024)) {
						return (false)
					}
					this.connection.send(payload)
				}
				return (true)
			} catch (error) {
				this.logEvent('sendChannelMessage', error, 'error')
			}
		}
		return (false)
	}

	// 私聊发送:遵守"仅后量子"。未协商 PQC 的目标只收到占位标记,不发真实经典副本。
	sendPrivateTo(clientId, obj) {
		const ch = this.channel[clientId];
		if (!ch || !ch.shared || !this.serverShared) return false;
		const locked = (this.quantum.pqOnly || !!ch.floorRequiresPq) && !this.peerIsPq(clientId);
		const payload = locked ? { a: 'm', t: 'pq_locked', d: {} } : obj;
		const relay = this.encryptServerMessage({
			a: 'c',
			p: this.encryptClientMessage(payload, ch.shared, clientId, ch),
			c: clientId
		}, this.serverShared);
		if (!this.isOpen() || relay.length === 0) return false;
		this.connection.send(relay);
		return true;
	}

	// 一键撤回自己在本房间发送的所有消息(广播给房间内所有已建连对端)
	sendRecallAll() {
		return this.sendChannelMessage('recall_all', {});
	}
	// 加密发送给服务器的消息
	// 安全:v2h 改用 AES-256-GCM(带认证标签)。原来是 AES-256-CBC + 零填充且无 MAC,
	// 控制面(成员列表/路由/房间标识)可被翻转比特而不被发现,失败还静默返回 {}。
	encryptServerMessage(message, key) {
		let encrypted = '';
		try {
			const plain = new TextEncoder().encode(JSON.stringify(message));
			const keyBytes = (key instanceof Uint8Array) ? key : new Uint8Array(key);
			const iv = crypto.getRandomValues(new Uint8Array(12));
			const ct = gcm(keyBytes, iv).encrypt(plain);
			encrypted = Buffer.from(iv).toString('base64') + '|' + Buffer.from(ct).toString('base64')
		} catch (error) {
			this.logEvent('encryptServerMessage', error, 'error')
		}
		return (encrypted)
	}

	// Decrypt a message from the server
	// 解密来自服务器的消息
	// 安全:v2h GCM 标签校验失败会抛错(与"丢包"可区分),不再静默返回空对象掩盖篡改
	decryptServerMessage(message, key) {
		let decrypted = {};
		try {
			const parts = String(message).split('|');
			if (parts.length !== 2) return {};
			const keyBytes = (key instanceof Uint8Array) ? key : new Uint8Array(key);
			const iv = new Uint8Array(Buffer.from(parts[0], 'base64'));
			const ct = new Uint8Array(Buffer.from(parts[1], 'base64'));
			const plain = gcm(keyBytes, iv).decrypt(ct);
			decrypted = JSON.parse(new TextDecoder().decode(plain))
		} catch (error) {
			this.logEvent('decryptServerMessage', error, 'error')
		}
		return (decrypted)
	}

	// 安全:v2f AAD 绑定「房间 + 发送方>接收方 + 消息类型」,防跨上下文/跨用途混淆与反射攻击
	// 发送端传 (myClientId, peerId),接收端传 (peerId, myClientId),两端算出的 AAD 完全一致且带方向性
	_aadFor(fromId, toId, type) {
		return new TextEncoder().encode(
			'aegis-v2|' + (this.credentials ? this.credentials.channel : '') + '|' + (fromId || '') + '>' + (toId || '') + '|' + (type || '')
		)
	}

	// Encrypt a message for a client (XChaCha20-Poly1305 AEAD + AAD + replay seq)
	// 格式: b64(nonce) | type(明文,受 AAD 保护) | b64(ct)
	encryptClientMessage(message, key, clientId, ch) {
		let encrypted = '';
		try {
			const type = String((message && (message.t || message.a)) || '').slice(0, 32);
			if (!/^[A-Za-z0-9_]{1,32}$/.test(type)) return '';
			// 安全:v2e 重放保护 —— 注入单调序号 + 时间戳
			let body = message;
			if (ch) {
				ch.sendSeq = (ch.sendSeq || 0) + 1;
				body = Object.assign({}, message, { n: ch.sendSeq, ts: Date.now() });
			}
			const plain = new TextEncoder().encode(JSON.stringify(body));
			const keyBytes = (key instanceof Uint8Array) ? key : new Uint8Array(key);
			const nonce = crypto.getRandomValues(new Uint8Array(24));
			const ct = xchacha20poly1305(keyBytes, nonce, this._aadFor(this.myClientId, clientId, type)).encrypt(plain);
			encrypted = Buffer.from(nonce).toString('base64') + '|' + type + '|' + Buffer.from(ct).toString('base64')
		} catch (error) {
			this.logEvent('encryptClientMessage', error, 'error')
		}
		return (encrypted)
	}

	// Decrypt a message from a client (verifies Poly1305 tag + AAD + replay window)
	decryptClientMessage(message, key, clientId, ch) {
		let decrypted = {};
		try {
			const parts = String(message).split('|');
			if (parts.length !== 3) return {};
			const type = parts[1];
			if (!/^[A-Za-z0-9_]{1,32}$/.test(type)) return {};
			const keyBytes = (key instanceof Uint8Array) ? key : new Uint8Array(key);
			const nonce = new Uint8Array(Buffer.from(parts[0], 'base64'));
			const ct = new Uint8Array(Buffer.from(parts[2], 'base64'));
			const plain = xchacha20poly1305(keyBytes, nonce, this._aadFor(clientId, this.myClientId, type)).decrypt(ct);
			const obj = JSON.parse(new TextDecoder().decode(plain));
			// 安全:v2e 重放保护 —— 强制要求严格递增整数序号与 ±5 分钟窗口内的有效时间戳(缺失即拒收)
			if (ch) {
				if (!obj || typeof obj.n !== 'number' || !Number.isInteger(obj.n) || obj.n <= (ch.lastInSeq || 0)) return {};
				if (typeof obj.ts !== 'number' || !Number.isFinite(obj.ts) || Math.abs(Date.now() - obj.ts) > 5 * 60 * 1000) return {};
				ch.lastInSeq = obj.n;
			}
			decrypted = obj
		} catch (error) {
			this.logEvent('decryptClientMessage', error, 'error')
		}
		return (decrypted)
	}

	// XOR two hex strings
	// 对两个十六进制字符串进行异或
	xorHex(a, b) {
		let result = '',
			hexLength = Math.min(a.length, b.length);
		for (let i = 0; i < hexLength; ++i) {
			result += (parseInt(a.charAt(i), 16) ^ parseInt(b.charAt(i), 16)).toString(16)
		}
		return (result)
	}

	// Check if value is a string
	// 检查值是否为字符串
	isString(value) {
		return (value && Object.prototype.toString.call(value) === '[object String]' ? true : false)
	}

	// Check if value is an array
	// 检查值是否为数组
	isArray(value) {
		return (value && Object.prototype.toString.call(value) === '[object Array]' ? true : false)
	}

	// Check if value is an object
	// 检查值是否为对象
	isObject(value) {
		return (value && Object.prototype.toString.call(value) === '[object Object]' ? true : false)
	}

	// Handle server public key
	// 处理服务器公钥
	async handleServerKey(serverKey) {
		this.logEvent('handleServerKey', 'Received server key');
		// 安全:v2i 服务器公钥变更检测。原先无条件覆盖且从不比对 → 中继可静默换掉签名密钥。
		// 说明:服务器 RSA 只签"服务器通道"(控制面),不参与端到端内容加密,故此项为纵深防御。
		let prev = null;
		try { prev = localStorage.getItem(this.SERVER_KEY_STORAGE) } catch (e) { /* ignore */ }
		if (prev && prev !== serverKey && this.callbacks.onServerKeyChanged) {
			try { this.callbacks.onServerKeyChanged(prev, serverKey) } catch (e) { /* ignore */ }
		}
		try { localStorage.setItem(this.SERVER_KEY_STORAGE, serverKey) } catch (e) { /* ignore */ }
		this.config.rsaPublic = serverKey;
		return true
	}

	// 安全:v2i 身份变更自动检测。原先 getPeerSafety 只在用户手动打开安全码弹窗时才调用,
	// 对端身份密钥被替换(真实中间人)时不会自动告警。
	_autoCheckSafety(clientId) {
		(async () => {
			try {
				const s = await this.getPeerSafety(clientId);
				if (s && s.changed && this.callbacks.onIdentityWarning) {
					this.callbacks.onIdentityWarning(clientId, 'safety_changed');
				}
			} catch (e) { /* ignore */ }
		})()
	}

	// ===== 后量子模式 API =====
	// 设计要点:
	//  - enableQuantum():用户确认"开启量子加密"后调用。真正 ML-KEM 握手依赖 liboqs-wasm;
	//    若模块未就绪,如实返回 { ok:false } 并保持经典,UI 不得亮"已后量子"。
	//  - disableQuantum():遵循"只能升级不能降级"铁律,除非 force=true(本地显式授权)。
	//  - renegotiateAll():开启/套件变化时对全员重新两两握手(in-place,不刷新页面)。

	emitQuantum(extra) {
		if (this.callbacks.onQuantumChange) {
			try {
				this.callbacks.onQuantumChange(this.getQuantumStatus(extra))
			} catch (e) {
				this.logEvent('onQuantumChange', e, 'error')
			}
		}
	}

	// 房间级 PQ 意图持久化:同一用户再进同一房间自动恢复后量子
	_pqIntentKey() {
		return 'nodecrypt_pq_' + ((this.credentials && this.credentials.channel) || '')
	}

	_restoreQuantumIntent() {
		try {
			if (localStorage.getItem(this._pqIntentKey()) === '1') {
				this.quantum.requested = true;
				// 安全:Phase1-C 开启后量子即默认强制"仅后量子"(消除经典副本泄露)。
				// 仅当用户曾显式关闭(存 '0')才允许对未升级者发经典副本。
				this.quantum.pqOnly = (localStorage.getItem(this._pqIntentKey() + '_only') !== '0');
				ensureKem().then((res) => {
					if (res && res.available) {
						this.kemImpl = res.impl;
						this.quantum.kemReady = true;
						this.quantum.loadReason = '';
						// kemImpl 就绪可能晚于部分对端握手完成 → 补触发一次协商,避免重连后停在经典/占位
						this.beginPqOnExistingPeers();
						this.emitQuantum({ phase: 'restored' })
					}
				}).catch(() => {})
			}
		} catch (e) {
			/* ignore */
		}
	}

	// 某对端是否已协商成后量子密钥
	peerIsPq(clientId) {
		const ch = this.channel[clientId];
		return !!(ch && ch.pqState === 'active');
	}

	// ===== H1:身份签名握手包 + 验签 + 带外安全码(TOFU) =====
	// 握手包格式: xpubHex . idPubB64 . sigB64   (sig = 身份私钥签 xpubHex|channel)
	async _signedPackage(xpubHex) {
		// 关键:签名失败绝不阻断连接——退回裸公钥(legacy,未验证),保证房间仍可互通
		try {
			const idPub = await getIdentityPublicB64();
			const msg = new TextEncoder().encode(xpubHex + '|' + this.credentials.channel);
			const sig = await signB64(msg);
			return xpubHex + '.' + idPub + '.' + sig
		} catch (e) {
			console.error('[identity] _signedPackage failed, falling back to unsigned:', e);
			return xpubHex
		}
	}

	// 解析并验签。status: 'verified' 合法 | 'forged' 签名无效(疑似掉包) | 'legacy' 旧客户端无签名 | 'bad' 结构错误
	async _verifyPackage(pStr) {
		if (typeof pStr !== 'string') return { xpub: pStr, idPub: null, status: 'bad' };
		const i1 = pStr.indexOf('.');
		if (i1 < 0) return { xpub: pStr, idPub: null, status: 'legacy' };
		const xpub = pStr.slice(0, i1);
		const rest = pStr.slice(i1 + 1);
		const i2 = rest.indexOf('.');
		if (i2 < 0) return { xpub: pStr, idPub: null, status: 'bad' };
		const idPub = rest.slice(0, i2);
		const sig = rest.slice(i2 + 1);
		const msg = new TextEncoder().encode(xpub + '|' + this.credentials.channel);
		let ok = false;
		try { ok = await verifyB64(idPub, sig, msg) } catch (e) { ok = false }
		return { xpub, idPub, status: ok ? 'verified' : 'forged' }
	}

	_verifiedStore() {
		try {
			const obj = JSON.parse(localStorage.getItem('aegis_verified') || '{}');
			return obj && typeof obj === 'object' ? obj : {};
		} catch (e) { return {} }
	}

	_bindingStore() {
		try {
			const obj = JSON.parse(localStorage.getItem('aegis_peer_bindings') || '{}');
			return obj && typeof obj === 'object' ? obj : {};
		} catch (e) { return {} }
	}

	_peerBindingKey(ch) {
		if (!ch || !ch.username || !this.credentials || !this.credentials.channel) return null;
		return this.credentials.channel + '|' + ch.username;
	}

	// 持久化绑定键使用本机身份公钥加盐哈希,避免在 localStorage 中暴露明文房间哈希与成员昵称
	_persistedBindingKey(ch, myPub) {
		if (!ch || !ch.username || !this.credentials || !this.credentials.channel || !myPub) return null;
		return 'v2:' + sha256('aegis-bind-v2|' + myPub + '|' + this.credentials.channel + '|' + ch.username);
	}

	// 返回某对端的安全码与验证状态,供 UI 展示(成对:两端算出同一数字)
	// 安全:同时检查 (1) 已核验公钥记录 aegis_verified / 持久化绑定 aegis_peer_bindings (仅已核验对端跨会话生效)
	// 与 (2) 当前会话内内存 TOFU 绑定 _sessionPeerBindings,避免匿名/无痕新窗口重用常见昵称时误报中间人。
	async getPeerSafety(clientId) {
		const ch = this.channel[clientId];
		if (!ch) return null;
		if (!ch.peerIdPub) return { idPub: null, verified: false, changed: false, unverified: true };
		const myPub = await getIdentityPublicB64();
		const sn = await pairSafetyNumber(myPub, ch.peerIdPub);
		const store = this._verifiedStore();
		const recByPub = Object.prototype.hasOwnProperty.call(store, ch.peerIdPub) ? store[ch.peerIdPub] : null;
		const persistedBindings = this._bindingStore();
		const bindKey = this._peerBindingKey(ch);
		const hashedKey = this._persistedBindingKey(ch, myPub);
		let recPersisted = (hashedKey && Object.prototype.hasOwnProperty.call(persistedBindings, hashedKey)) ? persistedBindings[hashedKey] : null;
		// 兼容旧版明文键名并顺带迁移为加盐哈希键
		if (!recPersisted && bindKey && Object.prototype.hasOwnProperty.call(persistedBindings, bindKey)) {
			recPersisted = persistedBindings[bindKey];
			if (hashedKey) {
				try {
					persistedBindings[hashedKey] = recPersisted;
					delete persistedBindings[bindKey];
					localStorage.setItem('aegis_peer_bindings', JSON.stringify(persistedBindings));
				} catch (e) { /* ignore */ }
			}
		}
		if (!this._sessionPeerBindings) this._sessionPeerBindings = Object.create(null);
		const recSession = (bindKey && Object.prototype.hasOwnProperty.call(this._sessionPeerBindings, bindKey)) ? this._sessionPeerBindings[bindKey] : null;

		// 跨会话仅对"已人工核验"的绑定触发告警;会话内对所有对端检测密钥替换
		const effectiveRec = (recPersisted && recPersisted.verified) ? recPersisted : recSession;

		const peerKeyChanged = !!(effectiveRec && effectiveRec.idPub && effectiveRec.idPub !== ch.peerIdPub);
		const ownKeyChanged = !!(recByPub && recByPub.safety && recByPub.safety !== sn);
		const changed = peerKeyChanged || ownKeyChanged;
		const verified = !!(recByPub && recByPub.verified) && !peerKeyChanged;

		// 首次在当前会话见到该用户名时写入会话内 TOFU 绑定
		if (bindKey && !recSession) {
			this._sessionPeerBindings[bindKey] = { idPub: ch.peerIdPub, safety: sn, verified };
		}

		return {
			idPub: ch.peerIdPub,
			safety: sn,
			verified,
			changed,
			firstSeen: !recByPub && !effectiveRec
		}
	}

	// 同步查询对端是否已验证安全码(供成员列表盾牌状态即时渲染)
	isPeerVerified(clientId) {
		const ch = this.channel[clientId];
		if (!ch || !ch.peerIdPub) return false;
		if (ch._verifiedLocally) return true;
		const store = this._verifiedStore();
		const rec = Object.prototype.hasOwnProperty.call(store, ch.peerIdPub) ? store[ch.peerIdPub] : null;
		return !!(rec && rec.verified);
	}

	markPeerVerified(clientId) {
		const ch = this.channel[clientId];
		if (!ch || !ch.peerIdPub) return;
		ch._verifiedLocally = true;
		(async () => {
			try {
				const myPub = await getIdentityPublicB64();
				const sn = await pairSafetyNumber(myPub, ch.peerIdPub);
				const store = this._verifiedStore();
				store[ch.peerIdPub] = { safety: sn, verified: true };
				localStorage.setItem('aegis_verified', JSON.stringify(store));
				const bindKey = this._peerBindingKey(ch);
				const hashedKey = this._persistedBindingKey(ch, myPub);
				if (bindKey && hashedKey) {
					const bindings = this._bindingStore();
					bindings[hashedKey] = { idPub: ch.peerIdPub, safety: sn, verified: true };
					if (Object.prototype.hasOwnProperty.call(bindings, bindKey)) delete bindings[bindKey];
					localStorage.setItem('aegis_peer_bindings', JSON.stringify(bindings));
					if (!this._sessionPeerBindings) this._sessionPeerBindings = Object.create(null);
					this._sessionPeerBindings[bindKey] = { idPub: ch.peerIdPub, safety: sn, verified: true };
				}
			} catch (e) { /* ignore */ }
		})()
	}

	// 房间级"仅后量子"开关:开启后本端消息只发给已协商 PQC 的对端,其余显示占位提示(消除经典副本泄露)
	// 安全:Phase1-C 关闭(=允许发经典副本)属降级,需 force(本地显式授权),防止被静默降级。
	setPqOnly(on, force = false) {
		if (!on && this.quantum.pqOnly && !force) {
			this.emitQuantum({ phase: 'downgrade_blocked' });
			return { ok: false, reason: 'pqonly_off_requires_local_authorization', pqOnly: this.quantum.pqOnly }
		}
		this.quantum.pqOnly = !!on;
		// 严格会话级生效,不向 localStorage 写入含房间哈希的键名
		this.emitQuantum({ phase: 'pqonly' });
		return { ok: true, pqOnly: this.quantum.pqOnly }
	}

	// 返回本房间量子协商汇总,供 UI 渲染徽章/告警。
	// total = 所有已建立会话(拿到 username)的对端;pq = 其中已协商激活的。
	// 这样"房间里有人没开"不会被算成"全部已后量子"(修复过度声称)。
	getQuantumStatus(extra) {
		let total = 0, pq = 0, hardened = 0, classical = 0;
		for (const clientId in this.channel) {
			const ch = this.channel[clientId];
			if (!ch || !ch.username) continue; // 仅统计已建立会话的对端
			total++;
			if (ch.pqState === 'active') pq++;
			else classical++;
		}
		return Object.assign({
			requested: this.quantum.requested,
			kemReady: this.quantum.kemReady,
			loadReason: this.quantum.loadReason,
			total,
			pq,
			hardened,
			classical,
			allPq: total > 0 && pq === total,
			// 只有"已请求 + kemReady + 所有已连接对端都达成 PQ"才允许 UI 显示"已后量子"
			trulyQuantum: this.quantum.requested && this.quantum.kemReady && total > 0 && pq === total,
		}, extra || {})
	}

	// 开启后量子模式:惰性加载 wasm → 在既有会话内就地协商 ML-KEM 混合密钥(不清空会话)。
	// opts.pqOnly===false 表示用户显式选择"对未升级者仍发经典副本"(UI 取消勾选);否则默认强制仅后量子。
	async enableQuantum(opts = {}) {
		this.quantum.requested = true;
		this.emitQuantum({ phase: 'loading' });
		const res = await ensureKem();
		if (!res.available) {
			this.quantum.kemReady = false;
			this.quantum.loadReason = res.reason || 'pq_module_not_ready';
			// 诚实:模块未就绪,保持经典,绝不谎报。
			this.emitQuantum({ phase: 'not_ready', ok: false });
			return { ok: false, reason: this.quantum.loadReason, status: this.getQuantumStatus() }
		}
		this.quantum.kemReady = true;
		this.quantum.loadReason = '';
		this.kemImpl = res.impl;
		// 仅当前会话生效(不写入 localStorage 持久化,避免刷新网页或无痕多窗口自动开启后量子)
		// 安全:Phase1-C 开启后量子默认强制"仅后量子",杜绝经典副本泄露;仅当 UI 显式取消勾选(opts.pqOnly===false)才放行经典副本。
		this.quantum.pqOnly = (opts.pqOnly !== false);
		// 对已建立的会话就地发起 PQ 协商(保留经典会话,不中断)
		this.beginPqOnExistingPeers();
		this.emitQuantum({ phase: 'ready', ok: true });
		return { ok: true, status: this.getQuantumStatus() }
	}

	// 关闭后量子模式:默认禁止降级,需 force(由 UI 层带用户/房主显式授权传入)。
	disableQuantum(force = false) {
		if (!canTransition(SUITE.PQ, SUITE.CLASSICAL, force)) {
			// 中继无权静默降级;只有本地 force 才允许回退。
			this.emitQuantum({ phase: 'downgrade_blocked' });
			return { ok: false, reason: 'downgrade_requires_local_authorization' }
		}
		this.quantum.requested = false;
		this.quantum.pqOnly = false; // 关闭后量子=完全回经典,不再发占位
		try { localStorage.removeItem(this._pqIntentKey()); localStorage.removeItem(this._pqIntentKey() + '_only') } catch (e) { /* ignore */ }
		// 先通知已激活 PQ 的对端同步降级(用当前 pqKey 加密),并清除本房间对端的持久化下限(本地已显式授权降级)
		for (const clientId in this.channel) {
			const ch = this.channel[clientId];
			if (ch.pqState === 'active') {
				this.sendClientControl(clientId, { a: 'pqoff' })
			}
			if (ch.peerIdPub) clearFloor(ch.peerIdPub);
			ch.floorRequiresPq = false;
		}
		this.revertPq();
		this.emitQuantum({ phase: 'disabled' });
		return { ok: true }
	}

	// 把已切换到 PQ 的会话回退为经典密钥(从原始 X25519 秘密 + 房间密码经 HKDF 重新派生),不中断连接。
	revertPq() {
		for (const clientId in this.channel) {
			const ch = this.channel[clientId];
			if (ch.xssHex && ch.peerXpk) {
				ch.shared = this._classicKeyFor(ch);
			}
			if (ch.pqRetry) { clearInterval(ch.pqRetry); ch.pqRetry = null }
			ch.pqState = null;
			ch.helloReplied = false;
			ch._confirmTag = null;
			ch._pendingPeerConfirm = null;
			this._wipePqSecrets(ch);
			ch.kemPub = null;
			ch.peerKemPub = null;
			ch.suite = null;
			delete this.quantum.perPeer[clientId]
		}
	}

	// 就地重协商:丢弃现有成员会话密钥,下一轮 onMessage 列表会用新能力重新两两握手。
	// 不需要刷新页面,也不影响服务器(服务器只转发不透明的 p/c)。
	renegotiateAll() {
		this.quantum.generation++;
		for (const clientId in this.channel) {
			const ch = this.channel[clientId];
			ch.shared = null;
			ch.suite = null;
			// 清理 PQ 协商残留状态
			if (ch.pqRetry) { clearInterval(ch.pqRetry); ch.pqRetry = null }
			ch.pqState = null;
			ch.helloReplied = false;
			ch._confirmTag = null;
			ch._pendingPeerConfirm = null;
			this._wipePqSecrets(ch);
			ch.kemPub = null;
			ch.peerKemPub = null;
			delete this.quantum.perPeer[clientId]
		}
	}

	// 记录/更新某对端协商结果,并施加"只升不降"的 floor 闸门。
	negotiatePeerSuite(clientId, peerIdentity, theirCaps) {
		const mine = capabilities({ kemReady: this.quantum.kemReady });
		let chosen = pickMutual(mine, theirCaps || [SUITE.CLASSICAL]);
		if (!chosen) chosen = SUITE.CLASSICAL;
		// floor 闸门:低于已记录下限的协商结果一律抬回下限(降级只能本地 force)。
		const floor = peerIdentity ? getFloor(peerIdentity) : SUITE.CLASSICAL;
		if (rank(chosen) < rank(floor)) {
			if (rank(chosen) < rank(floor)) chosen = floor
		}
		if (peerIdentity) raiseFloor(peerIdentity, chosen);
		this.quantum.perPeer[clientId] = { suite: chosen, floor: floor, peerIdentity: peerIdentity || null };
		if (this.channel[clientId]) this.channel[clientId].suite = chosen;
		return chosen
	}

	clearPeerFloor(clientId) {
		const p = this.quantum.perPeer[clientId];
		const id = (p && p.peerIdentity) || (this.channel[clientId] && this.channel[clientId].peerIdPub) || null;
		// 仅本地显式操作时清 floor(带外核对/用户主动降级入口)
		if (id) clearFloor(id);
		if (this.channel[clientId]) this.channel[clientId].floorRequiresPq = false;
	}

	// ===== PQ 会话内协商(向后兼容:在既有加密会话里用 {a:'pq'} 控制消息换密钥) =====
	_pqB64(u8) {
		return Buffer.from(u8).toString('base64')
	}

	_pqFromB64(s) {
		return new Uint8Array(Buffer.from(s, 'base64'))
	}

	async ensureKemKeys(ch) {
		// 安全:v2b in-flight 守卫。beginPq 与 handlePqMessage 可能并发进入,原实现各自
		// generateKeyPair,后写者覆盖 kemPub/kemPriv → 已发出的 hello 携带的公钥对应私钥丢失,
		// 对端封装出的密文解不出(且 ML-KEM 隐式拒绝不会报错)→ 静默卡在 negotiating。
		if (ch.kemPriv) return ch;
		if (!ch._kemInflight) {
			ch._kemInflight = (async () => {
				const kp = await this.kemImpl.generateKeyPair();
				ch.kemPub = this._pqB64(kp.publicKey);
				ch.kemPriv = kp.secretKey;
				ch._kemInflight = null;
				return ch
			})();
		}
		return ch._kemInflight
	}

	// 安全:v2a 常量时间比较(避免标签比较的时序侧信道)
	_ctEqual(a, b) {
		if (!a || !b || a.length !== b.length) return false;
		let d = 0;
		for (let i = 0; i < a.length; i++) d |= (a[i] ^ b[i]);
		return d === 0
	}

	// 安全:v2a 密钥确认标签:绑定 pqKey + 双方 X25519 公钥 sid + 双方 kemPub。
	// 只有真正持有同一 pqKey 的一方才能算出相同标签;接收方验证通过才允许切换会话密钥。
	_pqConfirmFor(ch) {
		const myXpk = ch.keys.getPublic('hex');
		const sid = [myXpk, ch.peerXpk].sort().join(':');
		const kemSid = [ch.kemPub || '', ch.peerKemPub || ''].sort().join(':');
		const zero = new Uint8Array(32);
		return Buffer.from(hkdf(new Uint8Array(ch.pqKey), zero, 'aegis-pq-confirm|' + sid + '|' + kemSid, 32))
	}

	// 安全:经典会话密钥统一经 HKDF-SHA256 派生,绑定房间哈希(salt)、双方 X25519 公钥(sid)与房间口令因子
	_classicKeyFor(ch) {
		const myXpk = ch.keys.getPublic('hex');
		const sid = [myXpk, ch.peerXpk].sort().join(':');
		const xss = new Uint8Array(Buffer.from(ch.xssHex, 'hex'));
		const pw = new Uint8Array(Buffer.from(this.credentials.password, 'hex'));
		const salt = new Uint8Array(Buffer.from(this.credentials.channel, 'hex'));
		return Buffer.from(hkdf(concat(xss, pw), salt, 'aegis-classic-v2|' + sid, 32));
	}

	// 用双方 X25519 公钥对(两端可见、排序一致)构成域分离 sid;混入原始 X25519 秘密 + 两个方向 KEM 秘密(规范化排序)
	_pqKeyFor(ch) {
		const myXpk = ch.keys.getPublic('hex');
		const sid = [myXpk, ch.peerXpk].sort().join(':');
		const xss = new Uint8Array(Buffer.from(ch.xssHex, 'hex'));
		const two = [ch.ssOut, ch.ssIn].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
		const salt = new Uint8Array(Buffer.from(this.credentials.channel, 'hex'));
		const info = 'aegis-pq-768|' + sid;
		// 安全:v2d 混入房间口令哈希。原先 PQ 密钥完全不含口令 → 开启后量子后
		// "知道口令才能通信"的第二因子消失,密码房间与无密码房间在 PQ 层等价。
		const pw = new Uint8Array(Buffer.from(this.credentials.password, 'hex'));
		return Buffer.from(hkdf(concat(xss, two[0], two[1], pw), salt, info, 32))
	}

	sendClientControl(clientId, obj) {
		const ch = this.channel[clientId];
		if (!ch || !ch.shared) return;
		// 若对端曾降级且正在就地重升后量子,仅对 pq/pqct/pqok 握手控制包用经典密钥封装,
		// 以便已回退经典密钥的对端能解开并完成新一轮 ML-KEM 握手;正文消息仍走 pqKey/锁定隔离。
		let key = ch.shared;
		if (
			(ch.pqState === 'downgraded' || ch.pqReupgrading) &&
			obj && (obj.a === 'pq' || obj.a === 'pqct' || obj.a === 'pqok') &&
			ch.xssHex && ch.peerXpk && this.credentials
		) {
			key = this._classicKeyFor(ch);
		}
		this.sendMessage(this.encryptServerMessage({
			a: 'c',
			p: this.encryptClientMessage(obj, key, clientId, ch),
			c: clientId
		}, this.serverShared))
	}

	beginPq(clientId) {
		const ch = this.channel[clientId];
		if (!ch || !ch.shared || !this.kemImpl) return;
		(async () => {
			try {
				await this.ensureKemKeys(ch);
				this._pqSendHello(clientId, ch)
			} catch (error) {
				this.logEvent('beginPq', error, 'error')
			}
		})()
	}

	// 发送本端 kemPub hello,并在未激活前定时重试(抗消息丢失/时序)
	_pqSendHello(clientId, ch) {
		if (ch.pqState === 'active') return;
		// 安全:v2 兼容 对端若是旧版(无 v2 密钥确认),不再协商,避免一端 PQ 一端经典的错配
		if (ch.peerLegacyPq) return;
		this.sendClientControl(clientId, { a: 'pq', k: ch.kemPub, v: 2 });
		if (!ch.pqRetry) {
			let tries = 0;
			ch.pqRetry = setInterval(() => {
				if (!this.channel[clientId] || this.channel[clientId].pqState === 'active' || this.channel[clientId].peerLegacyPq) {
					clearInterval(ch.pqRetry); ch.pqRetry = null; return
				}
				if (++tries > 8) { clearInterval(ch.pqRetry); ch.pqRetry = null; return }
				// 安全:v2b 若本端已派生 pqKey,重发确认标签而不是 hello —— 否则对端收不到
				// 我方 pqok 就永远不会切换,形成"一端后量子一端经典"的静默失联。
				if (ch.pqKey && ch._confirmTag) {
					this.sendClientControl(clientId, { a: 'pqok', c: ch._confirmTag })
				} else if (ch.kemPub) {
					this.sendClientControl(clientId, { a: 'pq', k: ch.kemPub, v: 2 })
				}
			}, 2500)
		}
	}

	beginPqOnExistingPeers() {
		for (const clientId in this.channel) {
			if (this.channel[clientId].shared && this.channel[clientId].username) {
				this.beginPq(clientId)
			}
		}
	}

	// 当 ssOut 与 ssIn 均就绪且尚未派生 pqKey 时,派生混合密钥并发送密钥确认标签(支持 pq / pqct 任意到达顺序)
	_tryFinalizePqKey(clientId, ch) {
		if (!ch.ssOut || !ch.ssIn || ch.pqKey) return;
		ch.pqKey = this._pqKeyFor(ch);
		// 安全:v2a 附带密钥确认标签(不再发裸 pqok)
		ch._confirmTag = this._pqB64(this._pqConfirmFor(ch));
		this.sendClientControl(clientId, { a: 'pqok', c: ch._confirmTag });
		if (ch._pendingPeerConfirm) {
			const pending = ch._pendingPeerConfirm;
			ch._pendingPeerConfirm = null;
			this._applyPqConfirm(clientId, ch, pending);
		}
	}

	_applyPqConfirm(clientId, ch, confirmB64) {
		if (!ch.pqKey) return;
		let peerTag = null;
		try { peerTag = this._pqFromB64(confirmB64) } catch (e) { peerTag = null }
		const expect = this._pqConfirmFor(ch);
		if (!peerTag || !this._ctEqual(peerTag, new Uint8Array(expect))) {
			this.logEvent('handlePqMessage', 'pq key confirmation failed', 'error');
			// 确认失败 → 不切换,仅清理协商中间态并保留本端 KEM 密钥对,避免触发双方互相重置循环
			this._wipePqSecrets(ch, { keepKem: true });
			ch.helloReplied = false; ch._confirmTag = null; ch._pendingPeerConfirm = null;
			return
		}
		// 允许对已激活对端重新切换(重协商后密钥刷新)
		if (ch.shared !== ch.pqKey) {
			ch.shared = ch.pqKey;           // 会话密钥切换为 ML-KEM 混合密钥
			ch.pqState = 'active';
			ch.pqReupgrading = false;
			if (ch.pqRetry) { clearInterval(ch.pqRetry); ch.pqRetry = null }
			// 安全:v2c 持久化记录该对端身份的 PQ 下限(sticky floor),跨会话"只升不降"
			if (ch.peerIdPub) raiseFloor(ch.peerIdPub, SUITE.PQ);
			ch.floorRequiresPq = true;
			this.quantum.perPeer[clientId] = { suite: SUITE.PQ, floor: SUITE.PQ, peerIdentity: ch.peerIdPub || null };
			this.emitQuantum()
		}
	}

	async handlePqMessage(clientId, msg) {
		const ch = this.channel[clientId];
		if (!ch) return;
		// 本机未开启后量子(含曾开启后已手动关闭):若对端请求 PQ,仅提示用户可升级,绝不自动协商
		if (!this.quantum.requested || !this.kemImpl) {
			if (msg.a === 'pq' && !ch._pqReqNotified) {
				ch._pqReqNotified = true;
				if (this.callbacks.onPeerPqRequest) {
					try { this.callbacks.onPeerPqRequest(clientId) } catch (e) { /* ignore */ }
				}
			}
			return;
		}
		try {
			if (msg.a === 'pq') {
				await this.ensureKemKeys(ch);
				// 安全:v2 兼容 对端未带 v:2 = 旧版客户端(无密钥确认)。
				// 与其协商会出现"旧端切到 PQ、新端因确认失败留在经典"的静默错配,
				// 因此直接不协商,双方保持经典。
				if (msg.v !== 2) {
					ch.peerLegacyPq = true;
					this._wipePqSecrets(ch);
					ch.helloReplied = false; ch._confirmTag = null; ch._pendingPeerConfirm = null;
					if (ch.pqRetry) { clearInterval(ch.pqRetry); ch.pqRetry = null }
					return
				}
				// 对端 kemPub 变化 = 重新协商(如对方降级后重开)→ 重置协商中间态(保留本端 KEM 密钥,避免双方互相重置死循环)
				if (ch.peerKemPub && ch.peerKemPub !== msg.k) {
					this._wipePqSecrets(ch, { keepKem: true });
					ch.helloReplied = false;
					ch._confirmTag = null; ch._pendingPeerConfirm = null;
					ch.pqState = 'negotiating';
				}
				if (ch.pqState === 'active' && ch.peerKemPub === msg.k) {
					return
				}
				ch.peerKemPub = msg.k;
				// 回发一次本端 kemPub(修复 hello 早于本本就绪被丢弃)
				if (!ch.helloReplied) {
					ch.helloReplied = true;
					this.sendClientControl(clientId, { a: 'pq', k: ch.kemPub, v: 2 })
				}
				// 安全:并发守卫 —— 双端同时开启 PQ 时两个 pq 包可能并发到达,
				// 无 _encInflight 守卫会导致 encapsulate 执行两次并覆盖 ssOut,引发密钥确认失败。
				if (!ch.ssOut && !ch._encInflight) {
					ch._encInflight = true;
					const targetPeerPub = ch.peerKemPub;
					try {
						const enc = await this.kemImpl.encapsulate(this._pqFromB64(targetPeerPub));
						if (ch.peerKemPub !== targetPeerPub) return;
						ch.ssOut = enc.sharedSecret;
						this.sendClientControl(clientId, { a: 'pqct', ct: this._pqB64(enc.ciphertext) })
					} finally {
						ch._encInflight = false;
					}
				}
				this._tryFinalizePqKey(clientId, ch)
			} else if (msg.a === 'pqct') {
				// 安全:v2b 乱序恢复:pqct 可能早于本端 kemPriv 就绪 → 先补齐密钥再解封装
				if (!ch.kemPriv) { await this.ensureKemKeys(ch) }
				if (!ch.helloReplied) {
					ch.helloReplied = true;
					this.sendClientControl(clientId, { a: 'pq', k: ch.kemPub, v: 2 })
				}
				if (ch.pqState === 'active' || ch.ssIn || ch._decInflight) return;
				const ct = this._pqFromB64(msg.ct);
				// 安全:v2a ML-KEM-768 密文固定 1088 字节,长度不符直接丢弃。
				// ML-KEM 对无效密文走"隐式拒绝"(返回伪随机共享秘密而不抛错),所以长度校验
				// 是唯一的前置防线;原实现 catch{ssIn=null} 永远拦不住被篡改/错配的密文。
				if (!ct || ct.length !== 1088) { ch.ssIn = null; return }
				const priv = ch.kemPriv;
				if (!priv || priv.length === 0) return;
				ch._decInflight = true;
				try {
					const ssIn = await this.kemImpl.decapsulate(ct, priv);
					if (ch.kemPriv !== priv) return;
					ch.ssIn = ssIn;
				} finally {
					ch._decInflight = false;
				}
				this._tryFinalizePqKey(clientId, ch)
			} else if (msg.a === 'pqok') {
				// 安全:v2a 密钥确认:必须本端已派生 pqKey 且对端标签校验通过才允许切换。
				// 原实现收到裸 pqok 即切换 → 两端密钥错配时双方都切换,此后所有消息静默解密失败。
				// 若 pqok 早于本端 pqKey 派生到达(乱序),先暂存标签待派生完成后立刻校验。
				if (!ch.pqKey) {
					if (typeof msg.c === 'string' && msg.c) ch._pendingPeerConfirm = msg.c;
					return
				}
				this._applyPqConfirm(clientId, ch, msg.c)
			} else if (msg.a === 'pqoff') {
				// 安全:v2c 只升不降:本端仍请求后量子时,忽略对端/中继发来的降级请求。
				// 对端若真关闭了 PQ,正确结果是我方对其"锁定"(pqOnly),而不是我方降级 —— 
				// 否则攻击者可通过一条 pqoff 把会话静默降回经典,破坏 HNDL 防护。
				if (this.quantum.requested) {
					this.logEvent('handlePqMessage', 'blocked peer-initiated downgrade (pqoff)', 'error');
					// 保持强隔离:绝不把 ch.shared 退回经典密钥(继续拒收对端经典消息、不发经典明文);
					// 同时把对端状态标为 downgraded 并刷新量子统计,让顶栏从绿标变为黄色(如 1/2)明确提示已隔离。
					if (ch.pqState === 'active') {
						ch.pqState = 'downgraded';
						this.emitQuantum();
					}
					if (this.callbacks.onIdentityWarning) {
						try { this.callbacks.onIdentityWarning(clientId, 'downgrade_blocked') } catch (e) { /* ignore */ }
					}
					return
				}
				// 对端降级且本端也已本地授权关闭 → 同步回退到经典密钥,保持两端一致
				if (ch.xssHex && ch.peerXpk) {
					ch.shared = this._classicKeyFor(ch);
				}
				if (ch.pqRetry) { clearInterval(ch.pqRetry); ch.pqRetry = null }
				ch.pqState = null;
				ch.pqReupgrading = false;
				this._wipePqSecrets(ch);
				ch.helloReplied = false;
				ch.kemPub = null;
				ch.peerKemPub = null;
				ch._confirmTag = null;
				ch._pendingPeerConfirm = null;
				ch._kemInflight = null;
				delete this.quantum.perPeer[clientId];
				this.emitQuantum()
			}
		} catch (error) {
			this.logEvent('handlePqMessage', error, 'error')
		}
	}


};

if (typeof window !== 'undefined') {
	window.AegisChat = AegisChat
	// 独立诊断:仅在 URL 带 ?debug 调试模式时挂载 __aegisPqTest(),避免生产环境暴露全局辅助函数
	if (typeof location !== 'undefined' && /[?&]debug(&|=)/.test(location.search + '&')) {
		window.__aegisPqTest = async () => {
			const r = await ensureKem();
			console.log('[pq] __aegisPqTest result =', r);
			return r
		}
	}
}
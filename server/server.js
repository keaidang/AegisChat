#!/usr/bin/env nodejs

'use strict';

const crypto = require('crypto');
const ws = require('ws');

// Generate a new RSA key pair
// 生成一个新的 RSA 密钥对
const generateRSAKeyPair = () => {
	try {
		console.log('Generating new RSA keypair...');
		const {
			publicKey,
			privateKey
		} = crypto.generateKeyPairSync('rsa', {
			modulusLength: 2048,
			publicKeyEncoding: {
				type: 'spki',
				format: 'der'
			},
			privateKeyEncoding: {
				type: 'pkcs8',
				format: 'der'
			}
		});

		return {
			rsaPublic: Buffer.from(publicKey).toString('base64'),
			rsaPrivate: crypto.createPrivateKey({
				key: privateKey,
				format: 'der',
				type: 'pkcs8'
			})
		};
	} catch (error) {
		console.error('Error generating RSA key pair:', error);
		process.exit(1);
	}
};

const KEY_ROTATION_MS = 24 * 60 * 60 * 1000;
let keyPair = generateRSAKeyPair();
let keyCreatedAt = Date.now();
console.log('RSA key pair generated successfully');

const config = {
	rsaPrivate: keyPair.rsaPrivate,
	rsaPublic: keyPair.rsaPublic,
	wsHost: '127.0.0.1',
	wsPort: 8088,
	seenTimeout: 60000,
	debug: false
};

// 安全:与 Worker 端保持一致的硬上限与令牌桶限速
const MAX_CLIENTS = 200;
const MAX_ROOM_SIZE = 30;
const MAX_MSG_BYTES = 8 * 1024 * 1024;
const RATE_PER_SEC = 60;
const RATE_BURST = 120;


const wss = new ws.Server({
	host: config.wsHost,
	port: config.wsPort,
	perMessageDeflate: false,
	// 安全:前置帧载荷上限,在 ws 完整缓冲超大帧前直接拒绝,防止内存 OOM DoS
	maxPayload: MAX_MSG_BYTES
});

console.log('server started', config.wsHost, config.wsPort);


// 安全:P0-4 使用无原型对象,杜绝 '__proto__'/'constructor' 等房间名导致的原型链注入
const clients = Object.create(null);
const channels = Object.create(null);

// WebSocket server connection event handler
// WebSocket 服务器连接事件处理程序
wss.on('connection', (connection, request) => {

	if (
		!connection
	) {
		return;
	}

	// 安全:P1-4 CSWSH 防护 —— 浏览器跨站来源禁止驱动中继;原生客户端(无 Origin)放行
	if (request && request.headers && request.headers.origin && request.headers.host) {
		let originHost = '';
		try {
			originHost = new URL(request.headers.origin).host;
		} catch (e) {
			closeConnection(connection);
			return;
		}
		if (originHost !== request.headers.host) {
			closeConnection(connection);
			return;
		}
	}


	cleanupStaleConnections();


	const clientId = generateClientId();

	if (
		!clientId ||
		clients[clientId] ||
		Object.keys(clients).length >= MAX_CLIENTS
	) {
		closeConnection(connection);
		return;
	}

	logEvent('connection', clientId, 'debug');


	clients[clientId] = {
		connection: connection,
		seen: getTime(),
		key: null,
		shared: null,
		channel: null,
		tokens: RATE_BURST,
		lastRefill: getTime()
	};

	try {
		logEvent('sending-public-key', clientId, 'debug');
		// 安全:Phase3-2 附带 self=本连接的 clientId,供客户端构造方向性 AAD 与成员列表自识别
		sendMessage(connection, JSON.stringify({
			type: 'server-key',
			key: config.rsaPublic,
			self: clientId
		}));
	} catch (error) {
		logEvent('sending-public-key', error, 'error');
	}



	connection.on('message', (rawMessage, isBinary) => {

		if (isBinary) {
			return;
		}
		const message = Buffer.isBuffer(rawMessage) ? rawMessage.toString('utf8') : rawMessage;

		if (
			!isString(message) ||
			!clients[clientId]
		) {
			return;
		}

		clients[clientId].seen = getTime();

		if (
			message === 'ping'
		) {
			sendMessage(connection, 'pong');
			return;
		}

		// 安全:P1-2 令牌桶限速
		{
			const c = clients[clientId];
			const now = getTime();
			const elapsed = Math.max(0, now - (c.lastRefill || now));
			c.tokens = Math.min(RATE_BURST, (typeof c.tokens === 'number' ? c.tokens : RATE_BURST) + (elapsed / 1000) * RATE_PER_SEC);
			c.lastRefill = now;
			if (c.tokens < 1) {
				logEvent('rate-limit', clientId, 'error');
				closeConnection(connection);
				return;
			}
			c.tokens -= 1;
		}

		logEvent('message', [clientId, message], 'debug');

		if (
			!clients[clientId].shared &&
			message.length < 2048
		) {


			try {

				const keys = crypto.createECDH('secp384r1');

				keys.generateKeys();

				const publicKey = keys.getPublicKey();
				const signature = crypto.sign('sha256', publicKey, {
					key: config.rsaPrivate,
					padding: crypto.constants.RSA_PKCS1_PADDING,
					dsaEncoding: 'ieee-p1363'
				});

				clients[clientId].shared = keys.computeSecret(message, 'hex', null).slice(8, 40);

				sendMessage(connection, publicKey.toString('hex') + '|' + signature.toString('base64'));

			} catch (error) {
				logEvent('message-key', [clientId, error], 'error');
				closeConnection(connection);
			}

			return;

		}

		if (
			clients[clientId].shared
		) {
			const byteLen = Buffer.byteLength(message, 'utf8');
			if (byteLen > MAX_MSG_BYTES) {
				logEvent('message-too-large', [clientId, byteLen], 'error');
				closeConnection(connection);
				return;
			}
			processEncryptedMessage(clientId, message);
		}

	});



	connection.on('close', (event) => {

		logEvent('close', [clientId, event], 'debug');

		const selfClient = clients[clientId];
		if (!selfClient) {
			return;
		}

		const channel = selfClient.channel;

		if (
			channel &&
			channels[channel]
		) {
			const members = channels[channel];
			const pos = members.indexOf(clientId);
			if (pos >= 0) {
				members.splice(pos, 1);
			}

			if (
				members.length === 0
			) {
				delete(channels[channel]);
			} else {
				broadcastMemberList(channel, { leaveId: clientId });
			}
		}

		if (
			clients[clientId]
		) {
			delete(clients[clientId]);
		}

	});

});

// Process encrypted messages
// 处理加密消息
const processEncryptedMessage = (clientId, message) => {
	let decrypted = null;

	try {
		decrypted = decryptMessage(message, clients[clientId].shared);

		logEvent('message-decrypted', [clientId, decrypted], 'debug');

		if (
			!isObject(decrypted) ||
			!isString(decrypted.a)
		) {
			return;
		}

		const action = decrypted.a;

		if (action === 'j') {
			handleJoinChannel(clientId, decrypted);
		} else if (action === 'c') {
			handleClientMessage(clientId, decrypted);
		} else if (action === 'w') {
			handleChannelMessage(clientId, decrypted);
		}

	} catch (error) {
		logEvent('process-encrypted-message', [clientId, error], 'error');
	} finally {
		decrypted = null;
	}
};

// Handle channel join requests
// 处理加入频道请求
const handleJoinChannel = (clientId, decrypted) => {
	if (
		!isString(decrypted.p) ||
		clients[clientId].channel
	) {
		return;
	}

	try {
		const channel = decrypted.p;

		const existing = channels[channel];
		if (existing && existing.length >= MAX_ROOM_SIZE) {
			logEvent('room-full', [clientId, channel], 'error');
			closeConnection(clients[clientId].connection);
			return;
		}

		clients[clientId].channel = channel;

		if (!channels[channel]) {
			channels[channel] = [clientId];
		} else {
			channels[channel].push(clientId);
		}

		broadcastMemberList(channel, { joinId: clientId });

	} catch (error) {
		logEvent('message-join', [clientId, error], 'error');
	}
};

// Handle client messages
// 处理客户端消息
const handleClientMessage = (clientId, decrypted) => {
	if (
		!isString(decrypted.p) ||
		!isString(decrypted.c) ||
		!clients[clientId].channel
	) {
		return;
	}

	try {
		const channel = clients[clientId].channel;
		const targetClient = clients[decrypted.c];

		if (isClientInChannel(targetClient, channel)) {
			const messageObj = {
				a: 'c',
				p: decrypted.p,
				c: clientId
			};

			const encrypted = encryptMessage(messageObj, targetClient.shared);
			sendMessage(targetClient.connection, encrypted);

			messageObj.p = null;
		}

	} catch (error) {
		logEvent('message-client', [clientId, error], 'error');
	}
};

// Handle channel messages
// 处理频道消息
const handleChannelMessage = (clientId, decrypted) => {
	if (
		!isObject(decrypted.p) ||
		!clients[clientId].channel
	) {
		return;
	}

	try {
		const channel = clients[clientId].channel;

		for (const member in decrypted.p) {
			const targetClient = clients[member];

			if (
				isString(decrypted.p[member]) &&
				isClientInChannel(targetClient, channel)
			) {
				const messageObj = {
					a: 'c',
					p: decrypted.p[member],
					c: clientId
				};

				const encrypted = encryptMessage(messageObj, targetClient.shared);
				sendMessage(targetClient.connection, encrypted);

				messageObj.p = null;
			}
		}

	} catch (error) {
		logEvent('message-channel', [clientId, error], 'error');
	}
};

// Broadcast member list to channel (incremental l+/l- matches Worker protocol)
// 向频道广播成员列表(与 Worker 协议一致的增量广播)
const broadcastMemberList = (channel, opts) => {
	try {
		const members = channels[channel];
		if (!members) return;
		const joinId = opts && opts.joinId;
		const leaveId = opts && opts.leaveId;

		for (const member of members) {
			const client = clients[member];

			if (isClientInChannel(client, channel)) {
				let listObj;
				if (leaveId) {
					listObj = { a: 'l-', p: [leaveId] };
				} else if (joinId && member !== joinId) {
					listObj = { a: 'l+', p: [joinId] };
				} else {
					listObj = { a: 'l', p: members.filter(value => value !== member) };
				}

				const encrypted = encryptMessage(listObj, client.shared);
				sendMessage(client.connection, encrypted);

				listObj.p = null;
			}
		}
	} catch (error) {
		logEvent('broadcast-member-list', error, 'error');
	}
};



// Log events with timestamps and levels
// 记录带时间戳和级别的事件
const logEvent = (source, message, level) => {
	if (
		level !== 'debug' ||
		config.debug
	) {

		const date = new Date(),
			dateString = date.getFullYear() + '-' +
			('0' + (date.getMonth() + 1)).slice(-2) + '-' +
			('0' + date.getDate()).slice(-2) + ' ' +
			('0' + date.getHours()).slice(-2) + ':' +
			('0' + date.getMinutes()).slice(-2) + ':' +
			('0' + date.getSeconds()).slice(-2);

		console.log('[' + dateString + ']', (level ? level.toUpperCase() : 'INFO'), source + (message ? ':' : ''), (message ? message : ''));

	}
};


const generateClientId = () => {
	try {
		return (crypto.randomBytes(8).toString('hex'));
	} catch (error) {
		logEvent('generateClientId', error, 'error');
		return (null);
	}
};


const closeConnection = (connection) => {
	try {
		connection.close();
	} catch (error) {
		logEvent('closeConnection', error, 'error');
	}
};


const isClientInChannel = (client, channel) => {
	return (
		client &&
		client.connection &&
		client.shared &&
		client.channel &&
		client.channel === channel ?
		true :
		false
	);
};


const sendMessage = (connection, message) => {
	try {
		if (
			connection.readyState &&
			connection.readyState === ws.OPEN
		) {
			connection.send(message);
		}
	} catch (error) {
		logEvent('sendMessage', error, 'error');
	}
};


// 安全:v2h 与 Worker 端及前端保持一致,使用 AES-256-GCM 认证加密
// 格式: b64(iv) | b64(ct || tag)
const encryptMessage = (message, key) => {

	let encrypted = '';

	try {

		const messageBuffer = Buffer.from(JSON.stringify(message), 'utf8');

		const iv = crypto.randomBytes(12);
		const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
		const ct = Buffer.concat([cipher.update(messageBuffer), cipher.final()]);
		const tag = cipher.getAuthTag();

		encrypted = iv.toString('base64') + '|' + Buffer.concat([ct, tag]).toString('base64');

	} catch (error) {
		logEvent('encryptMessage', error, 'error');
	}

	return (encrypted);

};


const decryptMessage = (message, key) => {

	let decrypted = {};

	try {

		const parts = String(message).split('|');
		if (parts.length !== 2) return ({});
		const iv = Buffer.from(parts[0], 'base64');
		const blob = Buffer.from(parts[1], 'base64');
		if (blob.length < 16) return ({});
		const ct = blob.subarray(0, blob.length - 16);
		const tag = blob.subarray(blob.length - 16);

		const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
		decipher.setAuthTag(tag);

		const plain = Buffer.concat([decipher.update(ct), decipher.final()]);
		decrypted = JSON.parse(plain.toString('utf8'));

	} catch (error) {
		logEvent('decryptMessage', error, 'error');
	}

	return (decrypted);

};


const getTime = () => {
	return (new Date().getTime());
};


const isString = (value) => {
	return (
		value &&
		Object.prototype.toString.call(value) === '[object String]' ?
		true :
		false
	);
};


const isArray = (value) => {
	return (
		value &&
		Object.prototype.toString.call(value) === '[object Array]' ?
		true :
		false
	);
};


const isObject = (value) => {
	return (
		value &&
		Object.prototype.toString.call(value) === '[object Object]' ?
		true :
		false
	);
};

// 安全:独立定时回收超时僵尸连接并在空闲超过 24h 时轮换临时 RSA 密钥(避免打满 MAX_CLIENTS 后永不触发清理)
const cleanupStaleConnections = () => {
	const seenThreshold = getTime() - config.seenTimeout;
	for (const clientId in clients) {
		if (clients[clientId].seen < seenThreshold) {
			try {
				logEvent('connection-seen', clientId, 'debug');
				clients[clientId].connection.terminate();
			} catch (error) {
				logEvent('connection-seen', error, 'error');
			}
		}
	}
	if (
		Date.now() - keyCreatedAt > KEY_ROTATION_MS &&
		Object.keys(clients).length === 0 &&
		Object.keys(channels).length === 0
	) {
		try {
			keyPair = generateRSAKeyPair();
			keyCreatedAt = Date.now();
			config.rsaPrivate = keyPair.rsaPrivate;
			config.rsaPublic = keyPair.rsaPublic;
			logEvent('rsa-rotation', 'rotated ephemeral RSA key pair', 'info');
		} catch (error) {
			logEvent('rsa-rotation', error, 'error');
		}
	}
};

setInterval(cleanupStaleConnections, 15000);

setInterval(() => {
	if (global.gc) {
		global.gc();
	}
}, 30000);
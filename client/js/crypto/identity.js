// AegisChat long-term user identity keys
// AegisChat 长期用户身份密钥
//
// 用途:
//  - 给"握手时的会话公钥 + 支持的套件 + 重协商代号"签名,堵住中继的密钥替换/重放;
//  - 作为"带外安全码(safety number)"的稳定来源:安全码绑定到人的身份公钥,跨会话不变,验一次长期信任。
//
// 现在用浏览器原生 WebCrypto 的 ECDSA P-256(全平台支持),无需额外依赖;
// 后量子模式落地时,签名算法再换成 Workers/浏览器可用的 ML-DSA(此处以同一接口抽象)。
//
// 安全注意:私钥存于 localStorage,易受 XSS 窃取——这是"可用性与安全的折中",
// 后续应升级为登录口令派生的加密保存(Argon2 + AES-GCM)。当前先保证"有身份、可验证"。

const IDENTITY_KEY = 'nodecrypt_identity_v1';

function bufToB64(buf) {
	const bytes = new Uint8Array(buf);
	let bin = '';
	for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
	return btoa(bin);
}

function b64ToBuf(b64) {
	const bin = atob(b64);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return bytes;
}

async function exportIdentity() {
	// 稳定、可跨设备朗读/比对的短标识:身份 raw 公钥的 SHA-256
	return crypto.subtle.digest('SHA-256', await crypto.subtle.exportKey('raw', idc.publicKey));
}

let idc = null; // CryptoKeyPair
let idPubRaw = null; // Uint8Array

async function loadOrCreate() {
	if (idc) return idc;
	let stored = null;
	try {
		stored = localStorage.getItem(IDENTITY_KEY);
	} catch (e) {
		stored = null;
	}
	if (stored) {
		try {
			const pkcs8 = b64ToBuf(stored);
			idc = {
				privateKey: await crypto.subtle.importKey(
					'pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
				),
				publicKey: null,
			};
			// 从私钥导出公钥:WebCrypto 无直接 API,回退为重新生成并丢弃旧签名能力? 不可靠。
			// 因此我们额外持久化公钥。
			const pubB64 = localStorage.getItem(IDENTITY_KEY + '_pub');
			if (pubB64) {
				idc.publicKey = await crypto.subtle.importKey(
					'raw', b64ToBuf(pubB64), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']
				);
			} else {
				throw new Error('missing public');
			}
			idPubRaw = b64ToBuf(pubB64);
			return idc;
		} catch (e) {
			// 损坏则重建
		}
	}
	// extractable=true:公钥需导出用于握手,私钥需导出以便持久化跨会话复用同一身份
	idc = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
	const privExport = await crypto.subtle.exportKey('pkcs8', idc.privateKey);
	const pubExport = await crypto.subtle.exportKey('raw', idc.publicKey);
	idPubRaw = new Uint8Array(pubExport);
	try {
		localStorage.setItem(IDENTITY_KEY, bufToB64(privExport));
		localStorage.setItem(IDENTITY_KEY + '_pub', bufToB64(pubExport));
	} catch (e) {
		/* 无法持久化则仅本次会话内存可用 */
	}
	return idc;
}

// 返回身份 public key 的 base64(raw),用于放进握手包供对端验签。
export async function getIdentityPublicB64() {
	await loadOrCreate();
	return bufToB64(idPubRaw);
}

// 对任意字节签名,返回 base64。
export async function signB64(dataBytes) {
	await loadOrCreate();
	const sig = await crypto.subtle.sign(
		{ name: 'ECDSA', hash: 'SHA-256' }, idc.privateKey, dataBytes
	);
	return bufToB64(sig);
}

// 用给定对端身份公钥(base64 raw)验签。
export async function verifyB64(peerPubRawB64, sigB64, dataBytes) {
	const peerPub = await crypto.subtle.importKey(
		'raw', b64ToBuf(peerPubRawB64), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']
	);
	return crypto.subtle.verify(
		{ name: 'ECDSA', hash: 'SHA-256' }, peerPub, b64ToBuf(sigB64), dataBytes
	);
}

// 把身份公钥(base64 raw)映射成人类可读安全码(12 组 5 位数,可电话念/扫码比对)。
export async function safetyNumber(peerPubRawB64) {
	let raw;
	try {
		raw = b64ToBuf(peerPubRawB64);
	} catch (e) {
		return '';
	}
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
	// 取前 30 字节 -> 5 组,每组从字节流里取 53bit 数字(简化:10 字节切成 5 组 ×2 字节 +10000)
	const groups = [];
	for (let i = 0; i < 5; i++) {
		const v = (digest[i * 2] << 8) | digest[i * 2 + 1];
		groups.push(String(10000 + (v % 90000)));
	}
	return groups.join(' ');
}

// 成对安全码:hash(排序[我的idPub, 对方idPub]) → 两端算出完全相同的数字,可电话/扫码核对。
// 这才是"安全码"的正确语义(类似 Signal 的 safety number)。
export async function pairSafetyNumber(myPubB64, peerPubB64) {
	if (!myPubB64 || !peerPubB64) return '';
	const pair = [myPubB64, peerPubB64].sort().join('|');
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pair)));
	const groups = [];
	for (let i = 0; i < 6; i++) {
		const v = (digest[i * 2] << 8) | digest[i * 2 + 1];
		groups.push(String(10000 + (v % 90000)));
	}
	return groups.join(' ');
}

export function myIdentityFingerprint() {
	if (!idPubRaw) return Promise.resolve('');
	return exportIdentity().then((d) => bufToB64(d).slice(0, 16));
}

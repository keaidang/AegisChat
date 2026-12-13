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
// 安全:P1-13 私钥不再明文存 localStorage。
// 改为:用一把"设备绑定、不可导出"的 AES-GCM 密钥(以 CryptoKey 对象存 IndexedDB)包裹私钥,
// localStorage 只留密文。XSS 即使读到 localStorage 也拿不到私钥明文;内存中的私钥以
// extractable=false 导入,脚本同样无法导出,只能在页面存活期间调用 sign()。
// 旧版明文私钥(nodecrypt_identity_v1)会自动迁移:密钥材料不变 → 安全码不变,不会触发对端告警。
// IndexedDB 不可用(隐私模式等)时回退旧明文存储,保证功能不中断。

const IDENTITY_KEY = 'nodecrypt_identity_v1';        // 旧版:明文 PKCS#8(迁移后删除)
const IDENTITY_KEY_V2 = 'nodecrypt_identity_v2';     // 新版:设备密钥包裹后的密文(JSON)
const IDENTITY_PUB = 'nodecrypt_identity_v1_pub';    // 公钥(公开,无需加密)
const IDB_NAME = 'aegis_identity';
const IDB_STORE = 'keys';
const DEVICE_KEY_IDB = 'device_wrap_key';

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

// ---- IndexedDB:存取不可导出的 CryptoKey ----
function idbOpen() {
	return new Promise((res, rej) => {
		const r = indexedDB.open(IDB_NAME, 1);
		r.onupgradeneeded = () => { r.result.createObjectStore(IDB_STORE); };
		r.onsuccess = () => res(r.result);
		r.onerror = () => rej(r.error);
	});
}
function idbGet(key) {
	return idbOpen().then((db) => new Promise((res, rej) => {
		const g = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
		g.onsuccess = () => res(g.result || null);
		g.onerror = () => rej(g.error);
	}));
}
function idbPut(key, val) {
	return idbOpen().then((db) => new Promise((res, rej) => {
		const t = db.transaction(IDB_STORE, 'readwrite');
		t.objectStore(IDB_STORE).put(val, key);
		t.oncomplete = () => res(true);
		t.onerror = () => rej(t.error);
	}));
}

// 设备包裹密钥:non-extractable,仅本源本设备可用,脚本无法导出其材料
async function getDeviceKey() {
	let k = await idbGet(DEVICE_KEY_IDB);
	if (k) return k;
	k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
	await idbPut(DEVICE_KEY_IDB, k);
	return k;
}

async function wrapPrivKey(pkcs8) {
	const dk = await getDeviceKey();
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, dk, pkcs8);
	return JSON.stringify({ v: 2, iv: bufToB64(iv), ct: bufToB64(ct) });
}

async function unwrapPrivKey(blob) {
	const o = JSON.parse(blob);
	const dk = await getDeviceKey();
	const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBuf(o.iv) }, dk, b64ToBuf(o.ct));
	return new Uint8Array(pt);
}

async function exportIdentity() {
	// 稳定、可跨设备朗读/比对的短标识:身份 raw 公钥的 SHA-256
	return crypto.subtle.digest('SHA-256', await crypto.subtle.exportKey('raw', idc.publicKey));
}

let idc = null; // CryptoKeyPair
let idPubRaw = null; // Uint8Array

async function loadOrCreate() {
	if (idc) return idc;
	let legacy = null, wrapped = null, pubB64 = null;
	try {
		legacy = localStorage.getItem(IDENTITY_KEY);
		wrapped = localStorage.getItem(IDENTITY_KEY_V2);
		pubB64 = localStorage.getItem(IDENTITY_PUB);
	} catch (e) {
		legacy = null; wrapped = null; pubB64 = null;
	}

	// ---- 1) 新版包裹存储 ----
	if (wrapped && pubB64) {
		try {
			const pkcs8 = await unwrapPrivKey(wrapped);
			idc = {
				privateKey: await crypto.subtle.importKey(
					'pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
				),
				publicKey: await crypto.subtle.importKey(
					'raw', b64ToBuf(pubB64), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']
				),
			};
			idPubRaw = b64ToBuf(pubB64);
			return idc;
		} catch (e) {
			// 包裹数据损坏或设备密钥丢失 → 落到重建分支(身份会变,属预期)
		}
	}

	// ---- 2) 旧版明文私钥:平滑迁移(密钥材料不变 → 安全码不变) ----
	if (legacy && pubB64) {
		try {
			const pkcs8 = b64ToBuf(legacy);
			let privExtractable = await crypto.subtle.importKey(
				'pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']
			);
			let migrated = false;
			try {
				const blob = await wrapPrivKey(await crypto.subtle.exportKey('pkcs8', privExtractable));
				localStorage.setItem(IDENTITY_KEY_V2, blob);
				localStorage.removeItem(IDENTITY_KEY);
				migrated = true;
			} catch (e) {
				migrated = false; // IndexedDB 不可用 → 保留旧明文,功能不中断
			}
			idc = {
				// 迁移成功后以不可导出形式重新导入
				privateKey: migrated ? await crypto.subtle.importKey(
					'pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
				) : privExtractable,
				publicKey: await crypto.subtle.importKey(
					'raw', b64ToBuf(pubB64), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']
				),
			};
			idPubRaw = b64ToBuf(pubB64);
			return idc;
		} catch (e) {
			// 损坏则重建
		}
	}

	// ---- 3) 新建身份 ----
	// extractable=true 仅用于导出一次以做包裹;随后立即以不可导出形式重新导入
	const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
	const privExport = await crypto.subtle.exportKey('pkcs8', kp.privateKey);
	const pubExport = await crypto.subtle.exportKey('raw', kp.publicKey);
	idPubRaw = new Uint8Array(pubExport);
	try {
		localStorage.setItem(IDENTITY_PUB, bufToB64(pubExport));
	} catch (e) { /* ignore */ }
	let privFinal = kp.privateKey;
	try {
		const blob = await wrapPrivKey(privExport);
		localStorage.setItem(IDENTITY_KEY_V2, blob);
		localStorage.removeItem(IDENTITY_KEY);
		privFinal = await crypto.subtle.importKey(
			'pkcs8', privExport, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
		);
	} catch (e) {
		// IndexedDB 不可用 → 回退旧明文存储,保证身份可用
		try {
			localStorage.setItem(IDENTITY_KEY, bufToB64(privExport));
		} catch (e2) { /* 无法持久化则仅本次会话内存可用 */ }
	}
	idc = { privateKey: privFinal, publicKey: kp.publicKey };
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

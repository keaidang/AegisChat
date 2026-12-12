// AegisChat authenticated encryption (AEAD) helpers
// AegisChat 认证加密辅助
//
// 修掉现状 ChaCha20(无 MAC)+ AES-CBC(无 MAC、裸补零)的两个致命缺陷:
// 正文改用 AES-GCM(WebCrypto 原生、全平台支持),自带认证标签,任何一比特篡改都解不开。
//
// 仅在协商出 hardened / pq 套件时启用;classical 模式仍走原 js-chacha20 路径以保持与老客户端互通。

function bufToB64(bytes) {
	let bin = '';
	const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
	return btoa(bin);
}

function b64ToBuf(b64) {
	const bin = atob(b64);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return bytes;
}

// 加密一个可 JSON 序列化的对象 → "ivB64|ctB64"
export async function aeadEncrypt(obj, keyBytes, aadText = '') {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
	const plain = new TextEncoder().encode(JSON.stringify(obj));
	const params = { name: 'AES-GCM', iv, tagLength: 128 };
	if (aadText) {
		params.additionalData = new TextEncoder().encode(aadText);
	}
	const ct = await crypto.subtle.encrypt(params, key, plain);
	return bufToB64(iv) + '|' + bufToB64(ct);
}

// 解密 "ivB64|ctB64" → 对象;篡改/密钥不符会抛错,调用方按失败处理。
export async function aeadDecrypt(str, keyBytes, aadText = '') {
	const parts = String(str).split('|');
	if (parts.length !== 2) throw new Error('bad aead format');
	const iv = b64ToBuf(parts[0]);
	const ct = b64ToBuf(parts[1]);
	const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
	const params = { name: 'AES-GCM', iv, tagLength: 128 };
	if (aadText) {
		params.additionalData = new TextEncoder().encode(aadText);
	}
	const plain = await crypto.subtle.decrypt(params, key, ct);
	return JSON.parse(new TextDecoder().decode(plain));
}

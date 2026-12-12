// AegisChat HKDF helpers (WebCrypto native, no extra deps)
// AegisChat HKDF 辅助(浏览器原生 WebCrypto)
//
// 修掉现状"把 ECDH 原始输出 slice(8,40) 直接当密钥"的问题:
// 共享秘密必须经 HKDF 派生,并用 info 做域分离(把 suite / channel / 双方身份绑进去),
// 这样"降级 / 模式混淆"会直接导致派生密钥不同 → AEAD 解密失败,而不是静默可用。

export async function hkdf(ikm, salt, info, lengthBits = 256) {
	const baseKey = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
	const enc = new TextEncoder();
	const bits = await crypto.subtle.deriveBits(
		{
			name: 'HKDF',
			hash: 'SHA-256',
			salt: salt || new Uint8Array(32),
			info: enc.encode(info || ''),
		},
		baseKey,
		lengthBits
	);
	return new Uint8Array(bits);
}

// 拼接多段字节(用于把 ECDH 输出 ‖ ML-KEM 输出 一起作为 HKDF 输入)
export function concat(...arrays) {
	let total = 0;
	for (const a of arrays) total += a.length;
	const out = new Uint8Array(total);
	let off = 0;
	for (const a of arrays) {
		out.set(a, off);
		off += a.length;
	}
	return out;
}

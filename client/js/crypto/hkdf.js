// AegisChat HKDF helpers (pure JS, sync, identical in browser and node)
// AegisChat HKDF(纯 JS、同步、浏览器/Node 行为完全一致)
// 使用 js-sha256 的 hmac,便于 Node 端做双客户端全流程模拟并与浏览器共用同一实现。

import { sha256 } from 'js-sha256';

// 安全:P2-12 显式解码函数(替代原来的"字符串像 hex 就当 hex、像 base64 就当 base64"启发式)。
// 该启发式会让恰好是纯十六进制偶数字符串的 info 被错误解码 —— 当前调用点未触发,但属定时炸弹。
// 现在字符串一律按 UTF-8;需要 hex/base64 必须显式调用这两个函数。
export function hexToBytes(input) {
	if (typeof input !== 'string' || input.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(input)) {
		throw new Error('hkdf: invalid hex string');
	}
	const out = new Uint8Array(input.length / 2);
	for (let i = 0; i < out.length; i++) out[i] = parseInt(input.substr(i * 2, 2), 16);
	return out;
}

export function b64ToBytes(input) {
	if (typeof input !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(input)) {
		throw new Error('hkdf: invalid base64 string');
	}
	const bin = atob(input);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}

function toBytes(input) {
	if (input instanceof Uint8Array) return input;
	if (input instanceof ArrayBuffer) return new Uint8Array(input);
	if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
	if (typeof input === 'string') return new TextEncoder().encode(input);
	throw new Error('hkdf: unsupported input (use hexToBytes/b64ToBytes explicitly)');
}

// 输入允许:Uint8Array / ArrayBuffer / hex 字符串 / base64 字符串 / 普通字符串(UTF-8)
// 输出:Uint8Array(lengthBytes)
export function hkdf(ikm, salt, info, lengthBytes = 32) {
	ikm = toBytes(ikm);
	salt = salt ? toBytes(salt) : new Uint8Array(32);
	info = typeof info === 'string' ? new TextEncoder().encode(info) : toBytes(info);

	const prk = new Uint8Array(sha256.hmac.create(salt).update(ikm).array());

	const out = new Uint8Array(lengthBytes);
	let t = new Uint8Array(0);
	let filled = 0;
	let counter = 1;
	while (filled < lengthBytes) {
		const input = new Uint8Array(t.length + info.length + 1);
		input.set(t, 0);
		input.set(info, t.length);
		input[t.length + info.length] = counter;
		t = new Uint8Array(sha256.hmac.create(prk).update(input).array());
		const take = Math.min(t.length, lengthBytes - filled);
		out.set(t.subarray(0, take), filled);
		filled += take;
		counter++;
	}
	return out;
}

// 拼接 Uint8Array 数组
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

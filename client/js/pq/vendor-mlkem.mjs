// AegisChat post-quantum KEM — real ML-KEM-768 implementation
// AegisChat 后量子 KEM —— 真实的 ML-KEM-768 实现
//
// 使用 @rabbit-company/ml-kem(RustCrypto ml-kem / FIPS 203 编译成 WebAssembly,MIT)。
// 支持浏览器 + Cloudflare Workers + Node;私钥与随机数每次调用后从 wasm 内存擦除;
// 针对 NIST ACVP 测试向量验证。本文件由 ensureKem() 动态 import → Vite 打成独立 chunk,
// 仅开启量子时才下载(默认路径零开销)。

import MlKem from '@rabbit-company/ml-kem';

const K = MlKem.ML_KEM_768;
const toU8 = (x) => (x instanceof Uint8Array ? x : new Uint8Array(x));

export const kem = {
	alg: 'ML-KEM-768',
	publicKeyBytes: 1184,
	ciphertextBytes: 1088,
	sharedSecretBytes: 32,
	async generateKeyPair() {
		const kp = await K.generateKeyPair();
		return { publicKey: toU8(kp.publicKey), secretKey: toU8(kp.secretKey) };
	},
	async encapsulate(publicKey) {
		const r = await K.encapsulate(toU8(publicKey));
		return { ciphertext: toU8(r.ciphertext), sharedSecret: toU8(r.sharedSecret) };
	},
	async decapsulate(ciphertext, secretKey) {
		return toU8(await K.decapsulate(toU8(ciphertext), toU8(secretKey)));
	},
};

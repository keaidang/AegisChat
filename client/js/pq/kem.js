// AegisChat post-quantum KEM lazy loader (seam)
// AegisChat 后量子 KEM 惰性加载入口
//
// 这是"只有开启量子的客户端才付下载开销"的关键接缝:
// 浏览器 WebCrypto 至今没有 ML-KEM,故只能动态 import 一个 wasm 实现(liboqs 等)。
// Vite 会把下面 import 的目标切成独立 chunk,只有 ensureKem() 被真正调用时才触发网络下载,
// 默认(未开量子)路径永远不会 import → 零额外开销。
//
// 下一步(独立验证后再合并):安装并接入 liboqs-wasm,实现 ML-KEM-768 的
// generateKeyPair / encapsulate / decapsulate,并导出 sizes 供协商与 UI 显示。
// 在此之前本模块返回 null → AegisChat 会如实报告"PQ 未就绪",绝不谎称已抗量子。

// 预期算法:hybrid = X25519(经典兜底) + ML-KEM-768(量子)
export const PQ_ALG = {
	id: 'ml-kem-768',
	publicKeyBytes: 1184,   // ML-KEM-768 pk
	ciphertextBytes: 1088,  // ML-KEM-768 ct
	sharedSecretBytes: 32,
};

let cached = null;
let attempted = false;

/**
 * 惰性加载并返回 KEM 实现;不可用时返回 null 并带原因。
 * @returns {Promise<{available:boolean, impl?:object, reason?:string}>}
 */
export async function ensureKem() {
	if (cached && cached.available) return cached;
	if (attempted) return { available: false, reason: 'pq_module_not_ready' };
	attempted = true;
	try {
		// 目标是真实可打包的 seam 模块;未接入 liboqs 时它导出 kem=null → 如实返回未就绪。
		const mod = await import('./vendor-mlkem.mjs');
		if (mod && mod.kem) {
			// 运行时自检:真正跑一次 ML-KEM 回环。wasm 加载失败/结果不符 → 如实报未就绪,
			// 绝不谎称"已抗量子"(避免浏览器里 wasm 404 却被标记为可用)。
			try {
				const kp = await mod.kem.generateKeyPair();
				const enc = await mod.kem.encapsulate(kp.publicKey);
				const back = await mod.kem.decapsulate(enc.ciphertext, kp.secretKey);
				const a = new Uint8Array(enc.sharedSecret);
				const b = new Uint8Array(back);
				let same = a.length === 32 && a.length === b.length;
				for (let i = 0; same && i < a.length; i++) if (a[i] !== b[i]) same = false;
				if (!same) return { available: false, reason: 'pq_selftest_failed' };
				cached = { available: true, impl: mod.kem };
				return cached;
			} catch (e) {
				if (typeof console !== 'undefined') console.error('[pq] self-test threw:', e);
				return { available: false, reason: 'pq_wasm_load_failed: ' + (e && e.message ? e.message : String(e)) };
			}
		}
		return { available: false, reason: 'pq_module_not_ready (kem=null)' };
	} catch (e) {
		if (typeof console !== 'undefined') console.error('[pq] import vendor-mlkem failed:', e);
		return { available: false, reason: 'pq_import_failed: ' + (e && e.message ? e.message : String(e)) };
	}
}

// AegisChat post-quantum KEM vendor seam (placeholder)
// AegisChat 后量子 KEM 供给点(占位实现)
//
// 这是一个真实可被 Vite 打包成独立 chunk 的模块(满足 rollup 静态解析),
// 但当前尚未接入 liboqs-wasm,故导出 kem = null,让上层 ensureKem() 如实报告"未就绪",
// 从而保证:没有真实 ML-KEM 时,客户端绝不会谎称"已抗量子"(禁静默谎报)。
//
// 下一步接入方式(单独验证后再合并):
//   1. 安装/内置 liboqs-wasm(只裁剪 ML-KEM-768,控制体积);
//   2. 实现下面的 kem 接口(全部为异步、返回 Uint8Array):
//        kem.generateKeyPair() -> { publicKey, secretKey }
//        kem.encapsulate(peerPublicKey) -> { ciphertext, sharedSecret }
//        kem.decapsulate(ciphertext, secretKey) -> sharedSecret
//   3. 把 kem 赋值为该实现,ensureKem() 即返回 available:true,
//      AegisChat.renegotiateAll() 会走 ML-KEM 混合握手。

export const kem = null; // TODO: 替换为 liboqs-wasm ML-KEM-768 实现

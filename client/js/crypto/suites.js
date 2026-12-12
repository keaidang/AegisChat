// NodeCrypt crypto-suite model + post-quantum negotiation policy
// NodeCrypt 加密套件模型与后量子协商策略
//
// 设计原则(对应"禁静默降级"三条铁律):
//  1. 套件有明确的安全等级排序,协商取"双方最高公共套件"。
//  2. 每个对端记录一个"安全下限(floor)":一旦达到过某等级,不会被静默拉低。
//  3. 升级(classical->hardened->pq)可自由发生;降级只能由本地显式 force 触发。

export const SUITE = {
	// 现状:成员间 Curve25519 + 裸 ChaCha20(无认证)。为向后兼容保留,老客户端只认这个。
	CLASSICAL: 'classical-c25519',
	// 加固:X25519 ECDH + HKDF 派生 + AES-GCM(AEAD)。修掉无认证/裸切片,但仍是经典(非量子安全)。
	HARDENED: 'x25519-aesgcm',
	// 后量子:X25519 + ML-KEM-768 混合 + HKDF + AEAD。
	PQ: 'pq-x25519-mlkem768',
};

// 安全等级(rank 越大越强)。协商与降级闸门都基于这个序。
const RANK = {
	[SUITE.CLASSICAL]: 0,
	[SUITE.HARDENED]: 1,
	[SUITE.PQ]: 2,
};

export function rank(suite) {
	return Object.prototype.hasOwnProperty.call(RANK, suite) ? RANK[suite] : -1;
}

export function isValidSuite(suite) {
	return rank(suite) >= 0;
}

// 本客户端"能力清单"。默认只支持 classical,确保零回归;
// hardened / pq 需要对应实现就绪(见 NodeCrypt 里的能力探测)后才会出现在清单里。
export function capabilities({ kemReady = false } = {}) {
	const list = [SUITE.CLASSICAL];
	// WebCrypto 原生支持 AES-GCM / ECDH,故 hardened 总是可用。
	list.push(SUITE.HARDENED);
	if (kemReady) list.push(SUITE.PQ);
	return list;
}

// 取双方能力的"最高公共套件"。没有任何公共项返回 null(此时不升级、保持 classical 或拒绝)。
export function pickMutual(mine, theirs) {
	let best = null;
	for (const s of theirs) {
		if (mine.includes(s) && (!best || rank(s) > rank(best))) best = s;
	}
	return best;
}

// 是否允许从 current 变到 target:
//  - 升级(rank 变高)永远允许;
//  - 同级允许;
//  - 降级只在 force=true 时允许(由本地用户/房主显式签名授权,中继无权触发)。
export function canTransition(current, target, force = false) {
	if (!isValidSuite(current) || !isValidSuite(target)) return false;
	if (rank(target) >= rank(current)) return true;
	return force === true;
}

// ---- 每对端安全下限(sticky floor),按对方"长期身份公钥"持久化 ----
const FLOOR_KEY = 'nodecrypt_suite_floor';

function readFloors() {
	try {
		const raw = localStorage.getItem(FLOOR_KEY);
		const obj = raw ? JSON.parse(raw) : {};
		return obj && typeof obj === 'object' ? obj : {};
	} catch (e) {
		return {};
	}
}

export function getFloor(peerIdentity) {
	if (!peerIdentity) return SUITE.CLASSICAL;
	const f = readFloors()[peerIdentity];
	return isValidSuite(f) ? f : SUITE.CLASSICAL;
}

// 记录下限:只升不降。返回写入后生效的下限。
export function raiseFloor(peerIdentity, suite) {
	if (!peerIdentity || !isValidSuite(suite)) return getFloor(peerIdentity);
	const map = readFloors();
	const cur = map[peerIdentity];
	if (!isValidSuite(cur) || rank(suite) > rank(cur)) {
		map[peerIdentity] = suite;
		try {
			localStorage.setItem(FLOOR_KEY, JSON.stringify(map));
		} catch (e) {
			/* localStorage 不可用则仅内存生效 */
		}
	}
	return map[peerIdentity];
}

// 显式清除某对端下限(仅用于"用户主动降级",需 UI 层带 force 调用)。
export function clearFloor(peerIdentity) {
	if (!peerIdentity) return;
	const map = readFloors();
	delete map[peerIdentity];
	try {
		localStorage.setItem(FLOOR_KEY, JSON.stringify(map));
	} catch (e) {
		/* ignore */
	}
}

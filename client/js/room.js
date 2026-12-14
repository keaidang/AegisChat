// Room management logic for AegisChat web client
// AegisChat 网页客户端的房间管理逻辑

import {
	createAvatarSVG
} from './util.avatar.js';
import {
	renderChatArea,
	addSystemMsg,
	updateChatInputStyle,
	nextMsgLocalId,
	collectMessageMedia,
	closeImageModalIfMatching,
	removeSenderMessagesFromDOM,
	ensureBurnTimer,
	activateVisibleBurnTimers
} from './chat.js';
import {
	renderMainHeader,
	renderUserList,
	reportQuantumChange,
	refreshQuantumUI,
	updateBurnButtonUI,
	showBurnHintOnce
} from './ui.js';
import {
	purgeFileTransfers
} from './util.file.js';
import {
	escapeHTML,
	sanitizeSVG
} from './util.string.js';
import {
	$id,
	createElement
} from './util.dom.js';
import { t } from './util.i18n.js';
let roomsData = [];
let activeRoomIndex = -1;
let roomIdSeq = 0;

function parseBurnTtl(val) {
	if (typeof val !== 'number' || !Number.isInteger(val) || val < 1 || val > 10) return 0;
	return val;
}

// Get a new room data object
// 获取一个新的房间数据对象
export function getNewRoomData() {
	return {
		roomId: 'room_' + (++roomIdSeq),
		roomName: '',
		userList: [],
		userMap: {},
		myId: null,
		myUserName: '',
		chat: null,
		messages: [],
		prevUserList: [],
		knownUserIds: new Set(),
		unreadCount: 0,
		privateChatTargetId: null,
		privateChatTargetName: null,
		quantumStatus: null,
		quantumRequested: false,
		burnTtl: 0,
		purgeEpoch: 0
	}
}

export function getRoomBurnTtl() {
	const rd = roomsData[activeRoomIndex];
	return rd && rd.burnTtl ? rd.burnTtl : 0;
}

export function setRoomBurnTtl(sec) {
	const rd = roomsData[activeRoomIndex];
	if (!rd) return 0;
	const next = parseBurnTtl(sec);
	rd.burnTtl = next;
	updateBurnButtonUI();
	if (next > 0) {
		addSystemMsg(t('burn.set_on', '🔥 已开启阅后即焚：{sec} 秒（对方查看后开始倒计时）').replace('{sec}', String(next)));
	} else {
		addSystemMsg(t('burn.set_off', '已关闭阅后即焚'));
	}
	return next;
}

// 清除指定对端在本房间发送的全部消息、DOM、图片预览与文件分片缓存
function purgePeerMessages(idx, clientId, { reason = 'recall', peerName = '' } = {}) {
	const rd = roomsData[idx];
	if (!rd || !clientId) return 0;
	const fileIds = new Set();
	const imageSrcs = new Set();
	let removed = 0;
	rd.messages = rd.messages.filter(m => {
		if (m && m.type === 'other' && m.senderId === clientId) {
			collectMessageMedia(m, fileIds, imageSrcs);
			removed++;
			return false;
		}
		return true;
	});
	purgeFileTransfers({ fileIds, senderId: clientId, roomId: rd.roomId });
	if (imageSrcs.size > 0) closeImageModalIfMatching(imageSrcs);
	if (activeRoomIndex === idx) removeSenderMessagesFromDOM(clientId);
	if (reason === 'recall') {
		const u = rd.userMap && rd.userMap[clientId];
		const name = peerName || (u && (u.userName || u.username || u.name)) || t('ui.anonymous', 'Anonymous');
		const tip = t('system.peer_recalled', '{name} 已撤回其发送的所有消息').replace('{name}', name);
		rd.messages.push({ type: 'system', text: tip, timestamp: Date.now() });
		if (activeRoomIndex === idx) addSystemMsg(tip, true);
	}
	return removed;
}

// 一键撤回自己在本房间发送的所有消息(通知在线对端并同步清空本地记录与文件缓存)
export function recallMyMessages(idx = activeRoomIndex) {
	const rd = roomsData[idx];
	if (!rd) return 0;
	rd.purgeEpoch = (rd.purgeEpoch || 0) + 1;
	const fileIds = new Set();
	const imageSrcs = new Set();
	let removed = 0;
	rd.messages = rd.messages.filter(m => {
		if (m && m.type === 'me') {
			collectMessageMedia(m, fileIds, imageSrcs);
			removed++;
			return false;
		}
		return true;
	});
	purgeFileTransfers({ fileIds, isLocalSender: true, roomId: rd.roomId });
	if (imageSrcs.size > 0) closeImageModalIfMatching(imageSrcs);
	if (rd.chat && typeof rd.chat.sendRecallAll === 'function') {
		rd.chat.sendRecallAll();
	}
	if (activeRoomIndex === idx) removeSenderMessagesFromDOM('me');
	const tip = removed > 0
		? t('system.recalled_mine', '已撤回你发送的所有消息（共 {count} 条）').replace('{count}', String(removed))
		: t('system.recalled_none', '当前没有可撤回的消息');
	rd.messages.push({ type: 'system', text: tip, timestamp: Date.now() });
	if (activeRoomIndex === idx) addSystemMsg(tip, true);
	return removed;
}

// Switch to another room by index
// 切换到指定索引的房间
export function switchRoom(index) {
	if (index < 0 || index >= roomsData.length) return;
	activeRoomIndex = index;
	const rd = roomsData[index];
	if (typeof rd.unreadCount === 'number') rd.unreadCount = 0;
	const sidebarUsername = document.getElementById('sidebar-username');
	if (sidebarUsername) sidebarUsername.textContent = rd.myUserName;
	setSidebarAvatar(rd.myUserName);
	renderRooms(index);
	renderMainHeader();
	renderUserList(false);
	renderChatArea();
	updateChatInputStyle();
	updateBurnButtonUI();
	activateVisibleBurnTimers()
}

// Set the sidebar avatar
// 设置侧边栏头像
export function setSidebarAvatar(userName) {
	if (!userName) return;
	const svg = createAvatarSVG(userName);
	const el = $id('sidebar-user-avatar');
	if (el) {
		el.innerHTML = sanitizeSVG(svg)
	}
}

// Render the room list
// 渲染房间列表
export function renderRooms(activeId = 0) {
	const roomList = $id('room-list');
	roomList.innerHTML = '';
	roomsData.forEach((rd, i) => {
		const div = createElement('div', {
			class: 'room' + (i === activeId ? ' active' : ''),
			onclick: () => switchRoom(i)
		});
		const safeRoomName = escapeHTML(rd.roomName);
		let unreadHtml = '';
		if (rd.unreadCount && i !== activeId) {
			unreadHtml = `<span class="room-unread-badge">${rd.unreadCount>99?'99+':rd.unreadCount}</span>`
		}
		div.innerHTML = `<div class="info"><div class="title">#${safeRoomName}</div></div>${unreadHtml}`;
		roomList.appendChild(div)
	})
}

// Join a room
// 加入一个房间
export function joinRoom(userName, roomName, password, modal = null, onResult) {
	const newRd = getNewRoomData();
	newRd.roomName = roomName;
	newRd.myUserName = userName;
	newRd.password = password;
	roomsData.push(newRd);
	const getIdx = () => roomsData.indexOf(newRd);
	switchRoom(getIdx());
	const sidebarUsername = $id('sidebar-username');
	if (sidebarUsername) sidebarUsername.textContent = userName;
	setSidebarAvatar(userName);
	let closed = false;
	const callbacks = {
		onServerClosed: () => {
			console.warn('[room] Node connection closed');
			if (onResult && !closed) {
				closed = true;
				onResult(false)
			}
		},
		onServerSecured: () => {
			const curIdx = getIdx();
			if (curIdx < 0) return;
			if (modal) modal.remove();
			else {
				const loginContainer = $id('login-container');
				if (loginContainer) loginContainer.style.display = 'none';
				const chatContainer = $id('chat-container');
				if (chatContainer) chatContainer.style.display = '';
			}
			if (onResult && !closed) {
				closed = true;
				onResult(true)
			}
			if (activeRoomIndex === curIdx) {
				addSystemMsg(t('system.secured', 'connection secured'));
				showBurnHintOnce();
			}
		},
		onClientSecured: (user) => { const i = getIdx(); if (i >= 0) handleClientSecured(i, user); },
		onClientList: (list, selfId) => { const i = getIdx(); if (i >= 0) handleClientList(i, list, selfId); },
		onClientLeft: (clientId) => { const i = getIdx(); if (i >= 0) handleClientLeft(i, clientId); },
		onClientMessage: (msg) => { const i = getIdx(); if (i >= 0) handleClientMessage(i, msg); },
		onQuantumChange: (st) => { const i = getIdx(); if (i >= 0) handleQuantumChange(i, st); },
		onPeerPqRequest: (clientId) => { const i = getIdx(); if (i >= 0) handlePeerPqRequest(i, clientId); },
		onIdentityWarning: (clientId, kind) => { const i = getIdx(); if (i >= 0) handleIdentityWarning(i, clientId, kind); },
		onServerKeyChanged: () => {
			const curIdx = getIdx();
			if (curIdx >= 0 && activeRoomIndex === curIdx) {
				window.addSystemMsg && window.addSystemMsg('⚠️ 中继服务器的签名公钥发生变更。若你未预期此变更，可能存在中间人，请通过可信渠道核实。');
			}
		}
	};
	const chatInst = new window.AegisChat(window.config, callbacks);
	newRd.chat = chatInst
	// 安全:v2g setCredentials 现在是异步(慢 KDF),必须等其完成再 connect,
	// 否则 connect() 因 credentials 未就绪直接返回 false。
	chatInst.setCredentials(userName, roomName, password).then((ok) => {
		if (!ok) {
			window.addSystemMsg && window.addSystemMsg('⚠️ 房间密钥派生失败，无法进入房间。');
			return;
		}
		chatInst.connect();
	}).catch((e) => {
		window.addSystemMsg && window.addSystemMsg('⚠️ 房间密钥派生失败：' + (e && e.message));
	});
}

// Handle the client list update
// 处理客户端列表更新
export function handleClientList(idx, list, selfId) {
	const rd = roomsData[idx];
	if (!rd) return;
	const oldUserIds = new Set((rd.userList || []).map(u => u.clientId));
	const newUserIds = new Set(list.map(u => u.clientId));
	for (const oldId of oldUserIds) {
		if (!newUserIds.has(oldId)) {
			handleClientLeft(idx, oldId)
		}
	}
	rd.userList = list;
	rd.userMap = {};
	list.forEach(u => {
		rd.userMap[u.clientId] = u
	});
	rd.myId = selfId;
	if (activeRoomIndex === idx) {
		renderUserList(false);
		renderMainHeader()
	}
	rd.initCount = (rd.initCount || 0) + 1;
	if (rd.initCount === 2) {
		rd.isInitialized = true;
		rd.knownUserIds = new Set(list.map(u => u.clientId))
	}
}

// Handle client secured event
// 处理客户端安全连接事件
export function handleClientSecured(idx, user) {
	const rd = roomsData[idx];
	if (!rd) return;
	rd.userMap[user.clientId] = user;
	const existingUserIndex = rd.userList.findIndex(u => u.clientId === user.clientId);
	if (existingUserIndex === -1) {
		rd.userList.push(user)
	} else {
		rd.userList[existingUserIndex] = user
	}
	if (activeRoomIndex === idx) {
		renderUserList(false);
		renderMainHeader()
	}
	if (!rd.isInitialized) {
		return
	}
	const isNew = !rd.knownUserIds.has(user.clientId);
	if (isNew) {
		rd.knownUserIds.add(user.clientId);		const name = user.userName || user.username || user.name || t('ui.anonymous', 'Anonymous');
		const msg = `${name} ${t('system.joined', 'joined the conversation')}`;
		rd.messages.push({
			type: 'system',
			text: msg
		});
		if (activeRoomIndex === idx) addSystemMsg(msg, true);
		if (window.notifyMessage) {
			window.notifyMessage(rd.roomName, 'system', msg)
		}
	}
}

// Handle client left event
// 处理客户端离开事件
export function handleClientLeft(idx, clientId) {
	const rd = roomsData[idx];
	if (!rd) return;
	if (rd.privateChatTargetId === clientId) {
		rd.privateChatTargetId = null;
		rd.privateChatTargetName = null;
		if (activeRoomIndex === idx) {
			updateChatInputStyle()
		}
	}
	const user = rd.userMap[clientId];
	const name = user ? (user.userName || user.username || user.name || 'Anonymous') : 'Anonymous';
	const purgedCount = purgePeerMessages(idx, clientId, { reason: 'leave' });
	const leftSuffix = purgedCount > 0
		? t('system.left_purged', '离开了对话（其发送的消息已自动销毁）')
		: t('system.left', 'left the conversation');
	const msg = `${name} ${leftSuffix}`;
	rd.messages.push({
		type: 'system',
		text: msg,
		timestamp: Date.now()
	});
	if (activeRoomIndex === idx) addSystemMsg(msg, true);
	rd.userList = rd.userList.filter(u => u.clientId !== clientId);
	delete rd.userMap[clientId];
	if (activeRoomIndex === idx) {
		renderUserList(false);
		renderMainHeader()
	}
}

// Handle client message event
// 处理客户端消息事件
export function handleClientMessage(idx, msg) {
	const newRd = roomsData[idx];
	if (!newRd) return;

	// Prevent processing own messages unless it's a private message sent to oneself
	if (msg.clientId === newRd.myId && msg.userName === newRd.myUserName && !msg.type.includes('_private')) {
		return;
	}

	let msgType = msg.type || 'text';
	let realUserName = msg.userName || msg.username;
	if (!realUserName && msg.clientId && newRd.userMap[msg.clientId]) {
		realUserName = newRd.userMap[msg.clientId].userName || newRd.userMap[msg.clientId].username || newRd.userMap[msg.clientId].name;
	}

	// 对端一键撤回其发送的所有消息(严格按底层已认证的 msg.clientId 过滤,防止伪造)
	if (msgType === 'recall_all') {
		purgePeerMessages(idx, msg.clientId, { reason: 'recall', peerName: realUserName });
		return;
	}

	// 房间级"仅后量子":未升级者收到占位标记,渲染为"锁"提示气泡(不显示真实内容)
	if (msgType === 'pq_locked') {
		const lockText = t('quantum.locked_placeholder', '🔒 这是一条后量子加密(PQC)消息,升级到后量子协议后可查看。');
		const lockRec = { localId: nextMsgLocalId(), senderId: msg.clientId, type: 'other', text: lockText, userName: realUserName, avatar: realUserName, msgType: 'text', timestamp: Date.now() };
		newRd.messages.push(lockRec);
		if (activeRoomIndex === idx && window.addOtherMsg) {
			window.addOtherMsg(lockText, realUserName, realUserName, false, 'text', null, lockRec);
		} else {
			newRd.unreadCount = (newRd.unreadCount || 0) + 1;
			renderRooms(activeRoomIndex);
		}
		return;
	}

	// Handle file messages
	if (msgType.startsWith('file_')) {
		let fileMsgRecord = null;
		if (msgType === 'file_start' || msgType === 'file_start_private') {
			const historyMsgType = msgType === 'file_start_private' ? 'file_private' : 'file';
			const burnTtl = parseBurnTtl(msg.data && msg.data.burnTtl);
			const fileId = msg.data && msg.data.fileId;
			if (fileId) {
				const exists = newRd.messages.some(
					m => m.msgType === historyMsgType && m.text && m.text.fileId === fileId && m.senderId === msg.clientId
				);
				if (!exists) {
					fileMsgRecord = {
						localId: nextMsgLocalId(),
						senderId: msg.clientId,
						type: 'other',
						text: msg.data,
						userName: realUserName,
						avatar: realUserName,
						msgType: historyMsgType,
						timestamp: (msg.data && msg.data.timestamp) || Date.now(),
						burnTtl,
						burnWaitingComplete: burnTtl > 0,
						burnExpiresAt: null
					};
					newRd.messages.push(fileMsgRecord);
				}
			}
			const notificationMsgType = msgType.includes('_private') ? 'private file' : 'file';
			if (window.notifyMessage && msg.data && msg.data.fileName) {
				const notifyText = burnTtl > 0 ? t('burn.notification_hidden', '[阅后即焚消息]') : `${msg.data.fileName}`;
				window.notifyMessage(newRd.roomName, notificationMsgType, notifyText, realUserName);
			}
		}

		// 始终接收并缓存文件分片，仅在当前激活房间时渲染气泡
		const isActive = (activeRoomIndex === idx);
		if (window.handleFileMessage) {
			window.handleFileMessage(msg.data, msgType.includes('_private'), isActive, {
				senderId: msg.clientId,
				roomId: newRd.roomId,
				msgMeta: fileMsgRecord
			});
		}
		if (!isActive && (msgType === 'file_start' || msgType === 'file_start_private')) {
			newRd.unreadCount = (newRd.unreadCount || 0) + 1;
			renderRooms(activeRoomIndex);
		}
		return;
	}

	let msgPayload = msg.data;
	let burnTtl = 0;

	if (msgType === 'image' || msgType === 'image_private') {
		if (msg.data && typeof msg.data === 'object') burnTtl = parseBurnTtl(msg.data.burnTtl);
	} else if (!msgType.includes('_private') && ((msg.data && typeof msg.data === 'string' && msg.data.startsWith('data:image/')) || (msg.data && typeof msg.data === 'object' && msg.data.image))) {
		msgType = 'image';
		if (msg.data && typeof msg.data === 'object') burnTtl = parseBurnTtl(msg.data.burnTtl);
	} else if (msg.data && typeof msg.data === 'object' && typeof msg.data.text === 'string' && !msg.data.images && !msg.data.image) {
		burnTtl = parseBurnTtl(msg.data.burnTtl);
		msgPayload = msg.data.text;
	}

	// 接收端仅在页面处于前台且当前房间激活可见时开始计时
	const isVisibleNow = (activeRoomIndex === idx) && (typeof document === 'undefined' || document.visibilityState === 'visible');
	const msgRecord = {
		localId: nextMsgLocalId(),
		senderId: msg.clientId,
		type: 'other',
		text: msgPayload,
		userName: realUserName,
		avatar: realUserName,
		msgType: msgType,
		timestamp: Date.now(),
		burnTtl,
		burnWaitingComplete: false,
		burnExpiresAt: (burnTtl > 0 && isVisibleNow) ? (Date.now() + burnTtl * 1000) : null
	};
	roomsData[idx].messages.push(msgRecord);
	if (msgRecord.burnExpiresAt) ensureBurnTimer();

	if (activeRoomIndex === idx) {
		if (window.addOtherMsg) {
			window.addOtherMsg(msgPayload, realUserName, realUserName, false, msgType, null, msgRecord);
		}
	} else {
		roomsData[idx].unreadCount = (roomsData[idx].unreadCount || 0) + 1;
		renderRooms(activeRoomIndex);
	}

	const notificationMsgType = msgType.includes('_private') ? `private ${msgType.split('_')[0]}` : msgType;
	if (window.notifyMessage) {
		const notifyBody = burnTtl > 0 ? t('burn.notification_hidden', '[阅后即焚消息]') : msgPayload;
		window.notifyMessage(newRd.roomName, notificationMsgType, notifyBody, realUserName);
	}
}

// Handle a peer requesting post-quantum mode (local user hasn't enabled)
// 处理对端请求开启后量子(本机尚未开启)——提示用户可升级
export function handlePeerPqRequest(idx, clientId) {
	const rd = roomsData[idx];
	if (!rd) return;
	if (activeRoomIndex !== idx) return;
	const user = rd.userMap && rd.userMap[clientId];
	const name = user ? (user.userName || user.username || user.name || t('ui.anonymous', 'Anonymous')) : t('ui.anonymous', 'Anonymous');
	const msg = t('quantum.peer_request', '{name} 正在请求后量子模式,你可点击右上角 🛡 开启升级。').replace('{name}', name);
	rd.messages.push({ type: 'system', text: msg, timestamp: Date.now() });
	window.addSystemMsg && window.addSystemMsg(msg, true);
}

// Handle quantum negotiation change for a room
// 处理某房间的后量子协商状态变化
export function handleQuantumChange(idx, status) {
	const rd = roomsData[idx];
	if (!rd) return;
	rd.quantumStatus = status;
	if (activeRoomIndex !== idx) return;
	// 按状态签名去重:仅在真正变化时播报系统消息,避免刷屏;徽章始终刷新
	const sig = [
		status.requested ? 1 : 0,
		status.kemReady ? 1 : 0,
		status.loadReason || '',
		status.trulyQuantum ? 1 : 0,
		status.pq + '/' + status.total
	].join('|');
	if (sig !== rd._pqSig) {
		rd._pqSig = sig;
		reportQuantumChange(status);
	} else {
		refreshQuantumUI();
	}
}

// Handle identity verification warning (possible relay key-substitution)
// 处理身份验签失败告警(疑似中继掉包)
export function handleIdentityWarning(idx, clientId, kind) {
	const rd = roomsData[idx];
	if (!rd || activeRoomIndex !== idx) return;
	const user = rd.userMap && rd.userMap[clientId];
	const name = user ? (user.userName || user.username || user.name || t('ui.anonymous', 'Anonymous')) : t('ui.anonymous', 'Anonymous');
	// 安全:P0-3 按类型给出准确文案(legacy=未签名;legacy_blocked=因仅后量子被拒)
	let msg;
	if (kind === 'legacy_blocked') {
		msg = t('identity.warning_legacy_blocked', '⚠️ {name} 的握手包缺少身份签名,且已开启"仅后量子",为防中间人已拒绝建立会话。').replace('{name}', name);
	} else if (kind === 'legacy') {
		msg = t('identity.warning_legacy', '⚠️ {name} 的握手包缺少身份签名,无法验证其身份,请谨慎。').replace('{name}', name);
	} else if (kind === 'downgrade_blocked') {
		msg = t('quantum.downgrade_blocked', '🛡 已拦截来自 {name} 的降级请求：你仍开启着后量子加密，已将其隔离（无法收发消息）。如需恢复，请让对方重新开启后量子，或在本端手动关闭后量子。').replace('{name}', name);
	} else if (kind === 'safety_changed') {
		msg = t('identity.warning_safety_changed', '⚠️ {name} 的身份安全码与此前记录不一致!其身份密钥可能被替换(疑似中间人),请通过可信渠道核对安全码。').replace('{name}', name);
	} else {
		msg = t('identity.warning', '⚠️ 无法验证 {name} 的身份签名,连接可能被中间人劫持,已拒绝建立会话。').replace('{name}', name);
	}
	window.addSystemMsg && window.addSystemMsg(msg);
}

// Toggle private chat with a user
// 切换与某用户的私聊
export function togglePrivateChat(targetId, targetName) {
	const rd = roomsData[activeRoomIndex];
	if (!rd) return;
	if (rd.privateChatTargetId === targetId) {
		rd.privateChatTargetId = null;
		rd.privateChatTargetName = null
	} else {
		rd.privateChatTargetId = targetId;
		rd.privateChatTargetName = targetName
	}
	renderUserList();
	updateChatInputStyle()
}


// Exit the current room
// 退出当前房间
export function exitRoom() {
	if (activeRoomIndex >= 0 && roomsData[activeRoomIndex]) {
		const rd = roomsData[activeRoomIndex];
		rd.purgeEpoch = (rd.purgeEpoch || 0) + 1;
		const chatInst = rd.chat;
		// 离房前先尽力发送撤回通知，同时服务端 l- 广播也会触发对端销毁本端发出的全部消息与文件缓存
		try {
			if (chatInst && typeof chatInst.sendRecallAll === 'function') chatInst.sendRecallAll();
		} catch (e) { /* ignore */ }
		const fileIds = new Set();
		const imageSrcs = new Set();
		for (const m of (rd.messages || [])) collectMessageMedia(m, fileIds, imageSrcs);
		purgeFileTransfers({ fileIds, roomId: rd.roomId });
		if (imageSrcs.size > 0) closeImageModalIfMatching(imageSrcs);
		if (chatInst && typeof chatInst.destruct === 'function') {
			chatInst.destruct()
		} else if (chatInst && typeof chatInst.disconnect === 'function') {
			chatInst.disconnect()
		}
		rd.chat = null;
		roomsData.splice(activeRoomIndex, 1);
		if (roomsData.length > 0) {
			switchRoom(0);
			return true
		} else {
			return false
		}
	}
	return false
}

export { roomsData, activeRoomIndex };

// Listen for sidebar username update event
// 监听侧边栏用户名更新事件
window.addEventListener('updateSidebarUsername', () => {
	if (activeRoomIndex >= 0 && roomsData[activeRoomIndex]) {
		const rd = roomsData[activeRoomIndex];
		const sidebarUsername = document.getElementById('sidebar-username');
		if (sidebarUsername && rd.myUserName) {
			sidebarUsername.textContent = rd.myUserName;
		}
		// Also update the avatar to ensure consistency
		if (rd.myUserName) {
			setSidebarAvatar(rd.myUserName);
		}
	}
});
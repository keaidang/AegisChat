// UI logic for AegisChat web client
// AegisChat 网页客户端的 UI 逻辑

import {
	createAvatarSVG
} from './util.avatar.js';
import {
	roomsData,
	activeRoomIndex,
	togglePrivateChat,
	exitRoom,
	recallMyMessages,
	getRoomBurnTtl,
	setRoomBurnTtl
} from './room.js';
import {
	escapeHTML,
	sanitizeSVG
} from './util.string.js';
import {
	$id
} from './util.dom.js';
import {
	closeSettingsPanel
} from './util.settings.js';
import {
	t
} from './util.i18n.js';
import {
	toggleColorScheme,
	effectiveColorScheme
} from './util.theme.js';
import {
	updateChatInputStyle
} from './chat.js';

// Utility functions for security and error handling
// 安全和错误处理工具函数

// Simple encryption/decryption using base64 and character shifting
// 使用base64和字符偏移的简单加密/解密
function simpleEncrypt(text) {
	if (!text) return '';
	// Convert to base64 and shift characters
	const base64 = btoa(unescape(encodeURIComponent(text)));
	return base64.split('').map(char => {
		const code = char.charCodeAt(0);
		return String.fromCharCode(code + 3);
	}).join('');
}

function simpleDecrypt(encrypted) {
	if (!encrypted) return '';
	try {
		// Reverse character shifting and decode base64
		const shifted = encrypted.split('').map(char => {
			const code = char.charCodeAt(0);
			return String.fromCharCode(code - 3);
		}).join('');
		return decodeURIComponent(escape(atob(shifted)));
	} catch (error) {
		console.warn('Failed to decrypt data:', error);
		return '';
	}
}

// Validate room data
// 验证房间数据
function validateRoomData(roomData) {
	if (!roomData) {
		return { valid: false, error: 'No room data available' };
	}
	if (!roomData.roomName || roomData.roomName.trim() === '') {
		return { valid: false, error: 'Room name is required' };
	}
	return { valid: true };
}

// Copy text to clipboard with fallback
// 复制文本到剪贴板（含降级处理）
function copyToClipboard(text, successMessage = t('action.copied', 'Copied to clipboard!'), errorPrefix = t('action.copy_failed', 'Copy failed, url:')) {
	if (!text) {
		window.addSystemMsg && window.addSystemMsg(t('action.nothing_to_copy', 'Nothing to copy'));
		return;
	}

	if (navigator.clipboard && navigator.clipboard.writeText) {
		navigator.clipboard.writeText(text).then(() => {
			window.addSystemMsg && window.addSystemMsg(successMessage);
		}).catch((error) => {
			console.error('Clipboard write failed:', error);
			showFallbackCopy(text, errorPrefix);
		});
	} else {
		showFallbackCopy(text, errorPrefix);
	}
}

// Show fallback copy method
// 显示降级复制方法
function showFallbackCopy(text, prefix) {
	if (typeof prompt === 'function') {
		prompt(prefix, text);
	} else {
		// For environments where prompt is not available
		window.addSystemMsg && window.addSystemMsg(t('action.copy_not_supported', 'Copy not supported in this environment'));
	}
}

// Execute menu action with error handling
// 执行菜单操作并处理错误
function executeMenuAction(action, closeMenuCallback) {
	try {
		switch (action) {
			case 'recall':
				recallMyMessages();
				break;
			case 'share':
				handleShareAction();
				break;
			case 'exit':
				handleExitAction();
				break;
			default:
				console.warn('Unknown menu action:', action);
		}
	} catch (error) {
		console.error('Menu action failed:', error);
		window.addSystemMsg && window.addSystemMsg(t('action.action_failed', 'Action failed. Please try again.'));
	} finally {
		closeMenuCallback && closeMenuCallback();
	}
}

// Handle share action
// 处理分享操作
function handleShareAction() {
	const validation = validateRoomData(roomsData[activeRoomIndex]);
	if (!validation.valid) {
		window.addSystemMsg && window.addSystemMsg(`${t('action.cannot_share', 'Cannot share:')} ${validation.error}`);
		return;
	}

	const rd = roomsData[activeRoomIndex];
	const roomName = rd.roomName.trim();
	const password = rd.password || '';
	
	// Encrypt room name and password
	const encryptedRoom = simpleEncrypt(roomName);
	const encryptedPwd = password ? simpleEncrypt(password) : '';
	
	// Create share URL with encrypted data
	// 安全:P1-12 密码走 URL fragment(# 不随 HTTP 请求发往服务器),不再用 query(?r=&p= 会进请求行/日志)
	let url = `${location.origin}${location.pathname}#r=${encodeURIComponent(encryptedRoom)}`;
	if (encryptedPwd) {
		url += `&p=${encodeURIComponent(encryptedPwd)}`;
	}
	
	copyToClipboard(url, t('action.share_copied', 'Share link copied!'), t('action.copy_url_failed', 'Copy failed, url:'));
}

// ===== 快速开始 =====
function randHex(bytes) {
	const a = crypto.getRandomValues(new Uint8Array(bytes));
	return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}
// 去易混淆字符的强口令字母表
function randStrong(len) {
	const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
	const a = crypto.getRandomValues(new Uint8Array(len));
	let s = '';
	for (let i = 0; i < len; i++) s += alphabet[a[i] % alphabet.length];
	return s;
}
function buildShareLink(room, pwd) {
	const encRoom = simpleEncrypt(room);
	const encPwd = pwd ? simpleEncrypt(pwd) : '';
	// 安全:P1-12 同上,改 fragment
	let url = `${location.origin}${location.pathname}#r=${encodeURIComponent(encRoom)}`;
	if (encPwd) url += `&p=${encodeURIComponent(encPwd)}`;
	return url;
}

// 公开房间:固定房间名,所有点击者进入同一房间;房间空了由 DO 自动回收
export function quickStartPublic() {
	const user = '访客-' + randHex(2);
	if (window.joinRoom) window.joinRoom(user, 'public', '', null, null);
}

// 加密房间:随机高强度房间名+密码+用户名,自动生成并复制分享链接(仅凭链接可加入)
export function quickStartEncrypted() {
	const room = randHex(16);        // 128-bit 随机房间名
	const pwd = randStrong(24);      // ~143-bit 随机密码
	const user = '用户-' + randHex(2);
	if (!window.joinRoom) return;
	window.joinRoom(user, room, pwd, null, (success) => {
		if (success) {
			const link = buildShareLink(room, pwd);
			copyToClipboard(link, t('ui.link_copied', '加密房间链接已复制,发给朋友即可加入'), t('action.copy_url_failed', 'Copy failed, url:'));
		}
	});
}

// ===== 📅 预约房间(生成加密房间链接的二维码,不进入房间) =====
function downloadAppointment(dataUrl, link, time) {
	try {
		const a = document.createElement('a');
		a.href = dataUrl; a.download = 'aegischat-appointment.png';
		document.body.appendChild(a); a.click(); a.remove();
		const txt = 'AegisChat 预约房间\n预约时间: ' + (time ? time.replace('T', ' ') : '未设置') + '\n加入链接(扫码或打开即进入同一房间):\n' + link + '\n';
		const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
		const b = document.createElement('a');
		b.href = URL.createObjectURL(blob); b.download = 'aegischat-appointment.txt';
		document.body.appendChild(b); b.click(); b.remove();
		setTimeout(() => URL.revokeObjectURL(b.href), 2000);
	} catch (e) { console.error('[appt] save failed', e); }
}

function printAppointment(overlay) {
	// 同页打印:通过 @media print 只显示 #appt-print,避免 window.open 被弹窗拦截(移动端尤其)
	try {
		document.body.classList.add('printing-appt');
		var restore = function () { document.body.classList.remove('printing-appt'); };
		window.addEventListener('afterprint', restore, { once: true });
		// 移动端部分浏览器 afterprint 不触发,兜底定时移除
		setTimeout(restore, 3000);
		window.print();
	} catch (e) {
		console.error('[appt] print failed', e);
		document.body.classList.remove('printing-appt');
	}
}

export function openAppointmentModal() {
	const { overlay, close } = modalShell(`
		<h1 class="q-modal-head">预约房间</h1>
		<p class="q-body">生成一个加密房间的加入二维码：到点让朋友扫码即可进入同一房间。仅作约定，不限制房间本身。</p>
		<label class="appt-label" for="appt-time">time $ 预约时间（可留空）</label>
		<input type="datetime-local" class="appt-time" id="appt-time">
		<div class="q-modal-actions">
			<button class="q-cancel q-btn q-btn-ghost">${t('quantum.cancel', 'Cancel')}</button>
			<button class="q-gen q-btn q-btn-primary">生成预约二维码 ↵</button>
		</div>
		<div class="appt-result" id="appt-result" style="display:none;">
			<img class="appt-qr" id="appt-qr" alt="预约二维码">
			<div class="appt-time-label" id="appt-timelabel"></div>
			<div class="appt-link mono" id="appt-link"></div>
			<div class="q-modal-actions">
				<button class="q-copy q-btn q-btn-ghost">复制链接</button>
				<button class="q-save q-btn q-btn-ghost">保存到本地</button>
				<button class="q-print q-btn q-btn-primary">打印</button>
			</div>
		</div>
		<div class="appt-print" id="appt-print">
			<h2>📅 AegisChat 预约房间</h2>
			<p id="appt-print-time"></p>
			<img id="appt-print-qr" alt="预约二维码">
			<p class="appt-print-link" id="appt-print-link"></p>
			<p class="appt-print-tip">扫码或打开链接进入房间(端到端加密)</p>
		</div>
	`, 'aegis@node: ~/schedule');
	overlay.querySelector('.q-cancel').onclick = close;
	overlay.querySelector('.q-gen').onclick = async () => {
		const btn = overlay.querySelector('.q-gen');
		btn.disabled = true; btn.textContent = '生成中…';
		try {
			const room = randHex(16);
			const pwd = randStrong(24);
			const link = buildShareLink(room, pwd);
			const timeVal = (overlay.querySelector('#appt-time').value || '').trim();
			const QR = (await import('qrcode')).default;
			const dataUrl = await QR.toDataURL(link, { width: 240, margin: 2, errorCorrectionLevel: 'M' });
			overlay.querySelector('#appt-qr').src = dataUrl;
			overlay.querySelector('#appt-link').textContent = link;
			overlay.querySelector('#appt-timelabel').textContent = '预约时间: ' + (timeVal ? timeVal.replace('T', ' ') : '未设置');
			// 打印专用区(同页打印,避免 window.open 被拦截)
			overlay.querySelector('#appt-print-qr').src = dataUrl;
			overlay.querySelector('#appt-print-time').textContent = '预约时间: ' + (timeVal ? timeVal.replace('T', ' ') : '未设置');
			overlay.querySelector('#appt-print-link').textContent = link;
			overlay.querySelector('#appt-result').style.display = '';
			overlay.querySelector('.q-copy').onclick = () => copyToClipboard(link, t('action.share_copied', 'Link copied'), t('action.copy_url_failed', 'Copy failed, url:'));
			overlay.querySelector('.q-save').onclick = () => downloadAppointment(dataUrl, link, timeVal);
			overlay.querySelector('.q-print').onclick = () => printAppointment(overlay);
		} catch (e) {
			console.error('[appt] generate failed', e);
			btn.disabled = false; btn.textContent = '生成预约二维码';
		}
	};
}

// Handle exit action
// 处理退出操作
function handleExitAction() {
	try {
		const result = exitRoom();
		if (!result) {
			location.reload();
		}
	} catch (error) {
		console.error('Exit room failed:', error);
		// Force reload as fallback
		location.reload();
	}
}

// Render the main header
// 渲染主标题栏
export function renderMainHeader() {
	const rd = roomsData[activeRoomIndex];
	let roomName = rd ? rd.roomName : 'Room';
	let onlineCount = rd && rd.userList ? rd.userList.length : 0;
	if (rd && !rd.userList.some(u => u.clientId === rd.myId)) {
		onlineCount += 1
	}
	const safeRoomName = escapeHTML(roomName);
	$id("main-header").innerHTML = `<button class="mobile-menu-btn"id="mobile-menu-btn"aria-label="Open Sidebar"><svg width="35px"height="35px"viewBox="0 0 24 24"fill="none"xmlns="http://www.w3.org/2000/svg"><g id="SVGRepo_bgCarrier"stroke-width="0"></g><g id="SVGRepo_tracerCarrier"stroke-linecap="round"stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"><path fill-rule="evenodd"clip-rule="evenodd"d="M21.4498 10.275L11.9998 3.1875L2.5498 10.275L2.9998 11.625H3.7498V20.25H20.2498V11.625H20.9998L21.4498 10.275ZM5.2498 18.75V10.125L11.9998 5.0625L18.7498 10.125V18.75H14.9999V14.3333L14.2499 13.5833H9.74988L8.99988 14.3333V18.75H5.2498ZM10.4999 18.75H13.4999V15.0833H10.4999V18.75Z"fill="#808080"></path></g></svg></button><div class="main-header-center"id="main-header-center"><div class="main-header-flex"><div class="group-title group-title-bold">#${safeRoomName}</div><span class="main-header-members">${onlineCount} ${t('ui.members', 'members')}</span></div></div><div class="main-header-actions"><button class="more-btn"id="more-btn"aria-label="More Options"><svg width="35px"height="35px"viewBox="0 0 24 24"fill="none"xmlns="http://www.w3.org/2000/svg"><g id="SVGRepo_bgCarrier"stroke-width="0"></g><g id="SVGRepo_tracerCarrier"stroke-linecap="round"stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"><circle cx="12"cy="6"r="1.5"fill="#808080"></circle><circle cx="12"cy="12"r="1.5"fill="#808080"></circle><circle cx="12"cy="18"r="1.5"fill="#808080"></circle></g></svg></button><button class="mobile-info-btn"id="mobile-info-btn"aria-label="Open Members"><svg width="35px"height="35px"viewBox="0 0 24 24"fill="none"xmlns="http://www.w3.org/2000/svg"><g id="SVGRepo_bgCarrier"stroke-width="0"></g><g id="SVGRepo_tracerCarrier"stroke-linecap="round"stroke-linejoin="round"></g><g id="SVGRepo_iconCarrier"><path fill-rule="evenodd"clip-rule="evenodd"d="M16.0603 18.307C14.89 19.0619 13.4962 19.5 12 19.5C10.5038 19.5 9.10996 19.0619 7.93972 18.307C8.66519 16.7938 10.2115 15.75 12 15.75C13.7886 15.75 15.3349 16.794 16.0603 18.307ZM17.2545 17.3516C16.2326 15.5027 14.2632 14.25 12 14.25C9.73663 14.25 7.76733 15.5029 6.74545 17.3516C5.3596 15.9907 4.5 14.0958 4.5 12C4.5 7.85786 7.85786 4.5 12 4.5C16.1421 4.5 19.5 7.85786 19.5 12C19.5 14.0958 18.6404 15.9908 17.2545 17.3516ZM21 12C21 16.9706 16.9706 21 12 21C7.02944 21 3 16.9706 3 12C3 7.02944 7.02944 3 12 3C16.9706 3 21 7.02944 21 12ZM12 12C13.2426 12 14.25 10.9926 14.25 9.75C14.25 8.50736 13.2426 7.5 12 7.5C10.7574 7.5 9.75 8.50736 9.75 9.75C9.75 10.9926 10.7574 12 12 12ZM12 13.5C14.0711 13.5 15.75 11.8211 15.75 9.75C15.75 7.67893 14.0711 6 12 6C9.92893 6 8.25 7.67893 8.25 9.75C8.25 11.8211 9.92893 13.5 12 13.5Z"fill="#808080"></path></g></svg></button><div class="more-menu"id="more-menu"><div class="more-menu-item"data-action="recall">${t('action.recall_mine', 'Recall My Messages')}</div><div class="more-menu-item"data-action="share">${t('action.share', 'Share')}</div><div class="more-menu-item"data-action="exit">${t('action.exit', 'Quit')}</div></div></div>`;
	setupMoreBtnMenu();
	setupMobileUIHandlers();
	injectRecallControl();
	injectThemeToggle();
	injectQuantumControl()
}

let mobileUiAbort = null;
let moreMenuAbort = null;

// Setup mobile UI event handlers
// 设置移动端 UI 事件处理
export function setupMobileUIHandlers() {
	if (mobileUiAbort) { try { mobileUiAbort.abort(); } catch (e) { /* ignore */ } }
	mobileUiAbort = new AbortController();
	const signal = mobileUiAbort.signal;
	const sidebar = document.getElementById('sidebar');
	const rightbar = document.getElementById('rightbar');
	const settingsSidebar = document.getElementById('settings-sidebar');
	const mobileMenuBtn = document.getElementById('mobile-menu-btn');
	const mobileInfoBtn = document.getElementById('mobile-info-btn');
	const sidebarMask = document.getElementById('mobile-sidebar-mask');
	const rightbarMask = document.getElementById('mobile-rightbar-mask');

	function isMobile() {
		return window.innerWidth <= 768
	}

	function updateMobileBtnDisplay() {
		if (isMobile()) {
			if (mobileMenuBtn) mobileMenuBtn.style.display = 'flex';
			if (mobileInfoBtn) mobileInfoBtn.style.display = 'flex'
		} else {
			if (mobileMenuBtn) mobileMenuBtn.style.display = 'none';
			if (mobileInfoBtn) mobileInfoBtn.style.display = 'none';
			if (sidebar) sidebar.classList.remove('mobile-open');
			if (rightbar) rightbar.classList.remove('mobile-open');
			if (sidebarMask) sidebarMask.classList.remove('active');
			if (rightbarMask) rightbarMask.classList.remove('active')
		}
	}
	updateMobileBtnDisplay();
	window.addEventListener('resize', updateMobileBtnDisplay, { signal });
	if (mobileMenuBtn && sidebar && sidebarMask) {
		mobileMenuBtn.onclick = function(e) {
			e.stopPropagation();
			sidebar.classList.add('mobile-open');
			sidebarMask.classList.add('active')
		};		sidebarMask.onclick = function() {
			// Check if settings sidebar is open
			if (settingsSidebar && settingsSidebar.classList.contains('mobile-open')) {
				closeSettingsPanel();
			} else {
				sidebar.classList.remove('mobile-open');
				sidebarMask.classList.remove('active');
			}
		}
	}
	if (mobileInfoBtn && rightbar && rightbarMask) {
		mobileInfoBtn.onclick = function(e) {
			e.stopPropagation();
			rightbar.classList.add('mobile-open');
			rightbarMask.classList.add('active')
		};
		rightbarMask.onclick = function() {
			rightbar.classList.remove('mobile-open');
			rightbarMask.classList.remove('active')
		}
	}	// Consolidated click event listener for closing sidebars
	document.addEventListener('click', function(ev) {
		const settingsBtn = $id('settings-btn');
		const isSettingsButtonClick = settingsBtn && settingsBtn.contains(ev.target);
		const isSettingsBackButtonClick = $id('settings-back-btn') && $id('settings-back-btn').contains(ev.target);

		// Close settings sidebar if open and click is outside (and not on the open button or back button)
		if (settingsSidebar && (settingsSidebar.classList.contains('open') || settingsSidebar.classList.contains('mobile-open'))) {
			if (!settingsSidebar.contains(ev.target) && !isSettingsButtonClick && !isSettingsBackButtonClick) {
				closeSettingsPanel();
			}
		}

		if (isMobile()) {
			// Mobile-specific logic
			if (sidebar && sidebar.classList.contains('mobile-open')) {
				if (!sidebar.contains(ev.target) && ev.target !== mobileMenuBtn) {
					sidebar.classList.remove('mobile-open');
					if (sidebarMask) sidebarMask.classList.remove('active');
				}
			}
			if (settingsSidebar && settingsSidebar.classList.contains('mobile-open')) {
				// 检查点击目标是否为设置按钮本身
				const isSettingsButton = settingsBtn && settingsBtn.contains(ev.target);
				if (!settingsSidebar.contains(ev.target) && !isSettingsButton) {
					closeSettingsPanel();
				}
			}
			if (rightbar && rightbar.classList.contains('mobile-open')) {
				if (!rightbar.contains(ev.target) && ev.target !== mobileInfoBtn) {
					rightbar.classList.remove('mobile-open');
					if (rightbarMask) rightbarMask.classList.remove('active');
				}
			}
		} else {
			// Desktop-specific logic
			// 如果设置侧边栏打开，并且点击位置在侧边栏外部且不是设置按钮本身
			if (settingsSidebar && settingsSidebar.classList.contains('open')) {
				const isSettingsButton = settingsBtn && settingsBtn.contains(ev.target);
				if (!settingsSidebar.contains(ev.target) && !isSettingsButton) {
					closeSettingsPanel();
				}
			}
		}
	}, { signal })
}

// Render the user/member list
// 渲染用户/成员列表
export function renderUserList(updateHeader = false) {
	const userListEl = $id('member-list');
	if (!userListEl) return;
	userListEl.innerHTML = '';
	const rd = roomsData[activeRoomIndex];
	if (!rd) return;
	const me = rd.userList.find(u => u.clientId === rd.myId);
	const others = rd.userList.filter(u => u.clientId !== rd.myId);
	// 新增：如有其他成员，顶部插入简洁提示
	if (others.length > 0) {
		const tip = document.createElement('div');
		tip.className = 'member-tip member-tip-center';
		tip.textContent = t('ui.start_private_chat', '选择用户开始私信');
		userListEl.appendChild(tip);
	}
	if (me) userListEl.appendChild(createUserItem(me, true));
	others.forEach(u => userListEl.appendChild(createUserItem(u, false)));
	if (updateHeader) {
		renderMainHeader()
	}
}

// Create a user list item
// 创建一个用户列表项
export function createUserItem(user, isMe) {
	const div = document.createElement('div');
	const rd = roomsData[activeRoomIndex];
	const isPrivateTarget = rd && user.clientId === rd.privateChatTargetId;
	div.className = 'member' + (isMe ? ' me' : '') + (isPrivateTarget ? ' private-chat-active' : '');
	const rawName = user.userName || user.username || user.name || '';
	const safeUserName = escapeHTML(rawName);
	div.innerHTML = `<span class="avatar"></span><div class="member-info"><div class="member-name">${safeUserName}${isMe?t('ui.me', ' (me)'):''}</div></div>`;
	if (!isMe) {
		const isVerified = !!(rd && rd.chat && typeof rd.chat.isPeerVerified === 'function' && rd.chat.isPeerVerified(user.clientId));
		const shield = document.createElement('button');
		shield.type = 'button';
		shield.className = 'member-shield' + (isVerified ? ' verified' : '');
		shield.title = isVerified
			? t('identity.verified_btn', '已验证安全码（点击查看）')
			: t('identity.safety_btn', '核对安全码(防中间人)');
		shield.setAttribute('aria-label', shield.title);
		shield.innerHTML = isVerified
			? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="shield-body" d="M12 2L4 5.5V11.5C4 16.55 7.41 21.26 12 22.5C16.59 21.26 20 16.55 20 11.5V5.5L12 2Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8.5 12.2L10.9 14.6L15.8 9.6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
			: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path class="shield-body" d="M12 2L4 5.5V11.5C4 16.55 7.41 21.26 12 22.5C16.59 21.26 20 16.55 20 11.5V5.5L12 2Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
		shield.addEventListener('click', (e) => { e.stopPropagation(); openSafetyModal(user.clientId, rawName); });
		div.appendChild(shield);
	}
	const avatarEl = div.querySelector('.avatar');
	if (avatarEl) {
		const svg = createAvatarSVG(rawName);
		avatarEl.innerHTML = sanitizeSVG(svg)
	}
	if (!isMe) {
		div.onclick = () => togglePrivateChat(user.clientId, rawName)
	}
	return div
}

// Setup the 'more' button menu
// 设置"更多"按钮菜单
export function setupMoreBtnMenu() {
	if (moreMenuAbort) { try { moreMenuAbort.abort(); } catch (e) { /* ignore */ } }
	moreMenuAbort = new AbortController();
	const signal = moreMenuAbort.signal;
	const btn = $id('more-btn');
	const menu = $id('more-menu');
	if (!btn || !menu) return;
	let animating = false;

	// Open the menu
	// 打开菜单
	function openMenu() {
		menu.style.display = 'block';
		menu.classList.remove('close');
		// 强制触发重绘，然后添加打开动画
		menu.offsetHeight; // 强制重绘
		menu.classList.add('open');
	}

	// Close the menu
	// 关闭菜单
	function closeMenu() {
		if (animating) return;
		animating = true;
		menu.classList.remove('open');
		menu.classList.add('close');
		setTimeout(() => {
			if (menu.classList.contains('close')) menu.style.display = 'none';
			animating = false;
		}, 300);
	}

	btn.onclick = function(e) {
		e.stopPropagation();
		if (menu.classList.contains('open')) {
			closeMenu();
		} else {
			openMenu();
		}
	};

	menu.onclick = function(e) {
		if (e.target.classList.contains('more-menu-item')) {
			const action = e.target.dataset.action;
			executeMenuAction(action, closeMenu);
		}
	};

	document.addEventListener('click', function hideMenu(ev) {
		if (!menu.contains(ev.target) && ev.target !== btn) {
			closeMenu();
		}
	}, { signal });

	menu.addEventListener('animationend', function(e) {
		animating = false;
	});

	menu.addEventListener('transitionend', function(e) {
		animating = false;
	});
}

// 密码输入净化:保留符号与空格(口令熵最大化),仅去掉控制字符与首尾空白
// Sanitize secret input: keep symbols/spaces (max passphrase entropy), strip only control chars + edge whitespace
export function sanitizeSecretInput(input) {
	if (!input) return;
	input.addEventListener('input', function() {
		input.value = input.value.replace(/[\u0000-\u001f\u007f]/g, '').replace(/^\s+|\s+$/g, '')
	})
}

// Prevent space and special character input
// 禁止输入空格和特殊字符
export function preventSpaceInput(input) {
	if (!input) return;
	input.addEventListener('keydown', function(e) {
		if (e.key === ' ' || (/[\u0000-\u007f]/.test(e.key) && /[\p{P}\p{S}]/u.test(e.key) && e.key !== "'")) {
			e.preventDefault()
		}
	});
	input.addEventListener('input', function(e) {
		input.value = input.value.replace(/[\s\p{P}\p{S}]/gu, function(match) {
			return match === "'" ? "'" : ''
		})
	})
}

// Login form submit handler
// 登录表单提交处理函数
export function loginFormHandler(modal) {
	return function(e) {
		e.preventDefault();
		let userName, roomName, password, btn, roomInput, warnTip;
		if (modal) {
			userName = document.getElementById('userName-modal').value.trim();
			roomName = document.getElementById('roomName-modal').value.trim();
			password = document.getElementById('password-modal').value.trim();
			btn = modal.querySelector('.login-btn');
			roomInput = document.getElementById('roomName-modal')
		} else {
			userName = document.getElementById('userName').value.trim();
			roomName = document.getElementById('roomName').value.trim();
			password = document.getElementById('password').value.trim();
			btn = document.querySelector('#login-form .login-btn');
			roomInput = document.getElementById('roomName')
		}
		// 安全:P2-6 本地去重必须与服务端频道哈希的大小写敏感性一致。
		// 服务端用 sha256(channel) 做频道 ID,区分大小写;原来这里 toLowerCase() 后比较,
		// 会把 "Room" 与 "room" 误判为同一房间而拒绝加入 —— 实际是两个不同频道。
		const exists = roomsData.some(rd => rd.roomName && rd.roomName === roomName);
		const roomFieldBox = roomInput ? (roomInput.closest('.term-field') || roomInput) : null;
		if (roomFieldBox) {
			roomFieldBox.style.borderColor = '';
			roomFieldBox.style.background = '';
			if (roomInput._warnTip) {
				roomInput._warnTip.remove();
				roomInput._warnTip = null
			}
		}
		if (exists) {
			if (roomInput && roomFieldBox) {
				roomFieldBox.style.borderColor = '#f7768e';
				warnTip = document.createElement('div');
				warnTip.style.color = '#f7768e';
				warnTip.style.fontSize = '12.5px';
				warnTip.style.marginTop = '-4px';
				warnTip.style.textAlign = 'left';
				warnTip.textContent = t('ui.node_exists', 'Room already exists');
				roomFieldBox.parentNode.insertBefore(warnTip, roomFieldBox.nextSibling);
				roomInput._warnTip = warnTip;
				roomInput.focus()
			}			if (btn) {
				btn.disabled = false;
				btn.innerHTML = `<span>${t('ui.enter', 'ENTER')}</span><span aria-hidden="true">↵</span>`;
			}
			return
		}		if (btn) {
			btn.disabled = true;
			btn.innerText = t('ui.connecting', 'Connecting...')
		}
		window.joinRoom(userName, roomName, password, modal, function(success) {
			if (!success && btn) {
				btn.disabled = false;
				btn.innerHTML = `<span>${t('ui.enter', 'ENTER')}</span><span aria-hidden="true">↵</span>`;
			}
		})
	}
}

function bindPasswordToggle(container) {
	if (!container) return;
	const toggle = container.querySelector('.pwd-toggle');
	if (!toggle) return;
	toggle.addEventListener('click', (e) => {
		e.preventDefault();
		const field = toggle.closest('.term-field');
		const input = field ? field.querySelector('input') : null;
		if (input) input.type = input.type === 'password' ? 'text' : 'password';
	});
}

// 生成登录表单HTML
// Generate login form HTML
export function generateLoginForm(isModal = false) {
	const idPrefix = isModal ? '-modal' : '';
	return `		<label class="term-field">
			<span class="term-key">user<span>$</span></span>
			<input id="userName${idPrefix}" type="text" autocomplete="username" required minlength="1" maxlength="32" placeholder="${t('ui.username', 'Username')}">
		</label>
		<label class="term-field">
			<span class="term-key">room<span>$</span></span>
			<input id="roomName${idPrefix}" type="text" required minlength="1" maxlength="32" placeholder="${t('ui.node_name', 'Room Name')}">
		</label>
		<label class="term-field">
			<span class="term-key">key<span>$</span></span>
			<input id="password${idPrefix}" type="password" autocomplete="${isModal ? 'off' : 'current-password'}" minlength="1" maxlength="64" placeholder="${t('ui.node_password', 'Room Password')} ${t('ui.optional', '(optional)')}">
			<button type="button" class="pwd-toggle" aria-label="显示/隐藏密码" tabindex="-1">
				<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
			</button>
		</label>
		<button type="submit" class="login-btn"><span>${t('ui.enter', 'ENTER')}</span><span aria-hidden="true">↵</span></button>
	`;
}
export function openLoginModal() {
	const modal = document.createElement('div');
	modal.className = 'login-modal';
	modal.innerHTML = `<div class="login-modal-bg"></div><div class="login-modal-card term-window"><div class="term-header"><span class="term-title">aegis@node: ~/join-room</span><div class="term-actions"><button class="login-modal-close hdr-icon-btn" type="button" aria-label="关闭">&times;</button></div></div><div class="term-body"><div class="prompt-banner"><span class="u">guest@aegis</span>:<span class="p">~/join</span>$ ./connect --new</div><form id="login-form-modal">${generateLoginForm(true)}</form></div></div>`;
	document.body.appendChild(modal);
	modal.querySelector('.login-modal-close').onclick = () => modal.remove();
	bindPasswordToggle(modal);
	preventSpaceInput(modal.querySelector('#userName-modal'));
	preventSpaceInput(modal.querySelector('#roomName-modal'));
	// 安全:Phase1-B 密码不再剥符号/空格(原实现严重压低口令熵);仅去控制字符与首尾空白
	sanitizeSecretInput(modal.querySelector('#password-modal'));	const form = modal.querySelector('#login-form-modal');
	form.addEventListener('submit', loginFormHandler(modal));
	autofillRoomPwd('-modal')
}

// Setup member list tabs
// 设置成员列表标签页
export function setupTabs() {
	const tabs = document.getElementById("member-tabs").children;
	for (let i = 0; i < tabs.length; i++) {
		tabs[i].onclick = function() {
			for (let j = 0; j < tabs.length; j++) tabs[j].classList.remove("active");
			this.classList.add("active")
		}
	}
}

// Autofill room and password from URL
// 从 URL 自动填充房间和密码
export function autofillRoomPwd(formPrefix = '') {
	// 安全:P1-12 仅从 URL fragment(#)读取 r/p —— # 不随 HTTP 请求发往服务器,密码不进访问日志/Referer。
	// 产品决策:已分享的旧 ?r=&p= / ?node=&pwd= 链接不再兼容(可失效);顺带删除最危险的
	// 旧明文格式分支(明文密码 + 静默强制入房 = 钓鱼面,原 P2-24/P2-25)。
	const hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
	// 安全:P1-14 解码/解包全程包 try(畸形编码如 '%' 不再抛 URIError 打断初始化),并收敛长度/字符集(与表单 maxlength=15 对齐)。
	const safeDecode = (v) => { try { return typeof v === 'string' ? decodeURIComponent(v) : ''; } catch (e) { return ''; } };
	const safeDecrypt = (v) => { try { return typeof v === 'string' ? simpleDecrypt(v) : ''; } catch (e) { return ''; } };
	// 安全:Phase1-B 与表单规则一致 —— 房间名严格(去符号/空白,≤32);密码保留符号/空格(仅去控制字符与首尾空白,≤64)。
	// 必须与输入框规则保持一致,否则分享链接会把强口令剥坏导致进不去房间。
	const clampRoom = (s) => String(s || '').replace(/[\s\p{P}\p{S}]/gu, '').slice(0, 32);
	const clampPwd = (s) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/^\s+|\s+$/g, '').slice(0, 64);

	const encryptedRoom = hashParams.get('r');
	const encryptedPwd = hashParams.get('p');

	let roomValue = '';
	let pwdValue = '';

	if (encryptedRoom) {
		roomValue = clampRoom(safeDecrypt(safeDecode(encryptedRoom)));
		if (encryptedPwd) pwdValue = clampPwd(safeDecrypt(safeDecode(encryptedPwd)));
	}

	// Fill in the form fields
	if (roomValue) {
		const bg = 'var(--nc-input-bg, #f5f5f5)';
		const roomInput = document.getElementById('roomName' + formPrefix);
		if (roomInput) {
			roomInput.value = roomValue;
			roomInput.readOnly = true;
			roomInput.style.background = bg;
		}
				// Always lock password field when coming from a share link
		const pwdInput = document.getElementById('password' + formPrefix);
		if (pwdInput) {
			pwdInput.value = pwdValue; // Will be empty string if no password
			pwdInput.readOnly = true;
			pwdInput.style.background = bg;
			
			// Add visual indicator for no password and keep label floating
			if (!pwdValue) {
				pwdInput.placeholder = 'No password required';
				// Add a space to make the input appear "filled" so the label stays floating
				pwdInput.value = ' ';
				// Make the text invisible but keep the label floating behavior
				pwdInput.style.color = 'transparent';
			}
		}
	}
	
	// Clear URL fragment for security(保留 search,如非敏感的 ?debug)
	if (roomValue || pwdValue) {
		window.history.replaceState({}, '', location.pathname + location.search);
	}

	// 安全:P2-25 分享链接不再静默进房 —— 先进确认框,让用户看到房间名再决定。
	// 房间名来自链接(对端可控),一律用 textContent 写入,绝不拼进 innerHTML。
	if (roomValue && formPrefix === '' && window.joinRoom) {
		const user = '用户-' + randHex(2);
		setTimeout(() => {
			const { overlay, close } = modalShell(`
				<h1 class="q-modal-head">🔗 分享链接邀请</h1>
				<p class="q-body">这个链接邀请你加入以下加密房间:</p>
				<div class="q-info">
					<div class="q-info-row"><span class="ic">💬</span><span class="share-room-name"></span></div>
					<div class="q-info-row"><span class="ic">🔑</span><span class="share-room-pwd"></span></div>
				</div>
				<p class="q-body">房间名与密码都来自链接,不是你主动输入的。请确认链接来源可信后再加入。</p>
				<div class="q-modal-actions">
					<button class="q-cancel q-btn q-btn-ghost">${t('quantum.cancel', '取消')}</button>
					<button class="q-join q-btn q-btn-primary">加入房间</button>
				</div>
			`);
			const nameEl = overlay.querySelector('.share-room-name');
			if (nameEl) nameEl.textContent = roomValue;
			const pwdEl = overlay.querySelector('.share-room-pwd');
			if (pwdEl) pwdEl.textContent = pwdValue ? '已附带房间密码' : '此房间无需密码';
			const cancelBtn = overlay.querySelector('.q-cancel');
			if (cancelBtn) cancelBtn.addEventListener('click', close);
			const joinBtn = overlay.querySelector('.q-join');
			if (joinBtn) joinBtn.addEventListener('click', () => {
				close();
				window.joinRoom(user, roomValue, pwdValue, null, null);
			});
		}, 0);
	}
}

function bindLoginFormInputs(container, idPrefix = '') {
	if (!container) return;
	bindPasswordToggle(container);
	preventSpaceInput(container.querySelector('#userName' + idPrefix));
	preventSpaceInput(container.querySelector('#roomName' + idPrefix));
	// 与弹窗/分享链接保持一致:密码保留符号与空格,仅剥控制字符与首尾空白
	sanitizeSecretInput(container.querySelector('#password' + idPrefix));
}

// 初始化登录表单
// Initialize login form
export function initLoginForm() {
	const loginFormContainer = document.getElementById('login-form');
	if (loginFormContainer && loginFormContainer.children.length === 0) {
		// 只有当登录表单为空时才初始化
		// Only initialize if login form is empty
		loginFormContainer.innerHTML = generateLoginForm(false);
		bindLoginFormInputs(loginFormContainer, '');
	}
	
	// 为登录页面添加class，用于手机适配
	// Add class to login page for mobile adaptation
	document.body.classList.add('login-page');
}

// Listen for language change events to refresh UI
// 监听语言变更事件刷新UI
window.addEventListener('languageChange', () => {
	// Refresh main header and user list
	renderMainHeader();
	renderUserList(false);
	
	// Refresh chat input placeholder & burn button tooltip
	updateChatInputStyle();
	updateBurnButtonUI();
});

// Listen for regenerate login form event
// 监听重新生成登录表单事件
window.addEventListener('regenerateLoginForm', () => {
	const loginFormContainer = document.getElementById('login-form');
	if (loginFormContainer) {
		loginFormContainer.innerHTML = generateLoginForm(false);
		bindLoginFormInputs(loginFormContainer, '');
	}
});

// 初始化翻转卡片功能
// Initialize flip card functionality
export function initFlipCard() {
	const flipCard = document.getElementById('flip-card');
	const helpBtn = document.getElementById('help-btn');
	const backBtn = document.getElementById('back-btn');
	
	if (!flipCard || !helpBtn || !backBtn) return;
	
	const flipCardInner = flipCard.querySelector('.flip-card-inner');
	if (!flipCardInner) return;
	
	// 翻转状态
	let isFlipped = false;
	
	// 简单的翻转函数
	function toggleFlip() {
		isFlipped = !isFlipped;
		if (isFlipped) {
			flipCardInner.classList.add('flipped');
		} else {
			flipCardInner.classList.remove('flipped');
		}
	}
	
	// 帮助按钮点击事件
	helpBtn.addEventListener('click', (e) => {
		e.preventDefault();
		e.stopPropagation();
		toggleFlip();
	});
	
	// 返回按钮点击事件
	backBtn.addEventListener('click', (e) => {
		e.preventDefault();
		e.stopPropagation();
		toggleFlip();
	});
}

// ============================================================================
// 后量子模式 UI(post-quantum mode UI)
// ============================================================================
// 提供:头部盾形开关 + 状态徽章 + 开启前确认模态框(告知全员重协商 + 开销)+ 关闭需显式降级确认。

function getActiveChat() {
	const rd = roomsData[activeRoomIndex];
	return rd && rd.chat ? rd.chat : null;
}

// 依据实际协商状态(非服务器布尔)生成徽章文案与配色。
function quantumBadge(status) {
	if (!status) return { text: t('quantum.btn_enable', '🛡 Enable post-quantum'), color: '#8a8f98', dot: '#9aa0a6', title: t('quantum.btn_tooltip_off', 'Click to enable post-quantum encryption') };
	if (status.trulyQuantum) return { text: '🛡 ' + t('quantum.status_quantum', 'Quantum-resistant'), color: '#1a7f37', dot: '#2ea043', title: t('quantum.btn_tooltip_on', 'Post-quantum on; click to view/disable') };
	if (status.requested && status.kemReady && status.pq > 0) return { text: `🛡 ${status.pq}/${status.total}`, color: '#9a6700', dot: '#d4a72c', title: t('quantum.btn_tooltip_on', 'Post-quantum on; click to view/disable') };
	if (status.requested && !status.kemReady) return { text: '🛡 ' + t('quantum.status_partial', 'Partly upgraded'), color: '#9a6700', dot: '#d4a72c', title: t('quantum.btn_tooltip_on', 'Post-quantum on; click to view/disable') };
	// 安全:P0-6 已请求且 KEM 就绪但无任何对端完成协商(pq===0)→ 绝不可显示绿色"已后量子"
	if (status.requested && status.kemReady) return { text: (status.total > 0 ? ('🛡 0/' + status.total) : ('🛡 ' + t('quantum.status_waiting', '等待成员'))), color: '#9a6700', dot: '#d4a72c', title: t('quantum.btn_tooltip_partial', '已开启,但尚无对端完成协商') };
	return { text: t('quantum.btn_enable', '🛡 Enable post-quantum'), color: '#8a8f98', dot: '#9aa0a6', title: t('quantum.btn_tooltip_off', 'Click to enable post-quantum encryption') };
}

// 在头部动作区注入"一键撤回我发的消息"按钮
export function injectRecallControl() {
	const actions = document.querySelector('.main-header-actions');
	if (!actions) return;
	let btn = document.getElementById('recall-ctrl');
	if (!btn) {
		btn = document.createElement('button');
		btn.id = 'recall-ctrl';
		btn.type = 'button';
		btn.className = 'recall-ctrl';
		btn.addEventListener('click', (e) => {
			e.stopPropagation();
			recallMyMessages();
		});
		actions.insertBefore(btn, actions.firstChild);
	}
	const label = escapeHTML(t('action.recall_mine_short', 'Recall'));
	btn.title = t('action.recall_mine_title', 'Recall all messages I sent in this room');
	btn.setAttribute('aria-label', btn.title);
	btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg><span class="recall-label">${label}</span>`;
}

// 更新发送按钮上的阅后即焚 TTL 状态徽标与提示(切房/切换语言时同步关闭已打开的浮层)
let burnHintTimer = null;
let burnHintShown = false;

export function hideBurnHint() {
	if (burnHintTimer) {
		clearTimeout(burnHintTimer);
		burnHintTimer = null;
	}
	const tip = document.getElementById('burn-hold-hint');
	if (tip) tip.remove();
}

// 首次进入房间时在发送按钮上方弹出一次轻量引导气泡(6 秒后或交互时自动消失)
export function showBurnHintOnce() {
	if (burnHintShown) return;
	burnHintShown = true;
	const host = document.querySelector('.chat-input-area');
	if (!host) return;
	hideBurnHint();
	const tip = document.createElement('div');
	tip.id = 'burn-hold-hint';
	tip.className = 'burn-hold-hint';
	tip.textContent = t('burn.hold_tip', '🔥 长按发送设 1-10s 阅后即焚');
	tip.addEventListener('click', hideBurnHint);
	host.appendChild(tip);
	burnHintTimer = setTimeout(hideBurnHint, 6000);
}

export function updateBurnButtonUI() {
	closeBurnPopover();
	const sendBtn = document.querySelector('.send-message-btn');
	const pill = document.getElementById('send-burn-pill');
	const ttl = getRoomBurnTtl();
	if (sendBtn) {
		const tipText = t('burn.hold_tip', '🔥 长按发送设 1-10s 阅后即焚');
		sendBtn.title = t('burn.send_tooltip', 'Click to send · Hold for 1-10s burn timer');
		sendBtn.setAttribute('data-burn-tip', tipText);
		sendBtn.classList.toggle('burn-active', ttl > 0);
	}
	if (pill) {
		if (ttl > 0) {
			pill.textContent = `${ttl}s`;
			pill.style.display = 'inline-block';
		} else {
			pill.textContent = '';
			pill.style.display = 'none';
		}
	}
	updateChatInputStyle();
}

let burnPopoverEl = null;
let burnPopoverAbort = null;
let burnPopoverOpenedAt = 0;

function closeBurnPopover() {
	if (burnPopoverEl) {
		burnPopoverEl.remove();
		burnPopoverEl = null;
	}
	if (burnPopoverAbort) {
		try { burnPopoverAbort.abort(); } catch (e) { /* ignore */ }
		burnPopoverAbort = null;
	}
}

function openBurnPopover() {
	hideBurnHint();
	closeBurnPopover();
	const host = document.querySelector('.chat-input-area');
	if (!host) return;
	const current = getRoomBurnTtl();
	const pop = document.createElement('div');
	pop.className = 'burn-ttl-popover';
	pop.setAttribute('role', 'dialog');
	// 点击时长选项时不夺走输入框焦点，避免移动端软键盘闪烁回落
	pop.addEventListener('mousedown', (e) => { e.preventDefault(); });

	const title = document.createElement('div');
	title.className = 'burn-ttl-title';
	title.textContent = t('burn.title', '🔥 Burn after reading (starts when viewed)');
	pop.appendChild(title);

	const grid = document.createElement('div');
	grid.className = 'burn-ttl-grid';
	for (let s = 1; s <= 10; s++) {
		const b = document.createElement('button');
		b.type = 'button';
		b.className = 'burn-ttl-opt' + (current === s ? ' active' : '');
		b.textContent = `${s}s`;
		b.addEventListener('click', (e) => {
			e.stopPropagation();
			setRoomBurnTtl(s);
			closeBurnPopover();
		});
		grid.appendChild(b);
	}
	const offBtn = document.createElement('button');
	offBtn.type = 'button';
	offBtn.className = 'burn-ttl-opt burn-ttl-off' + (current === 0 ? ' active' : '');
	offBtn.textContent = t('burn.off', 'OFF');
	offBtn.addEventListener('click', (e) => {
		e.stopPropagation();
		setRoomBurnTtl(0);
		closeBurnPopover();
	});
	grid.appendChild(offBtn);
	pop.appendChild(grid);

	host.appendChild(pop);
	burnPopoverEl = pop;
	burnPopoverOpenedAt = Date.now();
	burnPopoverAbort = new AbortController();
	const sig = burnPopoverAbort.signal;
	setTimeout(() => {
		document.addEventListener('pointerdown', (e) => {
			if (Date.now() - burnPopoverOpenedAt < 300) return;
			if (burnPopoverEl && !burnPopoverEl.contains(e.target) && !e.target.closest('.send-message-btn')) {
				closeBurnPopover();
			}
		}, { signal: sig });
		document.addEventListener('keydown', (e) => {
			if (e.key === 'Escape') closeBurnPopover();
		}, { signal: sig });
	}, 0);
}

// 绑定发送按钮：短按发送（不夺走输入框焦点以保持软键盘常驻），长按(>=380ms)或右键弹出 1-10s 阅后即焚选择器
export function setupSendBurnControl(sendButton, onSend) {
	if (!sendButton || typeof onSend !== 'function') return;
	let pressTimer = null;
	let longPressed = false;
	let pointerMoved = false;
	let suppressNextClick = false;
	let suppressClickTimer = null;
	let lastPointerType = 'mouse';
	let startX = 0;
	let startY = 0;

	const cancelPress = () => {
		if (pressTimer) {
			clearTimeout(pressTimer);
			pressTimer = null;
		}
	};

	const armSuppressClick = (ms = 600) => {
		suppressNextClick = true;
		if (suppressClickTimer) clearTimeout(suppressClickTimer);
		suppressClickTimer = setTimeout(() => {
			suppressNextClick = false;
			suppressClickTimer = null;
		}, ms);
	};

	const triggerLongPressOpen = () => {
		cancelPress();
		longPressed = true;
		armSuppressClick(600);
		if (!burnPopoverEl) {
			openBurnPopover();
			if (lastPointerType === 'touch' && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
				try { navigator.vibrate(18); } catch (e) { /* ignore */ }
			}
		}
	};

	// 阻止 mousedown 触发焦点转移，防止桌面/Android 浏览器点击发送时收起软键盘
	sendButton.addEventListener('mousedown', (e) => {
		e.preventDefault();
	});

	sendButton.addEventListener('pointerdown', (e) => {
		if (e.button && e.button !== 0) return;
		lastPointerType = e.pointerType || 'mouse';
		longPressed = false;
		pointerMoved = false;
		startX = e.clientX;
		startY = e.clientY;
		cancelPress();
		pressTimer = setTimeout(() => {
			pressTimer = null;
			triggerLongPressOpen();
		}, 380);
	});
	sendButton.addEventListener('pointermove', (e) => {
		// 移动端长按时拇指容易轻微抖动，放宽至 18px 避免误取消长按
		if (Math.hypot(e.clientX - startX, e.clientY - startY) > 18) {
			pointerMoved = true;
			cancelPress();
		}
	});
	sendButton.addEventListener('pointerup', (e) => {
		cancelPress();
		// 长按已弹出选择器时，松手仅阻止后续合成 click，保持弹窗常驻以便选择时长
		if (longPressed) {
			e.preventDefault();
			armSuppressClick(600);
			longPressed = false;
			return;
		}
		// 移动端触摸轻点发送：在 pointerup 直接发送并阻止默认失焦，避免发送后软键盘回落
		if (e.pointerType === 'touch' && !pointerMoved) {
			e.preventDefault();
			armSuppressClick(400);
			hideBurnHint();
			closeBurnPopover();
			onSend(true);
		}
	});
	sendButton.addEventListener('pointercancel', () => {
		cancelPress();
		if (longPressed) {
			armSuppressClick(600);
			longPressed = false;
		}
	});
	sendButton.addEventListener('pointerleave', (e) => {
		if (e.pointerType !== 'touch') cancelPress();
	});
	sendButton.addEventListener('contextmenu', (e) => {
		e.preventDefault();
		cancelPress();
		// 移动端长按会由系统派发 contextmenu：只负责打开/保持弹窗，绝不在松手或重复派发时误关
		if (lastPointerType === 'touch' || e.pointerType === 'touch') {
			triggerLongPressOpen();
			return;
		}
		if (longPressed || Date.now() - burnPopoverOpenedAt < 400) return;
		if (burnPopoverEl) closeBurnPopover();
		else openBurnPopover();
	});
	sendButton.addEventListener('click', (e) => {
		if (suppressNextClick || longPressed) {
			longPressed = false;
			e.preventDefault();
			e.stopPropagation();
			return;
		}
		hideBurnHint();
		closeBurnPopover();
		onSend(true);
	});
	sendButton.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			cancelPress();
			longPressed = false;
			closeBurnPopover();
			onSend(false);
		}
	});
	updateBurnButtonUI();
}

// 在头部注入 白天/暗夜 切换按钮
export function injectThemeToggle() {
	const actions = document.querySelector('.main-header-actions');
	if (!actions) return;
	if (document.getElementById('theme-toggle')) { updateThemeToggleIcon(); return; }
	const btn = document.createElement('button');
	btn.id = 'theme-toggle';
	btn.className = 'theme-toggle';
	btn.setAttribute('aria-label', '切换白天/暗夜');
	btn.title = '切换白天/暗夜';
	btn.addEventListener('click', (e) => {
		e.stopPropagation();
		toggleColorScheme();
		updateThemeToggleIcon();
	});
	// 放在最前(量子按钮左侧)
	actions.insertBefore(btn, actions.firstChild);
	updateThemeToggleIcon();
}

function updateThemeToggleIcon() {
	const btn = document.getElementById('theme-toggle');
	if (!btn) return;
	const dark = effectiveColorScheme() === 'dark';
	btn.innerHTML = dark ? '☀️' : '🌙';
}

// 在头部动作区注入盾形开关 + 徽章。renderMainHeader 每次重写 innerHTML,故由其末尾调用。
export function injectQuantumControl() {
	const actions = document.querySelector('.main-header-actions');
	if (!actions) return;
	const chat = getActiveChat();
	const status = chat && typeof chat.getQuantumStatus === 'function' ? chat.getQuantumStatus() : null;
	const badge = quantumBadge(status);

	let ctrl = document.getElementById('quantum-ctrl');
	if (!ctrl) {
		ctrl = document.createElement('button');
		ctrl.id = 'quantum-ctrl';
		ctrl.className = 'quantum-ctrl';
		ctrl.addEventListener('click', (e) => {
			e.stopPropagation();
			const c = getActiveChat();
			const st = c && c.getQuantumStatus ? c.getQuantumStatus() : null;
			if (st && st.requested) openQuantumDisableModal();
			else openQuantumConfirmModal();
		});
		// 插到 more-btn 之前
		actions.insertBefore(ctrl, actions.firstChild);
	}
	ctrl.innerHTML = `<span class="quantum-dot" style="background:${badge.dot}"></span><span>${escapeHTML(badge.text)}</span>`;
	if (badge.title) ctrl.title = badge.title;
}

// 刷新徽章(room.js 收到 onQuantumChange 时调用)
export function refreshQuantumUI() {
	injectQuantumControl();
}

function modalShell(innerHtml, termTitle = 'aegis@node: ~/dialog') {
	const overlay = document.createElement('div');
	overlay.className = 'login-modal';
	overlay.innerHTML = `<div class="login-modal-bg"></div><div class="login-modal-card term-window q-term-modal"><div class="term-header"><span class="term-title">${escapeHTML(termTitle)}</span><div class="term-actions"><button class="login-modal-close hdr-icon-btn" type="button" aria-label="关闭">&times;</button></div></div><div class="term-body q-term-body">${innerHtml}</div></div>`;
	document.body.appendChild(overlay);
	const close = () => overlay.remove();
	const bg = overlay.querySelector('.login-modal-bg');
	if (bg) bg.addEventListener('click', close);
	const xBtn = overlay.querySelector('.login-modal-close');
	if (xBtn) xBtn.addEventListener('click', close);
	return { overlay, close };
}

// 开启前确认框:明确"全员重协商 + 各项开销 + 旧客户端未就绪 + 不可静默降级"。
export function openQuantumConfirmModal() {
	const chat = getActiveChat();
	if (!chat || typeof chat.enableQuantum !== 'function') {
		window.addSystemMsg && window.addSystemMsg(t('quantum.load_notready', 'Post-quantum module unavailable.'));
		return;
	}
	const { overlay, close } = modalShell(`
		<h1 class="q-modal-head">🛡 开启后量子加密?</h1>
		<p class="q-body">把本房间切换为后量子密钥协商(X25519 + ML-KEM-768 混合)。</p>
		<div class="q-info">
			<div class="q-info-row"><span class="ic">🔄</span><span><b>需全员重新协商</b>:每对会话就地重派密钥,不刷新页面;切换前的历史消息不追溯保护。</span></div>
			<div class="q-info-row"><span class="ic">📥</span><span><b>开启的开销</b>:首次下载约 0.6–1MB 模块;握手公钥变大(约 30×);握手多花几毫秒 CPU。</span></div>
			<div class="q-info-row"><span class="ic">⚠️</span><span><b>兼容性</b>:旧版客户端无法协商,会被标记为“未就绪”,房间不会谎称已后量子。</span></div>
			<div class="q-info-row"><span class="ic">🔒</span><span><b>不可静默降级</b>:开启后服务器无法退回经典;关闭需本地确认。</span></div>
		</div>
		<label class="q-check"><input type="checkbox" class="q-pqonly" checked><span><b>仅后量子(PQC-only,推荐)</b>:本房间消息只发给已协商后量子的成员,未升级者只显示提示——杜绝经典副本泄露,群聊才真正抗 HNDL。取消勾选则对未升级者仍发经典副本。</span></label>
		<div style="margin-bottom:6px;">
			<a href="#" class="q-explain q-link">什么是后量子加密(PQC)?</a>
		</div>
		<div class="q-modal-actions">
			<button class="q-cancel q-btn q-btn-ghost">取消</button>
			<button class="q-ok q-btn q-btn-primary">开启并重新协商</button>
		</div>
	`);
	overlay.querySelector('.q-explain').onclick = (e) => { e.preventDefault(); openPqExplainModal(); };
	overlay.querySelector('.q-cancel').onclick = close;
	overlay.querySelector('.q-ok').onclick = async () => {
		const btn = overlay.querySelector('.q-ok');
		btn.disabled = true;
		btn.textContent = t('ui.connecting', 'Connecting...');
		const wantPqOnly = overlay.querySelector('.q-pqonly').checked;
		// 安全:Phase1-C 勾选意图直接透传;取消勾选=用户显式选择发经典副本(force 由 opts 表达,不再静默)
		const res = await chat.enableQuantum({ pqOnly: wantPqOnly });
		close();
		if (!res || !res.ok) {
			console.error('[pq] enable failed, reason =', res && res.reason, res);
		}
		// 状态消息统一由 reportQuantumChange(onQuantumChange)驱动,避免重复/误报
		refreshQuantumUI();
	};
}

// 后量子加密介绍:从确认框"什么是后量子加密?"点击进入。
export function openPqExplainModal() {
	const section = (title, body) => `
		<div style="margin-bottom:14px;">
			<div class="q-explain-sec-title">${escapeHTML(title)}</div>
			<div class="q-explain-sec-body">${escapeHTML(body)}</div>
		</div>`;
	const { overlay, close } = modalShell(`
		<h1 class="q-modal-head">🛡 ${t('quantum.explain_title', 'About post-quantum encryption')}</h1>
		<div class="q-explain-scroll">
			${section(t('quantum.explain_threat_t', ''), t('quantum.explain_threat_b', ''))}
			${section(t('quantum.explain_kem_t', ''), t('quantum.explain_kem_b', ''))}
			${section(t('quantum.explain_aead_t', ''), t('quantum.explain_aead_b', ''))}
			${section(t('quantum.explain_cost_t', ''), t('quantum.explain_cost_b', ''))}
			${section(t('quantum.explain_scope_t', ''), t('quantum.explain_scope_b', ''))}
		</div>
		<div class="q-modal-actions">
			<button class="q-ok q-btn q-btn-primary">${t('quantum.explain_close', 'Got it')}</button>
		</div>
	`);
	overlay.querySelector('.q-ok').onclick = close;
}

// 合规与免责声明弹窗:从登录区单行提示或页脚"合规声明"点击进入。
export function openLegalNoticeModal() {
	const section = (title, body) => `
		<div style="margin-bottom:14px;">
			<div class="q-explain-sec-title">${escapeHTML(title)}</div>
			<div class="q-explain-sec-body">${escapeHTML(body)}</div>
		</div>`;
	const { overlay, close } = modalShell(`
		<h1 class="q-modal-head">⚖️ ${escapeHTML(t('legal.title', 'Legal & Compliance Notice (VJJJ.DE / AegisChat)'))}</h1>
		<div class="q-explain-scroll">
			${section(t('legal.sec1_t', ''), t('legal.sec1_b', ''))}
			${section(t('legal.sec2_t', ''), t('legal.sec2_b', ''))}
			${section(t('legal.sec3_t', ''), t('legal.sec3_b', ''))}
			${section(t('legal.sec4_t', ''), t('legal.sec4_b', ''))}
			${section(t('legal.sec5_t', ''), t('legal.sec5_b', ''))}
		</div>
		<div class="q-modal-actions">
			<button class="q-ok q-btn q-btn-primary">${escapeHTML(t('quantum.explain_close', 'Got it'))}</button>
		</div>
	`, 'aegis@node: ~/legal');
	overlay.querySelector('.q-ok').onclick = close;
}

// 联系作者（PGP 加密邮件）弹窗：从首页页脚"联系作者"点击进入
export function openContactModal() {
	const email = 'contact@vjjj.de';
	const fpLine1 = 'E7EF D99C 915D 0463 67ED';
	const fpLine2 = '5137 78BB 688C 1BB8 41E6';
	const fpFull = `${fpLine1} ${fpLine2}`;

	const copyText = async (text) => {
		if (navigator.clipboard && navigator.clipboard.writeText) {
			await navigator.clipboard.writeText(text);
			return true;
		}
		const ta = document.createElement('textarea');
		ta.value = text;
		ta.style.position = 'fixed';
		ta.style.opacity = '0';
		document.body.appendChild(ta);
		ta.select();
		const ok = document.execCommand('copy');
		document.body.removeChild(ta);
		return ok;
	};

	const flashBtn = (btn, msg) => {
		if (!btn) return;
		const orig = btn.dataset.origLabel || btn.textContent;
		btn.dataset.origLabel = orig;
		btn.textContent = msg;
		btn.classList.add('is-copied');
		clearTimeout(btn._copyTimer);
		btn._copyTimer = setTimeout(() => {
			btn.textContent = orig;
			btn.classList.remove('is-copied');
		}, 1800);
	};

	const { overlay, close } = modalShell(`
		<div class="contact-head-wrap">
			<span class="contact-badge">🔐 ${escapeHTML(t('contact.badge', '仅接受 PGP 端到端加密邮件'))}</span>
			<h1 class="q-modal-head contact-title">${escapeHTML(t('contact.title', '联系作者（仅限 PGP 加密邮件）'))}</h1>
		</div>

		<div class="contact-scroll">
			<div class="contact-card">
				<div class="contact-row">
					<div class="contact-row-main">
						<div class="contact-label">${escapeHTML(t('contact.email_label', '联系邮箱'))}</div>
						<a class="contact-email" href="mailto:${email}">${email}</a>
					</div>
					<button type="button" class="contact-mini-btn" id="contact-copy-email">${escapeHTML(t('contact.copy_email', '复制'))}</button>
				</div>
				<div class="contact-meta">${escapeHTML(t('contact.key_meta', 'RSA-4096 · Key ID 1BB841E6 · 有效期至 2028-12-14'))}</div>
				<div class="contact-fp-block">
					<div class="contact-fp-head">
						<span class="contact-label">${escapeHTML(t('contact.fp_label', 'PGP 公钥指纹（40 位核验）'))}</span>
						<button type="button" class="contact-mini-btn" id="contact-copy-fp">${escapeHTML(t('contact.copy_fp', '复制指纹'))}</button>
					</div>
					<div class="contact-fp-val"><span>${fpLine1}</span><span>${fpLine2}</span></div>
				</div>
			</div>

			<div class="contact-rules">
				<div class="contact-rules-title">⚠️ ${escapeHTML(t('contact.rule_title', '发信须知'))}</div>
				<ol class="contact-rules-list">
					<li>${escapeHTML(t('contact.rule_1', '请务必使用下方 PGP 公钥加密邮件正文后再发送，未加密的明文邮件可能会被直接忽略。'))}</li>
					<li>${escapeHTML(t('contact.rule_2', '请在邮件中附上你自己的 PGP 公钥（附件或正文），以便作者加密回信。'))}</li>
					<li>${escapeHTML(t('contact.rule_3', '邮件主题（Subject）默认不加密，请勿在标题中填写任何敏感信息。'))}</li>
				</ol>
			</div>
		</div>

		<div class="contact-actions">
			<button type="button" class="q-btn q-btn-ghost contact-key-btn" id="contact-copy-key">${escapeHTML(t('contact.copy_key', '复制完整公钥'))}</button>
			<a class="q-btn q-btn-ghost contact-dl-btn" href="/pgp.txt" download="vjjj-de-contact-pgp.asc">${escapeHTML(t('contact.download_key', '下载 pgp.txt'))}</a>
			<button type="button" class="q-ok q-btn q-btn-primary">${escapeHTML(t('quantum.explain_close', 'Got it'))}</button>
		</div>
	`, 'aegis@node: ~/contact --pgp');

	overlay.querySelector('.q-ok').onclick = close;

	const copyEmailBtn = overlay.querySelector('#contact-copy-email');
	if (copyEmailBtn) {
		copyEmailBtn.onclick = async () => {
			try {
				await copyText(email);
				flashBtn(copyEmailBtn, t('contact.copied', '已复制 ✓'));
			} catch (e) { /* ignore */ }
		};
	}

	const copyFpBtn = overlay.querySelector('#contact-copy-fp');
	if (copyFpBtn) {
		copyFpBtn.onclick = async () => {
			try {
				await copyText(fpFull);
				flashBtn(copyFpBtn, t('contact.copied', '已复制 ✓'));
			} catch (e) { /* ignore */ }
		};
	}

	const copyKeyBtn = overlay.querySelector('#contact-copy-key');
	if (copyKeyBtn) {
		copyKeyBtn.onclick = async () => {
			const orig = copyKeyBtn.dataset.origLabel || copyKeyBtn.textContent;
			copyKeyBtn.dataset.origLabel = orig;
			copyKeyBtn.textContent = t('contact.loading', '读取中...');
			try {
				const res = await fetch('/pgp.txt', { cache: 'no-cache' });
				if (!res.ok) throw new Error('HTTP ' + res.status);
				const keyText = await res.text();
				await copyText(keyText.trim());
				flashBtn(copyKeyBtn, t('contact.copied', '已复制 ✓'));
			} catch (e) {
				flashBtn(copyKeyBtn, t('contact.copy_fail', '复制失败，请直接下载'));
			}
		};
	}
}

// 关闭需显式本地授权(对应"降级只能由本地 force"铁律)。
export function openQuantumDisableModal() {
	const chat = getActiveChat();
	if (!chat || typeof chat.disableQuantum !== 'function') return;
	const { overlay, close } = modalShell(`
		<h1 class="q-modal-head">⚠️ ${t('quantum.downgrade_confirm_title', 'Disable post-quantum mode?')}</h1>
		<p class="q-body">${t('quantum.downgrade_warn', 'This lowers security to classical E2EE.')}</p>
		<div class="q-modal-actions">
			<button class="q-cancel q-btn q-btn-ghost">${t('quantum.cancel', 'Cancel')}</button>
			<button class="q-ok q-btn q-btn-danger">${t('quantum.downgrade_confirm', 'I understand, downgrade')}</button>
		</div>
	`);
	overlay.querySelector('.q-cancel').onclick = close;
	overlay.querySelector('.q-ok').onclick = () => {
		const res = chat.disableQuantum(true);
		close();
		if (res && res.ok) {
			window.addSystemMsg && window.addSystemMsg('↩ ' + t('quantum.status_classical', 'Classical E2EE'));
		} else {
			window.addSystemMsg && window.addSystemMsg(t('quantum.modal_downgrade', 'Cannot be silently downgraded.'));
		}
		refreshQuantumUI();
	};
}

// 供 room.js 在收到 onQuantumChange 时调用,推进聊天区系统消息。
export function reportQuantumChange(status) {
	if (!status) return;
	if (!status.requested) return;
	if (status.loadReason) {
		window.addSystemMsg && window.addSystemMsg(t('quantum.load_notready', 'Post-quantum module unavailable.') + ' [' + status.loadReason + ']');
	} else if (status.trulyQuantum) {
		window.addSystemMsg && window.addSystemMsg('🛡 ' + t('quantum.allready_msg', 'All members are quantum-resistant.'));
	} else if (status.kemReady && status.total === 0) {
		window.addSystemMsg && window.addSystemMsg(t('quantum.await_members', 'Quantum mode ready. Waiting for other members.'));
	} else if (status.kemReady && status.total > 0 && !status.allPq) {
		const msg = t('quantum.partial_msg', 'Quantum with {pq}/{total} peers; others not enabled.')
			.replace('{pq}', status.pq).replace('{total}', status.total);
		window.addSystemMsg && window.addSystemMsg(msg);
	}
	refreshQuantumUI();
}

// H1:带外安全码核对(TOFU)。从成员列表的 🛡 按钮进入。
export async function openSafetyModal(clientId, name) {
	const chat = getActiveChat();
	if (!chat || typeof chat.getPeerSafety !== 'function') return;
	const info = await chat.getPeerSafety(clientId);
	const safeName = escapeHTML(name || '');
	if (!info || !info.idPub) {
		const { overlay, close } = modalShell(`
			<h1 class="q-modal-head">🛡 安全码</h1>
			<p class="q-body">成员 <b>${safeName}</b> 使用旧版客户端,未提供身份签名,无法验证。双方升级到最新版后可核对安全码。</p>
			<div class="q-modal-actions"><button class="q-ok q-btn q-btn-primary">${t('quantum.explain_close', 'Got it')}</button></div>
		`);
		overlay.querySelector('.q-ok').onclick = close;
		return;
	}
	let stateLine, stateColor;
	if (info.changed) { stateLine = '⚠️ 安全码已变化!此前记录与当前不符,连接可能被中间人劫持。'; stateColor = '#b42318'; }
	else if (info.verified) { stateLine = '✅ 已验证。'; stateColor = '#1a7f37'; }
	else { stateLine = '未验证:请与对方通过电话/扫码核对下面的数字,一致后点"标记已验证"。'; stateColor = '#9a6700'; }
	const { overlay, close } = modalShell(`
		<h1 class="q-modal-head">🛡 与 ${safeName} 的安全码</h1>
		<div class="q-safety-num">${escapeHTML(info.safety)}</div>
		<p class="q-body" style="color:${stateColor};">${stateLine}</p>
		<div class="q-modal-actions">
			<button class="q-cancel q-btn q-btn-ghost">${t('quantum.cancel', 'Cancel')}</button>
			${(info.verified && !info.changed) ? '' : '<button class="q-verify q-btn q-btn-primary">' + t('identity.mark_verified', '标记已验证') + '</button>'}
		</div>
	`);
	overlay.querySelector('.q-cancel').onclick = close;
	const vb = overlay.querySelector('.q-verify');
	if (vb) vb.onclick = () => {
		chat.markPeerVerified(clientId);
		close();
		renderUserList(false);
		window.addSystemMsg && window.addSystemMsg(t('identity.verified_done', '已标记该成员身份为已验证。'));
	};
}

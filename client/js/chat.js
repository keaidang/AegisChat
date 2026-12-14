// Import necessary modules
// 导入必要的模块
import {
	createAvatarSVG
} from './util.avatar.js';
import {
	roomsData,
	activeRoomIndex
} from './room.js';
import {
	escapeHTML,
	textToHTML,
	sanitizeSVG
} from './util.string.js';
import {
	$,
	$id,
	createElement,
	on,
	off,
	addClass,
	removeClass
} from './util.dom.js';
import {
	formatFileSize,
	purgeFileTransfers
} from './util.file.js';
import {
	t
} from './util.i18n.js';

// 安全:聊天图片仅放行标准位图 data:image/...;base64,... 与本地 blob: URL,
// 拒绝外部 https://(防外链探测 IP/UA)、data:image/svg+xml(防 SVG 注入)与 javascript: 等。
function sanitizeImageSrc(src) {
	if (typeof src !== 'string') return '';
	const s = src.trim();
	if (/^data:image\/(png|jpe?g|gif|webp|bmp);base64,[A-Za-z0-9+/=\s]+$/i.test(s)) return s;
	if (/^blob:/i.test(s)) return s;
	return '';
}

function renderSafeImgTag(src) {
	const clean = sanitizeImageSrc(src);
	if (!clean) return '';
	return `<img src="${escapeHTML(clean)}" alt="image" class="bubble-img">`;
}

let msgLocalSeq = 0;
export function nextMsgLocalId() {
	return 'm_' + (++msgLocalSeq);
}

let activeImageModal = null;
export function closeImageModalIfMatching(srcSet) {
	if (!activeImageModal) return;
	if (!srcSet || srcSet.has(activeImageModal.src)) {
		activeImageModal.close();
	}
}

export function collectMessageMedia(msg, fileIds, imageSrcs) {
	if (!msg) return;
	const data = msg.text;
	if (data && typeof data === 'object') {
		if (typeof data.fileId === 'string' && data.fileId) {
			fileIds.add(data.fileId);
		}
		if (Array.isArray(data.images)) {
			for (const src of data.images) {
				const clean = sanitizeImageSrc(src);
				if (clean) imageSrcs.add(clean);
			}
		}
		if (typeof data.image === 'string') {
			const clean = sanitizeImageSrc(data.image);
			if (clean) imageSrcs.add(clean);
		}
	} else if ((msg.msgType === 'image' || msg.msgType === 'image_private') && typeof data === 'string') {
		const clean = sanitizeImageSrc(data);
		if (clean) imageSrcs.add(clean);
	}
}

export function removeSenderMessagesFromDOM(senderId) {
	const chatArea = $id('chat-area');
	if (!chatArea || !senderId) return;
	const nodes = chatArea.querySelectorAll(`[data-sender-id="${CSS.escape(String(senderId))}"]`);
	nodes.forEach(node => node.remove());
}

function formatBurnBadgeHtml(meta) {
	if (!meta || !meta.burnTtl) return '';
	const remainSec = meta.burnExpiresAt
		? Math.max(1, Math.ceil((meta.burnExpiresAt - Date.now()) / 1000))
		: meta.burnTtl;
	return `<span class="burn-badge">🔥 ${remainSec}s</span>`;
}

let burnTickTimer = null;

function tickBurnTimers() {
	const now = Date.now();
	let activeCount = 0;
	const expiredFileIds = new Set();
	const expiredImageSrcs = new Set();
	const chatArea = $id('chat-area');

	for (let rIdx = 0; rIdx < roomsData.length; rIdx++) {
		const rd = roomsData[rIdx];
		if (!rd || !Array.isArray(rd.messages)) continue;
		const isActiveRoom = (rIdx === activeRoomIndex);
		let writeIdx = 0;

		for (let i = 0; i < rd.messages.length; i++) {
			const m = rd.messages[i];
			if (m && m.burnTtl > 0 && m.burnExpiresAt) {
				const remainMs = m.burnExpiresAt - now;
				if (remainMs <= 0) {
					collectMessageMedia(m, expiredFileIds, expiredImageSrcs);
					if (isActiveRoom && chatArea && m.localId) {
						const el = chatArea.querySelector(`[data-local-id="${CSS.escape(String(m.localId))}"]`);
						if (el) el.remove();
					}
					continue;
				}
				activeCount++;
				if (isActiveRoom && chatArea && m.localId) {
					const remainSec = Math.max(1, Math.ceil(remainMs / 1000));
					const el = chatArea.querySelector(`[data-local-id="${CSS.escape(String(m.localId))}"]`);
					const badge = el ? el.querySelector('.burn-badge') : null;
					const nextLabel = `🔥 ${remainSec}s`;
					if (badge && badge.textContent !== nextLabel) {
						badge.textContent = nextLabel;
					}
				}
			}
			rd.messages[writeIdx++] = m;
		}
		if (writeIdx !== rd.messages.length) {
			rd.messages.length = writeIdx;
		}
	}

	if (expiredFileIds.size > 0) {
		purgeFileTransfers({ fileIds: expiredFileIds });
	}
	if (expiredImageSrcs.size > 0) {
		closeImageModalIfMatching(expiredImageSrcs);
	}
	if (activeCount === 0 && burnTickTimer) {
		clearInterval(burnTickTimer);
		burnTickTimer = null;
	}
}

export function ensureBurnTimer() {
	if (!burnTickTimer) {
		burnTickTimer = setInterval(tickBurnTimers, 250);
	}
}

// 接收端切回前台或切回该房间可见时，启动尚未开始倒计时的阅后即焚消息，并立即清理后台期间已到期的消息
export function activateVisibleBurnTimers() {
	if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
	if (activeRoomIndex < 0 || !roomsData[activeRoomIndex]) return;
	const rd = roomsData[activeRoomIndex];
	const now = Date.now();
	let started = false;
	for (const m of rd.messages) {
		if (m && m.burnTtl > 0 && !m.burnWaitingComplete && !m.burnExpiresAt) {
			m.burnExpiresAt = now + m.burnTtl * 1000;
			started = true;
		}
	}
	let hasActive = started;
	if (!hasActive) {
		for (const r of roomsData) {
			if (!r || !Array.isArray(r.messages)) continue;
			if (r.messages.some(m => m && m.burnTtl > 0 && m.burnExpiresAt)) {
				hasActive = true;
				break;
			}
		}
	}
	if (hasActive) {
		ensureBurnTimer();
		tickBurnTimers();
	}
}

// 文件分片传输完成后解除等待标记，发送方立即计时，接收方在可见时开始计时
export function markBurnFileReady(fileId) {
	if (!fileId) return;
	const now = Date.now();
	const pageVisible = (typeof document === 'undefined' || document.visibilityState === 'visible');
	let started = false;
	for (let rIdx = 0; rIdx < roomsData.length; rIdx++) {
		const rd = roomsData[rIdx];
		if (!rd || !Array.isArray(rd.messages)) continue;
		for (const m of rd.messages) {
			if (m && m.burnTtl > 0 && m.burnWaitingComplete && m.text && typeof m.text === 'object' && m.text.fileId === fileId) {
				m.burnWaitingComplete = false;
				if (m.type === 'me' || (rIdx === activeRoomIndex && pageVisible)) {
					m.burnExpiresAt = now + m.burnTtl * 1000;
					started = true;
				}
			}
		}
	}
	if (started) {
		ensureBurnTimer();
		tickBurnTimers();
	}
}

if (typeof document !== 'undefined') {
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') activateVisibleBurnTimers();
	});
	window.addEventListener('focus', () => {
		if (document.visibilityState === 'visible') activateVisibleBurnTimers();
	});
}

// Render the chat area
// 渲染聊天区域
export function renderChatArea() {
	const chatArea = $id('chat-area');
	if (!chatArea) return;
	if (activeRoomIndex < 0 || !roomsData[activeRoomIndex]) {
		chatArea.innerHTML = '';
		return
	}
	chatArea.innerHTML = '';
	roomsData[activeRoomIndex].messages.forEach(m => {
		if (m.type === 'me') addMsg(m.text, true, m.msgType || 'text', m.timestamp, m);
		else if (m.type === 'system') addSystemMsg(m.text, true, m.timestamp);
		else addOtherMsg(m.text, m.userName, m.avatar, true, m.msgType || 'text', m.timestamp, m)
	});
	activateVisibleBurnTimers();
}

// Add a message to the chat area
// 添加消息到聊天区域
export function addMsg(text, isHistory = false, msgType = 'text', timestamp = null, meta = null) {
	let ts = isHistory ? timestamp : (timestamp || Date.now());
	if (!ts) return;
	let record = meta;
	let shouldRenderDom = true;
	if (!isHistory) {
		const targetRd = (meta && meta.targetRoom) || (activeRoomIndex >= 0 ? roomsData[activeRoomIndex] : null);
		if (!targetRd) return;
		shouldRenderDom = !!(activeRoomIndex >= 0 && roomsData[activeRoomIndex] === targetRd);
		const burnTtl = (meta && Number.isInteger(meta.burnTtl) && meta.burnTtl >= 1 && meta.burnTtl <= 10) ? meta.burnTtl : 0;
		const burnWaitingComplete = !!(burnTtl > 0 && meta && meta.burnWaitingComplete);
		record = {
			localId: (meta && meta.localId) || nextMsgLocalId(),
			type: 'me',
			text,
			msgType,
			timestamp: ts,
			burnTtl,
			burnWaitingComplete,
			burnExpiresAt: (burnTtl > 0 && !burnWaitingComplete) ? (Date.now() + burnTtl * 1000) : null
		};
		targetRd.messages.push(record);
		if (record.burnExpiresAt) {
			ensureBurnTimer();
		}
	}
	if (!shouldRenderDom) return;
	const chatArea = $id('chat-area');
	if (!chatArea) return;
	let className = 'bubble me' + (msgType.includes('_private') ? ' private-message' : '');
	const date = new Date(ts);
	const time = date.getHours().toString().padStart(2, '0') + ':' + date.getMinutes().toString().padStart(2, '0');	let contentHtml = '';	if (msgType === 'image' || msgType === 'image_private') {
		// Handle image messages (can contain both text and images)
		if (typeof text === 'object' && text.images && Array.isArray(text.images)) {
			// New multi-image format: {text: "", images: ["data:image...", "data:image..."]}
			const messageText = text.text ? textToHTML(text.text) : '';
			const imageElements = text.images.map(imgData => renderSafeImgTag(imgData)).join('');
					if (messageText && imageElements) {
				// Mixed content: text + images
				contentHtml = `<div class="mixed-content">
					<div class="message-text">${messageText}</div>
					${imageElements}
				</div>`;
			} else if (imageElements) {
				// Images only
				contentHtml = imageElements;
			} else {
				// Fallback to text only
				contentHtml = messageText;
			}
		} else if (typeof text === 'object' && text.image) {
			// Legacy single image format: {text: "", image: "data:image..."}
			const imgTag = renderSafeImgTag(text.image);
			const messageText = text.text ? textToHTML(text.text) : '';
			
			if (messageText && imgTag) {
				// Mixed content: text + image
				contentHtml = `<div class="mixed-content">
					<div class="message-text">${messageText}</div>
					${imgTag}
				</div>`;
			} else if (imgTag) {
				// Image only
				contentHtml = imgTag;
			} else {
				contentHtml = messageText;
			}
		} else {
			// Legacy format: plain image data URL
			contentHtml = renderSafeImgTag(text);
		}
	} else if (msgType === 'file' || msgType === 'file_private') {
		// Handle file messages
		contentHtml = renderFileMessage(text, true);
		// Add file-bubble class for special timestamp positioning
		className += ' file-bubble';
	} else {
		contentHtml = textToHTML(text)
	}
	const attrs = { class: className, 'data-sender-id': 'me' };
	if (record && record.localId) attrs['data-local-id'] = String(record.localId);
	const burnBadge = formatBurnBadgeHtml(record);
	const div = createElement('div', attrs, `<span class="bubble-content">${contentHtml}</span><span class="bubble-meta">${time}</span>${burnBadge}`);
	chatArea.appendChild(div);
	chatArea.scrollTop = chatArea.scrollHeight;
	requestAnimationFrame(() => { chatArea.scrollTop = chatArea.scrollHeight; })
}

// Add a message from another user to the chat area
// 添加来自其他用户的消息到聊天区域
export function addOtherMsg(msg, userName = '', avatar = '', isHistory = false, msgType = 'text', timestamp = null, meta = null) {
	if (!userName && activeRoomIndex >= 0) {
		const rd = roomsData[activeRoomIndex];
		// 优先使用文件消息自带的 userName 字段
		if (msg && msg.userName) {
			userName = msg.userName;
		} else if (rd && msg && msg.clientId && rd.userMap[msg.clientId]) {
			userName = rd.userMap[msg.clientId].userName || rd.userMap[msg.clientId].username || rd.userMap[msg.clientId].name || t('ui.anonymous', 'Anonymous')
		}
	}
	userName = userName || t('ui.anonymous', 'Anonymous');
	let ts = isHistory ? timestamp : (timestamp || Date.now());
	if (!ts) return;
	const chatArea = $id('chat-area');
	if (!chatArea) return;
	const wrapAttrs = { class: 'bubble-other-wrap' };
	if (meta && meta.localId) wrapAttrs['data-local-id'] = String(meta.localId);
	if (meta && meta.senderId) wrapAttrs['data-sender-id'] = String(meta.senderId);
	const bubbleWrap = createElement('div', wrapAttrs);	let contentHtml = '';	if (msgType === 'image' || msgType === 'image_private') {
		// Handle image messages (can contain both text and images)
		if (typeof msg === 'object' && msg.images && Array.isArray(msg.images)) {
			// New multi-image format: {text: "", images: ["data:image...", "data:image..."]}
			const messageText = msg.text ? textToHTML(msg.text) : '';
			const imageElements = msg.images.map(imgData => renderSafeImgTag(imgData)).join('');
					if (messageText && imageElements) {
				// Mixed content: text + images
				contentHtml = `<div class="mixed-content">
					<div class="message-text">${messageText}</div>
					${imageElements}
				</div>`;
			} else if (imageElements) {
				// Images only
				contentHtml = imageElements;
			} else {
				// Fallback to text only
				contentHtml = messageText;
			}
		} else if (typeof msg === 'object' && msg.image) {
			// Legacy single image format: {text: "", image: "data:image..."}
			const imgTag = renderSafeImgTag(msg.image);
			const messageText = msg.text ? textToHTML(msg.text) : '';
			
			if (messageText && imgTag) {
				// Mixed content: text + image
				contentHtml = `<div class="mixed-content">
					<div class="message-text">${messageText}</div>
					${imgTag}
				</div>`;
			} else if (imgTag) {
				// Image only
				contentHtml = imgTag;
			} else {
				contentHtml = messageText;
			}
		} else {
			// Legacy format: plain image data URL
			contentHtml = renderSafeImgTag(msg);
		}
	} else if (msgType === 'file' || msgType === 'file_private') {
		// Handle file messages
		contentHtml = renderFileMessage(msg, false);	} else {
		contentHtml = textToHTML(msg)
	}
	const safeUserName = escapeHTML(userName);
	const date = new Date(ts);
	const time = date.getHours().toString().padStart(2, '0') + ':' + date.getMinutes().toString().padStart(2, '0');
	let bubbleClasses = 'bubble other';
	if (msgType && msgType.includes('_private')) {
		bubbleClasses += ' private-message'
	}
	if (msgType === 'file' || msgType === 'file_private') {
		bubbleClasses += ' file-bubble';
	}
	const burnBadge = formatBurnBadgeHtml(meta);
	bubbleWrap.innerHTML = `<span class="avatar"></span><div class="bubble-other-main"><div class="${bubbleClasses}"><div class="bubble-other-name">${safeUserName}</div><span class="bubble-content">${contentHtml}</span><span class="bubble-meta">${time}</span>${burnBadge}</div></div>`;
	const svg = createAvatarSVG(userName);
	const avatarEl = $('.avatar', bubbleWrap);
	if (avatarEl) {
		avatarEl.innerHTML = sanitizeSVG(svg)
	}
	chatArea.appendChild(bubbleWrap);
	chatArea.scrollTop = chatArea.scrollHeight;
	requestAnimationFrame(() => { chatArea.scrollTop = chatArea.scrollHeight; })
}

// Add a system message to the chat area
// 添加系统消息到聊天区域
export function addSystemMsg(text, isHistory = false, timestamp = null) {
	if (!isHistory && activeRoomIndex >= 0) {
		const ts = timestamp || Date.now();
		roomsData[activeRoomIndex].messages.push({
			type: 'system',
			text,
			timestamp: ts
		})
	}
	const chatArea = $id('chat-area');
	if (!chatArea) return;
	const safeText = textToHTML(text);
	const div = createElement('div', {
		class: 'bubble system'
	}, `<span class="bubble-content">${safeText}</span>`);
	chatArea.appendChild(div);
	chatArea.scrollTop = chatArea.scrollHeight;
	requestAnimationFrame(() => { chatArea.scrollTop = chatArea.scrollHeight; })
}

// Update the style of the chat input area
// 更新聊天输入区域的样式
export function updateChatInputStyle() {
	const rd = roomsData[activeRoomIndex];
	const chatInputArea = $('.chat-input-area');
	const placeholder = $('.input-field-placeholder');
	const inputMessageInput = $('.input-message-input');
	if (!chatInputArea || !placeholder || !inputMessageInput) return;	if (rd && rd.privateChatTargetId) {
		addClass(chatInputArea, 'private-mode');
		addClass(inputMessageInput, 'private-mode');
		placeholder.textContent = `${t('ui.private_message_to', 'Private Message to')} ${rd.privateChatTargetName}`
	} else {
		removeClass(chatInputArea, 'private-mode');
		removeClass(inputMessageInput, 'private-mode');
		const ttl = (rd && rd.burnTtl > 0) ? rd.burnTtl : 0;
		placeholder.textContent = ttl > 0
			? t('burn.placeholder_active', '🔥 {sec}s 阅后即焚 · 输入消息').replace('{sec}', String(ttl))
			: t('burn.placeholder_hint', '输入消息 · 长按发送设倒计时');
	}
	const html = inputMessageInput.innerHTML.replace(/<br\s*\/?>(\s*)?/gi, '').replace(/&nbsp;/g, '').replace(/\u200B/g, '').trim();
	placeholder.style.opacity = (html === '') ? '1' : '0'
}

// Setup image preview functionality
// 设置图片预览功能
export function setupImagePreview() {
	on($id('chat-area'), 'click', function(e) {
		const target = e.target;
		if (target.tagName === 'IMG' && target.closest('.bubble-content')) {
			showImageModal(target.src)
		}
		// 安全:Phase3-3 文件下载按钮改事件委托(原来是内联 onclick=,会迫使 CSP 保留 'unsafe-inline')
		const dlBtn = target && target.closest ? target.closest('.file-download-btn') : null;
		if (dlBtn) {
			const wrap = dlBtn.closest('.file-message');
			const fid = wrap && wrap.dataset ? wrap.dataset.fileId : null;
			if (fid && typeof window.downloadFile === 'function') {
				window.downloadFile(fid)
			}
		}
	})
}

// Show the image modal
// 显示图片模态框
export function showImageModal(src) {
	// 安全:P0-5 与聊天区一致,仅放行标准位图 data:image/...;base64,... 与本地 blob: URL,拒绝外链与 SVG
	const cleanSrc = sanitizeImageSrc(src);
	if (!cleanSrc) {
		return;
	}
	const modal = createElement('div', {
		class: 'img-modal-bg'
	}, `<div class="img-modal-blur"></div><div class="img-modal-content img-modal-content-overflow"><img class="img-modal-img" alt=""/><span class="img-modal-close">&times;</span></div>`);
	modal.querySelector('img.img-modal-img').src = cleanSrc;
	document.body.appendChild(modal);
	let closed = false;
	const closeModal = () => {
		if (closed) return;
		closed = true;
		if (activeImageModal && activeImageModal.close === closeModal) {
			activeImageModal = null;
		}
		cleanup();
		modal.remove();
	};
	if (activeImageModal) {
		activeImageModal.close();
	}
	activeImageModal = { src: cleanSrc, close: closeModal };
	on($('.img-modal-close', modal), 'click', closeModal);
	on(modal, 'click', (e) => {
		if (e.target === modal) closeModal()
	});
	const img = $('img', modal);
	let scale = 1;
	let isDragging = false;
	let lastX = 0,
		lastY = 0;
	let offsetX = 0,
		offsetY = 0;
	img.ondragstart = function(e) {
		e.preventDefault()
	};
	on(img, 'wheel', function(ev) {
		ev.preventDefault();
		const prevScale = scale;
		scale += ev.deltaY < 0 ? 0.1 : -0.1;
		scale = Math.max(0.2, Math.min(5, scale));
		if (scale === 1) {
			offsetX = 0;
			offsetY = 0
		}
		updateTransform()
	});

	function updateTransform() {
		img.style.transform = `translate(${offsetX}px,${offsetY}px)scale(${scale})`;
		img.style.cursor = scale > 1 ? (isDragging ? 'grabbing' : 'grab') : 'zoom-in'
	}
	on(img, 'mousedown', function(ev) {
		if (scale <= 1) return;
		isDragging = true;
		lastX = ev.clientX;
		lastY = ev.clientY;
		img.style.cursor = 'grabbing';
		document.body.style.userSelect = 'none'
	});

	function onMouseMove(ev) {
		if (!isDragging) return;
		offsetX += ev.clientX - lastX;
		offsetY += ev.clientY - lastY;
		lastX = ev.clientX;
		lastY = ev.clientY;
		updateTransform()
	}

	function onMouseUp() {
		if (isDragging) {
			isDragging = false;
			img.style.cursor = 'grab';
			document.body.style.userSelect = ''
		}
	}
	on(window, 'mousemove', onMouseMove);
	on(window, 'mouseup', onMouseUp);
	on(img, 'dblclick', function() {
		scale = 1;
		offsetX = 0;
		offsetY = 0;
		updateTransform()
	});
	const cleanup = () => {
		off(window, 'mousemove', onMouseMove);
		off(window, 'mouseup', onMouseUp);
		document.body.style.userSelect = ''
	};
	updateTransform()
}

// Render file message content
// 渲染文件消息内容
function renderFileMessage(fileData, isSender) {
	const {
		fileId,
		fileName,
		originalSize,
		totalVolumes,
		fileCount,
		isArchive
	} = fileData;
	
	// For archive files, show file count and total size
	let displayName, displayMeta;
	if (isArchive && fileCount) {
		// 使用 i18n，保持原格式
		displayName = `${fileCount}${t('file.files', ' files')}`;
		displayMeta = `${t('file.total', 'Total')}: ${formatFileSize(originalSize)}`;
	} else {
		displayName = fileName;
		displayMeta = formatFileSize(originalSize);
	}
	
	const safeDisplayName = escapeHTML(displayName);
	// fileId comes from the sender: escape it, and never put it inside inline script (#29)
	const safeFileId = escapeHTML(fileId);

	// Check actual file transfer status
	const transfer = window.fileTransfers ? window.fileTransfers.get(fileId) : null;
	let statusText = '';
	let progressWidth = '0%';
	let downloadBtnStyle = 'display: none;';
	let showProgress = false;
	
	if (transfer) {
		if (transfer.status === 'sending') {
			const progress = (transfer.sentVolumes / transfer.totalVolumes) * 100;
			progressWidth = `${progress}%`;
			statusText = `Sending ${transfer.sentVolumes}/${transfer.totalVolumes}`;
			showProgress = true;
		} else if (transfer.status === 'receiving') {
			const progress = (transfer.receivedVolumes.size / transfer.totalVolumes) * 100;
			progressWidth = `${progress}%`;
			statusText = `Receiving ${transfer.receivedVolumes.size}/${transfer.totalVolumes}`;
			showProgress = true;
		} else if (transfer.status === 'completed') {
			// 完成时不显示任何状态，只显示下载按钮
			downloadBtnStyle = isSender ? 'display: none;' : 'display: flex;';
		}	} else if (isSender) {
		// 发送方历史消息，不显示状态和下载按钮
		downloadBtnStyle = 'display: none;';
	} else {
		// 传输记录已释放或不存在时不显示失效的下载按钮
		downloadBtnStyle = 'display: none;';
	}
	// Different icon for archives vs single files
	const fileIcon = isArchive ? '📦' : '📄';

	return `
		<div class="file-message" data-file-id="${safeFileId}">
			<div class="file-main-content">
				<div class="file-info">
					<div class="file-icon">${fileIcon}</div>
					<div class="file-details">
						<div class="file-name" title="${safeDisplayName}">${safeDisplayName}</div>
						<div class="file-meta">${displayMeta}</div>
					</div>
				</div>
				<button class="file-download-btn show" style="${downloadBtnStyle}">
					<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><g stroke-width="0"></g><g stroke-linecap="round" stroke-linejoin="round"></g><g> <path fill-rule="evenodd" clip-rule="evenodd" d="M8 10C8 7.79086 9.79086 6 12 6C14.2091 6 16 7.79086 16 10V11H17C18.933 11 20.5 12.567 20.5 14.5C20.5 16.433 18.933 18 17 18H16.9C16.3477 18 15.9 18.4477 15.9 19C15.9 19.5523 16.3477 20 16.9 20H17C20.0376 20 22.5 17.5376 22.5 14.5C22.5 11.7793 20.5245 9.51997 17.9296 9.07824C17.4862 6.20213 15.0003 4 12 4C8.99974 4 6.51381 6.20213 6.07036 9.07824C3.47551 9.51997 1.5 11.7793 1.5 14.5C1.5 17.5376 3.96243 20 7 20H7.1C7.65228 20 8.1 19.5523 8.1 19C8.1 18.4477 7.65228 18 7.1 18H7C5.067 18 3.5 16.433 3.5 14.5C3.5 12.567 5.067 11 7 11H8V10ZM13 11C13 10.4477 12.5523 10 12 10C11.4477 10 11 10.4477 11 11V16.5858L9.70711 15.2929C9.31658 14.9024 8.68342 14.9024 8.29289 15.2929C7.90237 15.6834 7.90237 16.3166 8.29289 16.7071L11.2929 19.7071C11.6834 20.0976 12.3166 20.0976 12.7071 19.7071L15.7071 16.7071C16.0976 16.3166 16.0976 15.6834 15.7071 15.2929C15.3166 14.9024 14.6834 14.9024 14.2929 15.2929L13 16.5858V11Z" fill="currentColor"></path> </g></svg>
				</button>
			</div>
			${showProgress ? `<div class="file-progress-container">
				<div class="file-progress-bar">
					<div class="file-progress" style="width: ${progressWidth}"></div>
				</div>
				<div class="file-status">${statusText}</div>
			</div>` : ''}
		</div>
	`;
}

// Automatically adjust the height of the input area
// 自动调整输入区域的高度
export function autoGrowInput() {
	const input = $('.input-message-input');
	if (!input) return;
	input.style.height = 'auto';
	input.style.height = input.scrollHeight + 'px'
}

// Handle pasting text as plain text
// 处理粘贴为纯文本
function handlePasteAsPlainText(element) {
	if (!element) return;
	on(element, 'paste', function(e) {
		e.preventDefault();
		let text = '';
		if (e.clipboardData || window.clipboardData) {
			text = (e.clipboardData || window.clipboardData).getData('text/plain')
		}
		if (document.queryCommandSupported('insertText')) {
			document.execCommand('insertText', false, text)
		} else {
			const selection = window.getSelection();
			if (selection.rangeCount) {
				const range = selection.getRangeAt(0);
				range.deleteContents();
				const textNode = document.createTextNode(text);
				range.insertNode(textNode);
				range.setStartAfter(textNode);
				range.setEndAfter(textNode);
				selection.removeAllRanges();
				selection.addRange(range)
			}
		}
	})
}

// Setup input placeholder functionality
// 设置输入框占位符功能
export function setupInputPlaceholder() {
	const input = $('.input-message-input');
	const placeholder = $('.input-field-placeholder');
	if (!input || !placeholder) return;

	function checkEmpty() {
		const html = input.innerHTML.replace(/<br\s*\/?>(\s*)?/gi, '').replace(/&nbsp;/g, '').replace(/\u200B/g, '').trim();
		if (html === '') {
			placeholder.style.opacity = '1'
		} else {
			placeholder.style.opacity = '0'
		}
		autoGrowInput()
	}
	on(input, 'input', checkEmpty);
	on(input, 'blur', checkEmpty);
	on(input, 'focus', checkEmpty);
	handlePasteAsPlainText(input);
	checkEmpty();
	autoGrowInput();
	updateChatInputStyle()
}
// Import DOM helpers
// 导入 DOM 辅助函数
import {
	$,
	on
} from './util.dom.js';
// Add emoji picker styles to document
// 向文档添加 emoji 选择器样式
const addEmojiPickerStyles = () => {
	if (document.querySelector('#emoji-picker-styles')) return;
	const style = document.createElement('style');
	style.id = 'emoji-picker-styles';
	style.textContent = `emoji-picker{--background:var(--nc-surface,#222023);--border-color:var(--nc-border,rgba(255,255,255,0.14));--border-radius:10px;--border-size:1px;--indicator-color:var(--nc-accent,#e95420);--indicator-height:2px;--input-border-color:var(--nc-border,rgba(255,255,255,0.14));--input-border-radius:6px;--input-font-color:var(--nc-text,#f5f5f5);--input-placeholder-color:var(--nc-text-faint,#8c7f89);--input-line-height:1.4;--outline-color:var(--nc-accent,#e95420);--button-hover-background:var(--nc-surface-hover,#332934);--button-active-background:var(--nc-room-active,rgba(233,84,32,0.2));--category-font-color:var(--nc-text-muted,#c8bfc6);--skintone-border-radius:6px;--emoji-padding:0.4rem;--category-emoji-size:1.2rem;--font-family:var(--nc-font-mono,monospace);position:absolute;bottom:56px;left:0;max-width:calc(100vw - 24px);z-index:30;border-radius:10px;overflow:hidden;box-shadow:var(--nc-term-shadow,0 16px 40px rgba(0,0,0,0.5));display:none;opacity:0;transform:translateY(-8px) scale(0.97);transition:opacity 0.2s ease,transform 0.2s ease}emoji-picker.show{opacity:1;transform:translateY(0) scale(1)}`;
	document.head.appendChild(style)
};
// Setup emoji picker for chat input
// 为聊天输入框设置 emoji 选择器
export function setupEmojiPicker({
	btnSelector = '.chat-emoji-btn',
	inputSelector = '.input-message-input'
} = {}) {
	const btn = $(btnSelector);
	const input = $(inputSelector);
	if (!btn || !input) return;
	try {
		addEmojiPickerStyles();
		const oldPicker = $('emoji-picker', btn.parentNode);
		if (oldPicker) oldPicker.remove();
		btn.parentNode.style.position = 'relative';

		let picker = null;
		let loadingPromise = null;
		let isOpen = false;
		let hideTimer = null;

		async function ensurePicker() {
			if (picker) return picker;
			if (!loadingPromise) {
				loadingPromise = (async () => {
					const [{ default: dataUrl }] = await Promise.all([
						import('emoji-picker-element-data/en/emojibase/data.json?url'),
						import('emoji-picker-element')
					]);
					const el = document.createElement('emoji-picker');
					el.dataSource = dataUrl;
					el.style.display = 'none';
					btn.parentNode.appendChild(el);
					el.addEventListener('emoji-click', event => {
						insertEmoji(input, event.detail.unicode);
						hidePickerWithAnimation();
					});
					picker = el;
					return el;
				})().catch((err) => {
					loadingPromise = null;
					throw err;
				});
			}
			return loadingPromise;
		}

		function showPickerWithAnimation() {
			if (!picker) return;
			if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
			isOpen = true;
			picker.style.display = 'block';
			// 强制触发重绘，然后添加打开动画
			picker.offsetHeight; // 强制重绘
			picker.classList.add('show');
		}
		
		function hidePickerWithAnimation() {
			if (!picker || !isOpen) return;
			isOpen = false;
			picker.classList.remove('show');
			if (hideTimer) clearTimeout(hideTimer);
			hideTimer = setTimeout(() => {
				if (!isOpen && picker) picker.style.display = 'none';
			}, 300);
		}
		
		// Button click toggles picker (lazy-loads emoji-picker-element + local data on first click)
		// 按钮点击切换选择器显示（首次点击时才惰性加载组件与本地表情数据，首屏零开销且零外连）
		on(btn, 'click', async (ev) => {
			ev.stopPropagation();
			if (isOpen) {
				hidePickerWithAnimation();
				return;
			}
			try {
				await ensurePicker();
				showPickerWithAnimation();
			} catch (err) {
				console.error('Failed to load emoji picker:', err);
			}
		});
		// Hide picker when clicking outside
		// 点击外部隐藏选择器
		on(document, 'click', (ev) => {
			if (picker && !picker.contains(ev.target) && ev.target !== btn) {
				hidePickerWithAnimation();
			}
		});
	} catch (error) {
		console.error('Failed to initialize emoji picker:', error)
	}
}
// Insert emoji into input at cursor
// 在光标处插入 emoji 到输入框
function insertEmoji(input, emoji) {
	input.focus();
	if (document.getSelection && window.getSelection) {
		let sel = window.getSelection();
		if (!sel.rangeCount) return;
		let range = sel.getRangeAt(0);
		range.deleteContents();
		range.insertNode(document.createTextNode(emoji));
		range.collapse(false);
		sel.removeAllRanges();
		sel.addRange(range)
	} else {
		input.innerText += emoji
	}
	input.dispatchEvent(new Event('input'))
}
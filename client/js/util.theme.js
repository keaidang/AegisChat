// Theme utility functions — Terminal Color Schemes
// 主题工具函数 — 终端配色方案

export const THEMES = [
	{
		id: 'ubuntu',
		name: 'Ubuntu',
		bg: '#2c001e',
		bar: '#231b22',
		accent: '#e95420',
		prompt: '#8ae234'
	},
	{
		id: 'tokyo',
		name: 'Tokyo',
		bg: '#1a1b26',
		bar: '#16161e',
		accent: '#7aa2f7',
		prompt: '#9ece6a'
	},
	{
		id: 'nord',
		name: 'Nord',
		bg: '#2e3440',
		bar: '#272c36',
		accent: '#88c0d0',
		prompt: '#a3be8c'
	},
	{
		id: 'matrix',
		name: 'Matrix',
		bg: '#0d120f',
		bar: '#121814',
		accent: '#2ea043',
		prompt: '#3fb950'
	},
	{
		id: 'slate',
		name: 'Yaru',
		bg: '#1c1c1f',
		bar: '#252529',
		accent: '#f1f2f4',
		prompt: '#4ade80'
	}
];

// Get current theme from settings
// 从设置中获取当前主题
export function getCurrentTheme() {
	try {
		const settings = JSON.parse(localStorage.getItem('settings') || '{}');
		const found = THEMES.find(theme => theme.id === settings.theme);
		if (!found) {
			settings.theme = 'ubuntu';
			localStorage.setItem('settings', JSON.stringify(settings));
			return THEMES[0];
		}
		return found;
	} catch {
		return THEMES[0];
	}
}

// Apply theme to the document
// 应用终端配色方案到文档
export function applyTheme(themeId) {
	const theme = THEMES.find(t => t.id === themeId) || THEMES[0];
	document.documentElement.setAttribute('data-term-theme', theme.id);
	const mainElement = document.querySelector('.main');
	if (mainElement) {
		mainElement.style.backgroundImage = '';
		mainElement.style.background = '';
	}
	return true;
}

// Initialize theme on page load
// 页面加载时初始化主题
export function initTheme() {
	initColorScheme();
	const currentTheme = getCurrentTheme();
	applyTheme(currentTheme.id);
}

// Get theme by ID
// 根据ID获取主题
export function getThemeById(themeId) {
	return THEMES.find(theme => theme.id === themeId);
}

// Get all available themes
// 获取所有可用主题
export function getAllThemes() {
	return THEMES;
}

// ============================================================================
// 白天 / 暗夜 配色方案(独立于终端配色主题)
// 通过 <html data-color-scheme="light|dark"> 控制;不设属性=跟随系统(prefers-color-scheme)。
// ============================================================================
const COLOR_SCHEME_KEY = 'aegis_color_scheme';

export function getColorScheme() {
	try {
		return localStorage.getItem(COLOR_SCHEME_KEY) || 'auto';
	} catch (e) {
		return 'auto';
	}
}

// 当前"实际生效"的配色(light/dark),auto 时按系统判定
export function effectiveColorScheme() {
	const s = getColorScheme();
	if (s === 'light' || s === 'dark') return s;
	try {
		return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
	} catch (e) {
		return 'light';
	}
}

export function applyColorScheme(scheme) {
	const root = document.documentElement;
	if (scheme === 'auto') {
		root.removeAttribute('data-color-scheme');
	} else {
		root.setAttribute('data-color-scheme', scheme);
	}
	try {
		localStorage.setItem(COLOR_SCHEME_KEY, scheme);
	} catch (e) {
		/* ignore */
	}
	return scheme;
}

// 在 light <-> dark 间切换(基于当前生效值),返回新值
export function toggleColorScheme() {
	const next = (effectiveColorScheme() === 'dark') ? 'light' : 'dark';
	applyColorScheme(next);
	try {
		window.dispatchEvent(new CustomEvent('colorSchemeChange', { detail: { scheme: next } }));
	} catch (e) {
		/* ignore */
	}
	return next;
}

let colorSchemeMediaBound = false;

// 页面加载时应用配色（auto 时同步当前系统浅/暗色到 data-color-scheme，确保首屏即命中全部浅色规则）
export function initColorScheme() {
	document.documentElement.setAttribute('data-color-scheme', effectiveColorScheme());
	if (!colorSchemeMediaBound && window.matchMedia) {
		colorSchemeMediaBound = true;
		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		const onOsChange = () => {
			if (getColorScheme() === 'auto') {
				const next = mq.matches ? 'dark' : 'light';
				document.documentElement.setAttribute('data-color-scheme', next);
				try {
					window.dispatchEvent(new CustomEvent('colorSchemeChange', { detail: { scheme: next } }));
				} catch (e) { /* ignore */ }
			}
		};
		if (typeof mq.addEventListener === 'function') {
			mq.addEventListener('change', onOsChange);
		} else if (typeof mq.addListener === 'function') {
			mq.addListener(onOsChange);
		}
	}
}

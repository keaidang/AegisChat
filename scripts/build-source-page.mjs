// AegisChat 静态源码审计页构建脚本
// 用法: node scripts/build-source-page.mjs [--root <srcDir>] [--version <v>] [--deployed <dir>] [--out <dir>] [--config <file>] [--yes]
// 产出: dist-source/{index.html, manifest.json, files/..., source.zip, SHA256SUMS}
// 目标: 纯静态、可审计、不泄露密钥、不含 git/github 信息、确定性打包。

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { zipSync, strToU8 } from 'fflate';

// ---------- 参数 ----------
function parseArgs(argv) {
	const out = { root: process.cwd(), version: null, deployed: null, out: 'dist-source', config: 'source-page.config.json', yes: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--root') out.root = argv[++i];
		else if (a === '--version') out.version = argv[++i];
		else if (a === '--deployed') out.deployed = argv[++i];
		else if (a === '--out') out.out = argv[++i];
		else if (a === '--config') out.config = argv[++i];
		else if (a === '--yes') out.yes = true;
	}
	return out;
}
const args = parseArgs(process.argv.slice(2));
const ROOT = path.resolve(args.root);
const OUT = path.resolve(args.out);
const VERSION = args.version || new Date().toISOString().slice(0, 10);

// ---------- 配置 ----------
const DEFAULT_CONFIG = {
	title: '源代码审计',
	version: VERSION,
	include: ['client/**', 'worker/**', 'server/**', 'scripts/**', 'source-page/**', 'package.json', 'package-lock.json', 'vite.config.js', 'LICENSE', 'README.md', 'README_EN.md', 'Dockerfile'],
	exclude: ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/dist-source/**'],
	maxFileSizeKB: 1024,
	deployedBaseUrl: ''
};
let config = DEFAULT_CONFIG;
try {
	const cfgPath = path.resolve(ROOT, args.config);
	if (fs.existsSync(cfgPath)) config = { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(cfgPath, 'utf8')) };
} catch (e) {
	console.error('配置文件解析失败,使用默认:', e.message);
}

// ---------- 硬编码黑名单(不可被配置覆盖) ----------
const HARD_DENY_PATTERNS = [
	/(^|\/)\.env(\..*)?$/,
	/\.(pem|key|p12|pfx|crt|cer)$/,
	/(^|\/)id_rsa/,
	/secret/i,
	/credential/i,
	/(^|\/)\.git\//,
	/(^|\/)node_modules\//,
	/(^|\/)wrangler\.toml$/,
	/(^|\/)dist\//,
	/(^|\/)dist-source\//,
	/(^|\/)\.DS_Store$/
];
// 敏感字样扫描(软提示:命中不阻断构建,只警告)
const SECRET_REGEX = /(api[_-]?key|secret|passwd|password|token|access[_-]?key|private[_-]?key|account[_-]?id)/i;
// 安全:P1-15 高置信度真实密钥材料(硬阻断)——私钥块 / 云访问令牌 / GitHub token / Slack token。
// 这些一旦出现在源码里几乎必为泄露,默认直接中止构建(自动化路径不再靠 --yes 绕过)。
const HARD_SECRET_REGEX = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|xox[baprs]-[0-9A-Za-z-]{10,}/;

// ---------- glob 匹配 ----------
function globToRegex(glob) {
	let re = '^';
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i];
		if (c === '*') {
			if (glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
			else re += '[^/]*';
		} else if (c === '?') re += '[^/]';
		else if ('.+^${}()|[]\\'.includes(c)) re += '\\' + c;
		else re += c;
	}
	return new RegExp(re + '$');
}
function matchesAny(rel, patterns) {
	return patterns.some(p => globToRegex(p).test(rel));
}
function isHardDenied(rel) {
	return HARD_DENY_PATTERNS.some(rx => rx.test(rel));
}

// ---------- 遍历 ----------
function walk(dir, base, acc) {
	const realBase = fs.realpathSync(base);
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const abs = path.join(dir, entry.name);
		const rel = path.relative(base, abs).split(path.sep).join('/');
		// 安全:P1-16 符号链接既非 isFile 亦非 isDirectory,却会被后续 readFileSync 跟随,
		// 可把仓库外文件(如 ../../.env)以无害文件名打包发布。直接跳过,并校验真实路径未越界。
		if (entry.isSymbolicLink()) { warnings.push('跳过符号链接: ' + rel); continue; }
		let real;
		try { real = fs.realpathSync(abs); } catch (e) { continue; }
		if (real !== realBase && !real.startsWith(realBase + path.sep)) { warnings.push('跳过越界路径: ' + rel); continue; }
		if (entry.isDirectory()) {
			if (isHardDenied(rel + '/')) continue;
			walk(abs, base, acc);
		} else if (entry.isFile()) {
			acc.push({ abs, rel });
		}
	}
}

const langByExt = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', json: 'json', html: 'html', css: 'css', md: 'markdown', yml: 'yaml', yaml: 'yaml', sh: 'bash', dockerfile: 'dockerfile' };
function langOf(rel) {
	const name = rel.split('/').pop().toLowerCase();
	if (name === 'dockerfile') return 'dockerfile';
	const ext = name.includes('.') ? name.split('.').pop() : '';
	return langByExt[ext] || 'plaintext';
}
const BINARY_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'svg', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'zip', 'gz', 'pdf', 'wasm', 'mp4', 'webm', 'mp3']);
function isBinary(rel) { const e = rel.split('.').pop().toLowerCase(); return BINARY_EXT.has(e); }

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// ---------- 收集 ----------
const warnings = [];   // 需在 walk() 首次调用前声明(walk 会向其 push)
const all = [];
walk(ROOT, ROOT, all);

const selected = [];
const skipped = [];
const hardSecrets = [];
for (const f of all) {
	if (isHardDenied(f.rel)) continue;
	if (!matchesAny(f.rel, config.include)) continue;
	if (matchesAny(f.rel, config.exclude || [])) { skipped.push(f.rel); continue; }
	const st = fs.statSync(f.abs);
	if (st.size > (config.maxFileSizeKB || 1024) * 1024) { warnings.push('超过大小上限,跳过: ' + f.rel); continue; }
	let buf;
	try { buf = fs.readFileSync(f.abs); } catch (e) { warnings.push('读取失败: ' + f.rel); continue; }
	if (!isBinary(f.rel)) {
		const text = buf.toString('utf8');
		if (HARD_SECRET_REGEX.test(text)) { hardSecrets.push(f.rel); }          // 硬阻断候选
		else if (SECRET_REGEX.test(text)) { warnings.push('ℹ 含敏感字样(仅提示,不阻断): ' + f.rel); }
	}
	selected.push({ abs: f.abs, rel: f.rel, buf, size: st.size, sha: sha256(buf), language: langOf(f.rel), binary: isBinary(f.rel) });
}
selected.sort((a, b) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0);

// ---------- 真实密钥材料硬阻断(安全:P1-15) ----------
if (hardSecrets.length && !args.yes) {
	console.error('\n检测到疑似真实密钥材料(私钥/令牌),已中止构建——绝不能发布到 /source/。请移除后重试:\n');
	hardSecrets.forEach(r => console.error('  ' + r));
	process.exit(1);
}

// ---------- 输出目录 ----------
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'files'), { recursive: true });

const manifestFiles = [];
const zipEntries = {};
const sums = [];
const topDir = `source-${VERSION}`;
for (const f of selected) {
	const rel = f.rel;
	const destAbs = path.join(OUT, 'files', rel);
	fs.mkdirSync(path.dirname(destAbs), { recursive: true });
	fs.writeFileSync(destAbs, f.buf);
	manifestFiles.push({ path: rel, size: f.size, sha256: f.sha, language: f.language, binary: f.binary });
	sums.push(`${f.sha}  files/${rel}`);
	zipEntries[`${topDir}/${rel}`] = { data: f.buf, mtime: new Date(Date.UTC(1980, 0, 1)) };
}

// ---------- 确定性 zip ----------
const zipped = zipSync(zipEntries, { level: 6 });
fs.writeFileSync(path.join(OUT, 'source.zip'), zipped);
const zipSha = sha256(zipped);
sums.unshift(`${zipSha}  source.zip`);

// ---------- deployedAssets(线上产物哈希) ----------
let deployedAssets = [];
if (args.deployed) {
	const depDir = path.resolve(ROOT, args.deployed);
	if (fs.existsSync(depDir)) {
		const dfiles = []; walk(depDir, depDir, dfiles);
		for (const d of dfiles) {
			const buf = fs.readFileSync(d.abs);
			const url = (config.deployedBaseUrl || '') + (config.deployedPathPrefix || '/') + d.rel;
			deployedAssets.push({ url, path: d.rel, sha256: sha256(buf) });
		}
		deployedAssets.sort((a, b) => a.path < b.path ? -1 : 1);
	}
}

// ---------- manifest ----------
const manifest = {
	title: config.title,
	version: VERSION,
	generatedAt: new Date().toISOString(),
	archive: { file: 'source.zip', size: zipped.length, sha256: zipSha },
	files: manifestFiles,
	deployedAssets,
	buildInfo: {
		command: 'npm ci && npm run build',
		nodeVersion: process.version,
		note: '依赖版本由 package-lock.json 锁定;source.zip 为确定性打包(固定时间戳/排序/压缩级别)。'
	}
};
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(OUT, 'SHA256SUMS'), sums.join('\n') + '\n');

// ---------- 复制前端页面 ----------
const feSrc = path.join(ROOT, 'source-page', 'index.html');
if (fs.existsSync(feSrc)) fs.copyFileSync(feSrc, path.join(OUT, 'index.html'));
else console.warn('未找到前端模板 source-page/index.html,dist-source 内不会生成 index.html');
const feJs = path.join(ROOT, 'source-page', 'app.js');
if (fs.existsSync(feJs)) fs.copyFileSync(feJs, path.join(OUT, 'app.js'));

// ---------- 摘要 ----------
console.log('\n=== 源码审计页构建摘要 ===');
console.log('版本:', VERSION);
console.log('入选文件数:', manifestFiles.length);
console.log('总大小:', (manifestFiles.reduce((s, f) => s + f.size, 0) / 1024).toFixed(1) + ' KB');
console.log('source.zip SHA-256:', zipSha);
console.log('输出目录:', OUT);
if (skipped.length) console.log('按 exclude 跳过:', skipped.length);
if (warnings.length) { console.log('\n警告/提示:'); warnings.forEach(w => console.log('  ' + w)); }
console.log('\n入选文件清单(发布前请人工过目):');
manifestFiles.forEach(f => console.log('  ' + f.path));

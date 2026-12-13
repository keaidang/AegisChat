(function () {
	var manifest = null;
	function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
	function copy(text, btn) {
		navigator.clipboard && navigator.clipboard.writeText(text).then(function () {
			var t = btn.textContent; btn.textContent = '已复制 ✓'; setTimeout(function () { btn.textContent = t; }, 1200);
		});
	}

	function renderProof() {
		var p = document.getElementById('proof');
		p.innerHTML = '';
		var det = el('details'); det.open = false;
		var sum = el('summary', null, '🔐 审计证明链');
		det.appendChild(sum);
		var body = el('div');
		var kv = el('div', 'kv');
		function row(k, v, mono) { var kk = el('div', 'k', k); var vv = el('div', mono ? 'mono' : null); vv.textContent = v; kv.appendChild(kk); kv.appendChild(vv); }
		row('版本', manifest.version);
		row('生成时间', manifest.generatedAt);
		row('source.zip SHA-256', manifest.archive.sha256, true);
		body.appendChild(kv);
		var hint = el('p'); hint.style.color = 'var(--muted)'; hint.style.fontSize = '12px';
		hint.textContent = '验证:下载 source.zip 后执行 sha256sum source.zip,应与上值一致;解压内容与左侧文件树及每个文件页显示的 SHA-256 对应。';
		body.appendChild(hint);
		if (manifest.deployedAssets && manifest.deployedAssets.length) {
			var h = el('p', null, '线上部署文件哈希(证明浏览器运行的代码 = 公布源码):');
			h.style.marginTop = '10px'; body.appendChild(h);
			var tbl = document.createElement('table'); tbl.style.width = '100%'; tbl.style.fontSize = '12px'; tbl.style.borderCollapse = 'collapse';
			manifest.deployedAssets.forEach(function (a) {
				var tr = document.createElement('tr');
				var td1 = document.createElement('td'); td1.className = 'mono'; td1.textContent = a.url || a.path;
				var td2 = document.createElement('td'); td2.className = 'mono'; td2.textContent = a.sha256;
				tr.appendChild(td1); tr.appendChild(td2); tbl.appendChild(tr);
			});
			body.appendChild(tbl);
			var cmd = el('p', 'mono'); cmd.style.fontSize = '12px'; cmd.style.color = 'var(--muted)';
			cmd.textContent = 'curl -s <线上文件URL> | sha256sum';
			body.appendChild(cmd);
		}
		if (manifest.buildInfo) {
			var b = el('p'); b.style.marginTop = '10px'; b.style.fontSize = '12px'; b.style.color = 'var(--muted)';
			b.textContent = '构建: ' + manifest.buildInfo.command + ' · Node ' + manifest.buildInfo.nodeVersion + ' · ' + (manifest.buildInfo.note || '');
			body.appendChild(b);
		}
		det.appendChild(body);
		p.appendChild(det);
	}

	// ===== GitHub 风格 Markdown 渲染(XSS 安全:仅用 textContent/createTextNode 建 DOM,链接过滤) =====
	// 安全:P3-5 拒绝协议相对链接(//evil.com)与相对上跳(../),其余按白名单放行
	function safeHref(h) { return /^(https?:\/\/|mailto:|\/(?!\/)|#|\.(?!\.))/i.test(h || ''); }
	function mdInline(str, parent) {
		var re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\[[^\]]+\]\([^)]+\))/g;
		var last = 0, m;
		while ((m = re.exec(str))) {
			if (m.index > last) parent.appendChild(document.createTextNode(str.slice(last, m.index)));
			var tok = m[0];
			if (tok.charAt(0) === '`') { parent.appendChild(el('code', 'md-inline-code', tok.slice(1, -1))); }
			else if (tok.indexOf('**') === 0) { var b = el('strong', 'md-strong', tok.slice(2, -2)); parent.appendChild(b); }
			else if (tok.charAt(0) === '*') { parent.appendChild(el('em', null, tok.slice(1, -1))); }
			else if (tok.charAt(0) === '[') {
				var lm = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
				if (lm) { var a = document.createElement('a'); if (safeHref(lm[2])) { a.href = lm[2]; if (/^https?:/i.test(lm[2])) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } } a.textContent = lm[1]; parent.appendChild(a); }
			}
			last = re.lastIndex;
		}
		if (last < str.length) parent.appendChild(document.createTextNode(str.slice(last)));
	}
	function renderMarkdown(text, container) {
		container.innerHTML = '';
		var lines = text.split('\n'), i = 0;
		while (i < lines.length) {
			var line = lines[i];
			if (/^```/.test(line)) { var buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++; } i++; var pre = el('pre', 'md-code'); pre.appendChild(el('code', null, buf.join('\n'))); container.appendChild(pre); continue; }
			var h = line.match(/^(#{1,6})\s+(.*)$/);
			if (h) { var lv = h[1].length; var hd = el('h' + lv, 'md-h md-h' + lv); mdInline(h[2], hd); container.appendChild(hd); i++; continue; }
			if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { container.appendChild(el('hr', 'md-hr')); i++; continue; }
			if (/^>\s?/.test(line)) { var bq = el('blockquote', 'md-quote'); mdInline(line.replace(/^>\s?/, ''), bq); container.appendChild(bq); i++; continue; }
			if (/^\s*[-*+]\s+/.test(line)) { var ul = el('ul', 'md-ul'); while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) { var li = el('li'); mdInline(lines[i].replace(/^\s*[-*+]\s+/, ''), li); ul.appendChild(li); i++; } container.appendChild(ul); continue; }
			if (/^\s*\d+\.\s+/.test(line)) { var ol = el('ol', 'md-ol'); while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) { var li2 = el('li'); mdInline(lines[i].replace(/^\s*\d+\.\s+/, ''), li2); ol.appendChild(li2); i++; } container.appendChild(ol); continue; }
			if (line.trim() === '') { i++; continue; }
			var para = el('p', 'md-p'); var ptext = [];
			while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,6}\s|```|\s*[-*+]\s|\s*\d+\.\s|>)/.test(lines[i])) { ptext.push(lines[i]); i++; }
			mdInline(ptext.join(' '), para); container.appendChild(para);
		}
	}

	// 极简、XSS 安全的高亮:逐 token 生成 span,绝不 innerHTML 源码
	// 关键字必须锚定行首(^),否则会把后面位置的关键字提前插入并跳过字符 → 乱码
	var KW = /^(function|return|if|else|for|while|const|let|var|new|class|extends|import|export|from|async|await|try|catch|finally|throw|typeof|instanceof|null|undefined|true|false|this|super|switch|case|break|continue|default|of|in|do|delete|void|yield)\b/;
	function highlightLine(line, lang) {
		var frag = document.createDocumentFragment();
		var i = 0, n = line.length;
		var isCode = lang === 'javascript' || lang === 'json' || lang === 'css' || lang === 'bash' || lang === 'yaml' || lang === 'plaintext';
		while (i < n) {
			var rest = line.slice(i);
			var ch = line[i];
			if ((ch === '"' || ch === "'" || ch === '`') && isCode) {
				var q = ch, j = i + 1;
				while (j < n) { if (line[j] === '\\') { j += 2; continue; } if (line[j] === q) { j++; break; } j++; }
				frag.appendChild(el('span', 'str', line.slice(i, j))); i = j; continue;
			}
			if (ch === '/' && line[i + 1] === '/' && isCode) { frag.appendChild(el('span', 'com', line.slice(i))); break; }
			if (ch === '#' && (lang === 'bash' || lang === 'yaml' || lang === 'python')) { frag.appendChild(el('span', 'com', line.slice(i))); break; }
			if (/[0-9]/.test(ch)) { var m = rest.match(/^[0-9a-fA-FxX._]+/); if (m) { frag.appendChild(el('span', 'num', m[0])); i += m[0].length; continue; } }
			var mk = rest.match(KW);
			if (mk) { frag.appendChild(el('span', 'kw', mk[0])); i += mk[0].length; continue; }
			frag.appendChild(document.createTextNode(ch)); i++;
		}
		return frag;
	}

	function showFile(entry) {
		var viewer = document.getElementById('viewer');
		viewer.innerHTML = '';
		var bar = el('div', 'filebar');
		bar.appendChild(el('span', 'path', entry.path));
		bar.appendChild(el('span', 'badge', entry.language));
		bar.appendChild(el('span', 'badge', (entry.size / 1024).toFixed(1) + ' KB'));
		var shaSpan = el('span', 'sha mono', 'SHA-256: ' + entry.sha256);
		bar.appendChild(shaSpan);
		// 安全:P3-5 逐段 encodeURIComponent(encodeURI 不编码 # ? &,路径含这些字符时 URL 会被截断)
		var dl = el('a', 'btn', '下载此文件'); dl.href = 'files/' + encodePath(entry.path); dl.setAttribute('download', '');
		bar.appendChild(dl);
		var cp = el('button', 'btn', '复制内容');
		bar.appendChild(cp);
		viewer.appendChild(bar);

		if (entry.binary) {
			viewer.appendChild(el('div', 'empty', '二进制文件,无法在此预览,请点"下载此文件"或下载 source.zip 查看。'));
			return;
		}
		fetch('files/' + encodePath(entry.path)).then(function (r) { return r.text(); }).then(function (text) {
			cp.onclick = function () { copy(text, cp); };
			function buildCode() {
				var pre = el('pre', 'code');
				var lines = text.split('\n');
				var big = entry.size > 200 * 1024;
				for (var i = 0; i < lines.length; i++) {
					var row = el('div', 'line');
					row.appendChild(el('span', 'ln', String(i + 1)));
					var cell = el('span', 'lc');
					if (big) cell.textContent = lines[i];
					else cell.appendChild(highlightLine(lines[i], entry.language));
					row.appendChild(cell);
					pre.appendChild(row);
				}
				if (big) pre.appendChild(el('div', 'empty', '文件较大,已关闭语法高亮。'));
				return pre;
			}
			var isMd = entry.language === 'markdown';
			if (isMd) {
				var mdBox = el('div', 'md');
				renderMarkdown(text, mdBox);
				viewer.appendChild(mdBox);
				var toggle = el('button', 'btn md-toggle', '查看源码');
				bar.appendChild(toggle);
				var showingMd = true, codeBox = null;
				toggle.onclick = function () {
					if (showingMd) { codeBox = buildCode(); viewer.replaceChild(codeBox, mdBox); toggle.textContent = '预览'; }
					else { if (!mdBox.parentNode) { mdBox = el('div', 'md'); renderMarkdown(text, mdBox); } viewer.replaceChild(mdBox, codeBox); toggle.textContent = '查看源码'; }
					showingMd = !showingMd;
				};
			} else {
				viewer.appendChild(buildCode());
			}
		}).catch(function (e) {
			viewer.appendChild(el('div', 'empty', '加载失败: ' + e.message));
		});
	}

	function buildTree(files) {
		var root = { name: '', children: Object.create(null), files: [] };
		files.forEach(function (f) {
			var parts = f.path.split('/');
			var node = root;
			for (var i = 0; i < parts.length - 1; i++) {
				if (!node.children[parts[i]]) node.children[parts[i]] = { name: parts[i], children: Object.create(null), files: [] };
				node = node.children[parts[i]];
			}
			node.files.push(f);
		});
		return root;
	}
	function renderTree(node, ul) {
		var dirs = Object.keys(node.children).sort();
		dirs.forEach(function (d) {
			var li = el('li', 'dir');
			var label = el('div', 'label', '▸ ' + d);
			var sub = el('ul'); sub.style.display = 'none';
			label.onclick = function () { var open = sub.style.display !== 'none'; sub.style.display = open ? 'none' : 'block'; label.textContent = (open ? '▸ ' : '▾ ') + d; };
			li.appendChild(label); li.appendChild(sub); renderTree(node.children[d], sub);
			ul.appendChild(li);
		});
		node.files.slice().sort(function (a, b) { return a.path < b.path ? -1 : 1; }).forEach(function (f) {
			var li = el('li');
			var fe = el('div', 'file', f.path.split('/').pop());
			fe.title = f.path;
			fe.onclick = function () { selectFile(f.path, fe); };
			fe.dataset.path = f.path;
			li.appendChild(fe); ul.appendChild(li);
		});
	}
	function selectFile(path, domEl) {
		document.querySelectorAll('.file.active').forEach(function (e) { e.classList.remove('active'); });
		if (domEl) domEl.classList.add('active');
		location.hash = '#/' + path;
		var entry = manifest.files.find(function (f) { return f.path === path; });
		if (entry) showFile(entry);
	}
	// 安全:P3-5 逐段编码路径(encodeURI 不编码 # ? &,会导致 URL 被截断)
	function encodePath(p) { return String(p || '').split('/').map(function (s) { return encodeURIComponent(s); }).join('/'); }
	// 安全:P3-5 不再把 location.hash 拼进选择器(选择器注入),改为遍历比对 dataset
	function findDomByPath(p) {
		var list = document.querySelectorAll('.file');
		for (var i = 0; i < list.length; i++) {
			if (list[i].getAttribute('data-path') === p) return list[i];
		}
		return null;
	}
	// 安全:P3-5 畸形 hash(如 '#/%')会让 decodeURIComponent 抛 URIError 并使 hashchange 永久失效
	function hashPath() {
		try { return decodeURIComponent(location.hash.slice(2)); } catch (e) { return null; }
	}

	function applyFilter(q) {
		q = (q || '').toLowerCase();
		document.querySelectorAll('.file').forEach(function (e) {
			e.parentElement.style.display = (!q || e.dataset.path.toLowerCase().indexOf(q) >= 0) ? '' : 'none';
		});
	}

	function init() {
		fetch('manifest.json').then(function (r) { return r.json(); }).then(function (m) {
			manifest = m;
			document.getElementById('title').textContent = m.title || '源代码审计';
			document.getElementById('subtitle').textContent = '版本 ' + m.version + ' · ' + m.files.length + ' 个文件 · 生成于 ' + m.generatedAt;
			renderProof();
			var tree = document.getElementById('tree');
			renderTree(buildTree(m.files), tree);
			// 默认展开顶层
			Array.prototype.forEach.call(tree.children, function (li) { var l = li.querySelector('.label'); if (l) l.click(); });
			document.getElementById('search').addEventListener('input', function (e) { applyFilter(e.target.value); });
			// hash 路由
			if (location.hash && location.hash.indexOf('#/') === 0) {
				var p = hashPath();
				if (!p) return;
				selectFile(p, findDomByPath(p));
			}
		}).catch(function (e) {
			document.getElementById('subtitle').textContent = '加载 manifest.json 失败: ' + e.message;
		});
	}
	window.addEventListener('hashchange', function () {
		if (manifest && location.hash.indexOf('#/') === 0) { var p = hashPath(); if (p) { selectFile(p, findDomByPath(p)); } }
	});
	init();
})();

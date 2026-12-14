(function () {
	var manifest = null;
	var treeRoot = null;
	var currentDir = '';
	var currentFile = null;
	var activeTab = 'code';

	function el(tag, cls, txt) {
		var e = document.createElement(tag);
		if (cls) e.className = cls;
		if (txt != null) e.textContent = txt;
		return e;
	}

	function svgIcon(kind) {
		var ns = 'http://www.w3.org/2000/svg';
		var s = document.createElementNS(ns, 'svg');
		s.setAttribute('width', '16');
		s.setAttribute('height', '16');
		s.setAttribute('viewBox', '0 0 16 16');
		s.setAttribute('fill', 'currentColor');
		s.setAttribute('aria-hidden', 'true');
		var p = document.createElementNS(ns, 'path');
		if (kind === 'dir') {
			p.setAttribute('d', 'M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2C6.07 1.26 5.55 1 5 1H1.75Z');
		} else {
			p.setAttribute('d', 'M2 1.75C2 .784 2.784 0 3.75 0h6.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.062V4.25c0 .138.112.25.25.25h2.688l-.011-.013-2.914-2.914-.013-.011Z');
		}
		s.appendChild(p);
		return s;
	}

	function copy(text, btn, doneLabel) {
		if (!navigator.clipboard) return;
		navigator.clipboard.writeText(text).then(function () {
			if (!btn) return;
			var orig = btn.textContent;
			btn.textContent = doneLabel || '已复制 ✓';
			setTimeout(function () { btn.textContent = orig; }, 1300);
		}).catch(function () {});
	}

	function formatSize(bytes) {
		if (bytes < 1024) return bytes + ' B';
		if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
		return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
	}

	function formatTime(iso) {
		try {
			var d = new Date(iso);
			if (isNaN(d.getTime())) return iso || '';
			var pad = function (n) { return String(n).padStart(2, '0'); };
			return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
		} catch (e) { return iso || ''; }
	}

	// ---- Theme Toggle (matches AegisChat light/dark preference) ----
	function initTheme() {
		var btn = document.getElementById('themeBtn');
		var saved = null;
		try { saved = localStorage.getItem('aegis_color_scheme'); } catch (e) {}
		if (saved === 'light' || saved === 'dark') {
			document.documentElement.setAttribute('data-theme', saved);
		}
		function effectiveDark() {
			var t = document.documentElement.getAttribute('data-theme');
			if (t === 'dark') return true;
			if (t === 'light') return false;
			return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
		}
		function syncIcon() {
			if (btn) btn.textContent = effectiveDark() ? '☀️' : '🌙';
		}
		syncIcon();
		if (btn) {
			btn.addEventListener('click', function () {
				var next = effectiveDark() ? 'light' : 'dark';
				document.documentElement.setAttribute('data-theme', next);
				try { localStorage.setItem('aegis_color_scheme', next); } catch (e) {}
				syncIcon();
			});
		}
	}

	// ---- Mobile Sidebar Drawer ----
	function closeMobileSidebar() {
		var sb = document.getElementById('sidebar');
		var mk = document.getElementById('sidebarMask');
		if (sb) sb.classList.remove('open');
		if (mk) mk.classList.remove('open');
	}
	function initMobileDrawer() {
		var btn = document.getElementById('mobileTreeBtn');
		var sb = document.getElementById('sidebar');
		var mk = document.getElementById('sidebarMask');
		if (btn && sb && mk) {
			btn.addEventListener('click', function () {
				sb.classList.toggle('open');
				mk.classList.toggle('open');
			});
			mk.addEventListener('click', closeMobileSidebar);
		}
	}

	// ---- Tabs (Code / Audit) ----
	function switchTab(tab) {
		activeTab = tab;
		var tc = document.getElementById('tabCode');
		var ta = document.getElementById('tabAudit');
		var vc = document.getElementById('codeView');
		var va = document.getElementById('auditView');
		if (tc) tc.classList.toggle('active', tab === 'code');
		if (ta) ta.classList.toggle('active', tab === 'audit');
		if (vc) vc.style.display = tab === 'code' ? '' : 'none';
		if (va) va.style.display = tab === 'audit' ? '' : 'none';
	}

	// ---- Safe URL & Path helpers (P3-5) ----
	function safeHref(h) { return /^(https?:\/\/|mailto:|\/(?!\/)|#|\.(?!\.))/i.test(h || ''); }
	function encodePath(p) { return String(p || '').split('/').map(function (s) { return encodeURIComponent(s); }).join('/'); }
	function hashPath() {
		try { return decodeURIComponent(location.hash.slice(2)); } catch (e) { return null; }
	}
	function findDomByPath(p) {
		var list = document.querySelectorAll('.tree-row[data-path]');
		for (var i = 0; i < list.length; i++) {
			if (list[i].getAttribute('data-path') === p) return list[i];
		}
		return null;
	}

	// ---- GitHub-style Markdown Renderer (XSS-safe: createTextNode only) ----
	function mdInline(str, parent) {
		var re = /(`[^`]+`)|(\*\*[\s\S]+?\*\*)|(\*[^*]+\*)|(\[[^\]]+\]\([^)]+\))/g;
		var last = 0, m;
		while ((m = re.exec(str))) {
			if (m.index > last) parent.appendChild(document.createTextNode(str.slice(last, m.index)));
			var tok = m[0];
			if (tok.charAt(0) === '`') {
				parent.appendChild(el('code', 'md-inline-code mono', tok.slice(1, -1)));
			} else if (tok.indexOf('**') === 0) {
				var st = el('strong', 'md-strong');
				mdInline(tok.slice(2, -2), st);
				parent.appendChild(st);
			} else if (tok.charAt(0) === '*') {
				var em = el('em', null);
				mdInline(tok.slice(1, -1), em);
				parent.appendChild(em);
			} else if (tok.charAt(0) === '[') {
				var lm = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
				if (lm) {
					var a = document.createElement('a');
					if (safeHref(lm[2])) {
						a.href = lm[2];
						if (/^https?:/i.test(lm[2])) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
					}
					mdInline(lm[1], a);
					parent.appendChild(a);
				}
			}
			last = re.lastIndex;
		}
		if (last < str.length) parent.appendChild(document.createTextNode(str.slice(last)));
	}
	function splitTableRow(line) {
		var s = line.trim();
		if (s.charAt(0) === '|') s = s.slice(1);
		if (s.length && s.charAt(s.length - 1) === '|') s = s.slice(0, -1);
		return s.split('|').map(function (c) { return c.trim(); });
	}
	function isTableSep(line) {
		if (!/\|/.test(line)) return false;
		var cells = splitTableRow(line);
		return cells.length > 0 && cells.every(function (c) { return /^:?-{3,}:?$/.test(c); });
	}
	function renderMarkdown(text, container) {
		container.innerHTML = '';
		var lines = String(text || '').replace(/\r\n?/g, '\n').split('\n'), i = 0;
		while (i < lines.length) {
			var line = lines[i];
			var fenceOpen = line.match(/^(\s*)```/);
			if (fenceOpen) {
				var indent = fenceOpen[1] || '';
				var buf = []; i++;
				while (i < lines.length && !/^\s*```/.test(lines[i])) {
					var cl = lines[i];
					if (indent && cl.indexOf(indent) === 0) cl = cl.slice(indent.length);
					buf.push(cl);
					i++;
				}
				i++;
				var pre = el('pre', 'md-code');
				pre.appendChild(el('code', 'mono', buf.join('\n')));
				container.appendChild(pre);
				continue;
			}
			var h = line.match(/^(#{1,6})\s+(.*)$/);
			if (h) {
				var lv = h[1].length;
				var hd = el('h' + lv, 'md-h md-h' + lv);
				mdInline(h[2], hd);
				container.appendChild(hd);
				i++;
				continue;
			}
			if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { container.appendChild(el('hr', 'md-hr')); i++; continue; }
			if (/\|/.test(line) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
				var tbl = el('table', 'md-table');
				var thead = document.createElement('thead');
				var htr = document.createElement('tr');
				splitTableRow(line).forEach(function (cell) {
					var th = document.createElement('th');
					mdInline(cell, th);
					htr.appendChild(th);
				});
				thead.appendChild(htr);
				tbl.appendChild(thead);
				i += 2;
				var tbody = document.createElement('tbody');
				while (i < lines.length && /\|/.test(lines[i]) && lines[i].trim() !== '') {
					var btr = document.createElement('tr');
					splitTableRow(lines[i]).forEach(function (cell) {
						var td = document.createElement('td');
						mdInline(cell, td);
						btr.appendChild(td);
					});
					tbody.appendChild(btr);
					i++;
				}
				tbl.appendChild(tbody);
				container.appendChild(tbl);
				continue;
			}
			if (/^>\s?/.test(line)) {
				var bq = el('blockquote', 'md-quote');
				mdInline(line.replace(/^>\s?/, ''), bq);
				container.appendChild(bq);
				i++;
				continue;
			}
			if (/^\s*[-*+]\s+/.test(line)) {
				var ul = el('ul', 'md-ul');
				while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
					var li = el('li');
					mdInline(lines[i].replace(/^\s*[-*+]\s+/, ''), li);
					ul.appendChild(li);
					i++;
				}
				container.appendChild(ul);
				continue;
			}
			var olStart = line.match(/^\s*(\d+)\.\s+/);
			if (olStart) {
				var ol = el('ol', 'md-ol');
				if (parseInt(olStart[1], 10) > 1) ol.setAttribute('start', olStart[1]);
				while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
					var li2 = el('li');
					mdInline(lines[i].replace(/^\s*\d+\.\s+/, ''), li2);
					ol.appendChild(li2);
					i++;
				}
				container.appendChild(ol);
				continue;
			}
			if (line.trim() === '') { i++; continue; }
			var para = el('p', 'md-p');
			var ptext = [];
			while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,6}\s|\s*```|\s*[-*+]\s|\s*\d+\.\s|>|\s*(-{3,}|\*{3,}|_{3,})\s*$)/.test(lines[i]) && !(/\|/.test(lines[i]) && i + 1 < lines.length && isTableSep(lines[i + 1]))) {
				ptext.push(lines[i]);
				i++;
			}
			mdInline(ptext.join(' '), para);
			container.appendChild(para);
		}
	}

	// ---- XSS-Safe Syntax Highlighter ----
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
				frag.appendChild(el('span', 'str', line.slice(i, j)));
				i = j;
				continue;
			}
			if (ch === '/' && line[i + 1] === '/' && isCode) { frag.appendChild(el('span', 'com', line.slice(i))); break; }
			if (ch === '#' && (lang === 'bash' || lang === 'yaml' || lang === 'python')) { frag.appendChild(el('span', 'com', line.slice(i))); break; }
			if (/[0-9]/.test(ch)) {
				var m = rest.match(/^[0-9a-fA-FxX._]+/);
				if (m) { frag.appendChild(el('span', 'num', m[0])); i += m[0].length; continue; }
			}
			var mk = rest.match(KW);
			if (mk) { frag.appendChild(el('span', 'kw', mk[0])); i += mk[0].length; continue; }
			frag.appendChild(document.createTextNode(ch));
			i++;
		}
		return frag;
	}

	// ---- Tree Construction ----
	function buildTree(files) {
		var root = { name: '', path: '', children: Object.create(null), files: [] };
		files.forEach(function (f) {
			var parts = f.path.split('/');
			var node = root;
			var acc = '';
			for (var i = 0; i < parts.length - 1; i++) {
				acc = acc ? (acc + '/' + parts[i]) : parts[i];
				if (!node.children[parts[i]]) {
					node.children[parts[i]] = { name: parts[i], path: acc, children: Object.create(null), files: [] };
				}
				node = node.children[parts[i]];
			}
			node.files.push(f);
		});
		return root;
	}

	function getDirNode(dirPath) {
		if (!dirPath) return treeRoot;
		var parts = dirPath.split('/').filter(Boolean);
		var node = treeRoot;
		for (var i = 0; i < parts.length; i++) {
			if (!node || !node.children[parts[i]]) return null;
			node = node.children[parts[i]];
		}
		return node;
	}

	function renderSidebarTree(node, ul, depth) {
		var dirs = Object.keys(node.children).sort();
		dirs.forEach(function (d) {
			var child = node.children[d];
			var li = el('li');
			var row = el('div', 'tree-row dir');
			var chev = el('span', 'chev', depth === 0 ? '▾' : '▸');
			var ic = el('span', 'ic');
			ic.appendChild(svgIcon('dir'));
			var name = el('span', 'name', d);
			row.appendChild(chev);
			row.appendChild(ic);
			row.appendChild(name);
			var sub = el('ul');
			sub.style.display = depth === 0 ? 'block' : 'none';
			row.addEventListener('click', function (ev) {
				ev.stopPropagation();
				var open = sub.style.display !== 'none';
				sub.style.display = open ? 'none' : 'block';
				chev.textContent = open ? '▸' : '▾';
				openDirectory(child.path);
			});
			li.appendChild(row);
			li.appendChild(sub);
			renderSidebarTree(child, sub, depth + 1);
			ul.appendChild(li);
		});
		node.files.slice().sort(function (a, b) { return a.path < b.path ? -1 : 1; }).forEach(function (f) {
			var li = el('li');
			var row = el('div', 'tree-row');
			row.title = f.path;
			row.dataset.path = f.path;
			row.appendChild(el('span', 'chev', ''));
			var ic = el('span', 'ic');
			ic.appendChild(svgIcon('file'));
			row.appendChild(ic);
			row.appendChild(el('span', 'name', f.path.split('/').pop()));
			row.addEventListener('click', function () {
				selectFile(f.path, row);
				closeMobileSidebar();
			});
			li.appendChild(row);
			ul.appendChild(li);
		});
	}

	// ---- Breadcrumb ----
	function renderBreadcrumb(fullPath, isFile) {
		var bc = document.getElementById('breadcrumb');
		bc.innerHTML = '';
		var rootBtn = document.createElement('button');
		rootBtn.type = 'button';
		rootBtn.textContent = 'AegisChat';
		rootBtn.addEventListener('click', function () { openDirectory(''); });
		bc.appendChild(rootBtn);
		if (!fullPath) return;
		var parts = fullPath.split('/').filter(Boolean);
		var acc = '';
		parts.forEach(function (part, idx) {
			bc.appendChild(el('span', 'slash', '/'));
			acc = acc ? (acc + '/' + part) : part;
			var isLast = idx === parts.length - 1;
			if (isLast && isFile) {
				bc.appendChild(el('span', 'current', part));
			} else if (isLast) {
				bc.appendChild(el('span', 'current', part));
			} else {
				var b = document.createElement('button');
				b.type = 'button';
				b.textContent = part;
				(function (targetDir) {
					b.addEventListener('click', function () { openDirectory(targetDir); });
				})(acc);
				bc.appendChild(b);
			}
		});
	}

	// ---- GitHub Directory Overview (+ README.md at root) ----
	function openDirectory(dirPath, skipHash) {
		switchTab('code');
		currentFile = null;
		currentDir = dirPath || '';
		document.querySelectorAll('.tree-row.active').forEach(function (e) { e.classList.remove('active'); });
		if (!skipHash) {
			location.hash = currentDir ? ('#/' + currentDir + '/') : '';
		}
		renderBreadcrumb(currentDir, false);

		var viewer = document.getElementById('viewer');
		viewer.innerHTML = '';
		var node = getDirNode(currentDir);
		if (!node) {
			viewer.appendChild(el('div', 'empty', '未找到目录：' + currentDir));
			return;
		}

		var box = el('div', 'gh-box');
		var head = el('div', 'gh-box-header');
		var left = el('div', 'gh-box-header-left');
		left.appendChild(el('strong', null, currentDir ? ('/' + currentDir) : '源码快照根目录'));
		left.appendChild(el('span', 'gh-pill', '版本 ' + manifest.version));
		var right = el('div', 'gh-box-header-right');
		right.appendChild(el('span', 'mono', '更新于 ' + formatTime(manifest.generatedAt)));
		head.appendChild(left);
		head.appendChild(right);
		box.appendChild(head);

		var tbl = el('table', 'gh-file-table');
		var thead = document.createElement('thead');
		var thr = document.createElement('tr');
		thr.appendChild(el('th', null, '名称'));
		thr.appendChild(el('th', null, '类型'));
		thr.appendChild(el('th', 'col-size', '大小'));
		thr.appendChild(el('th', 'col-sha', 'SHA-256'));
		thead.appendChild(thr);
		tbl.appendChild(thead);

		var tbody = document.createElement('tbody');
		if (currentDir) {
			var parentParts = currentDir.split('/');
			parentParts.pop();
			var parentPath = parentParts.join('/');
			var upTr = document.createElement('tr');
			var upTd = document.createElement('td');
			upTd.colSpan = 4;
			upTd.className = 'mono';
			upTd.textContent = '..';
			upTr.appendChild(upTd);
			upTr.addEventListener('click', function () { openDirectory(parentPath); });
			tbody.appendChild(upTr);
		}

		Object.keys(node.children).sort().forEach(function (d) {
			var child = node.children[d];
			var tr = document.createElement('tr');
			var td1 = document.createElement('td');
			var nameWrap = el('span', 'col-name');
			var ic = el('span', 'ic-dir'); ic.appendChild(svgIcon('dir'));
			nameWrap.appendChild(ic);
			nameWrap.appendChild(el('span', null, d));
			td1.appendChild(nameWrap);
			tr.appendChild(td1);
			tr.appendChild(el('td', 'col-lang', 'folder'));
			tr.appendChild(el('td', 'col-size', '—'));
			tr.appendChild(el('td', 'col-sha mono', '—'));
			tr.addEventListener('click', function () { openDirectory(child.path); });
			tbody.appendChild(tr);
		});

		node.files.slice().sort(function (a, b) { return a.path < b.path ? -1 : 1; }).forEach(function (f) {
			var tr = document.createElement('tr');
			var td1 = document.createElement('td');
			var nameWrap = el('span', 'col-name');
			var ic = el('span', 'ic-file'); ic.appendChild(svgIcon('file'));
			nameWrap.appendChild(ic);
			nameWrap.appendChild(el('span', null, f.path.split('/').pop()));
			td1.appendChild(nameWrap);
			tr.appendChild(td1);
			tr.appendChild(el('td', 'col-lang', f.language));
			tr.appendChild(el('td', 'col-size', formatSize(f.size)));
			tr.appendChild(el('td', 'col-sha mono', f.sha256.slice(0, 10)));
			tr.addEventListener('click', function () { selectFile(f.path, findDomByPath(f.path)); });
			tbody.appendChild(tr);
		});

		tbl.appendChild(tbody);
		box.appendChild(tbl);
		viewer.appendChild(box);

		// At repo root, render README.md below file table just like GitHub!
		if (!currentDir) {
			var readme = manifest.files.find(function (f) { return f.path === 'README.md'; });
			if (readme) {
				var rdBox = el('div', 'gh-box');
				var rdHead = el('div', 'gh-box-header');
				var rdL = el('div', 'gh-box-header-left');
				rdL.appendChild(el('strong', null, '📖 README.md'));
				var rdR = el('div', 'gh-box-header-right');
				var viewBtn = el('button', 'btn sm', '查看源码');
				viewBtn.type = 'button';
				viewBtn.addEventListener('click', function () { selectFile('README.md', findDomByPath('README.md')); });
				rdR.appendChild(viewBtn);
				rdHead.appendChild(rdL);
				rdHead.appendChild(rdR);
				rdBox.appendChild(rdHead);
				var rdBody = el('div', 'md');
				rdBody.appendChild(el('div', 'empty', '正在加载 README.md…'));
				rdBox.appendChild(rdBody);
				viewer.appendChild(rdBox);
				fetch('files/' + encodePath(readme.path))
					.then(function (r) { return r.text(); })
					.then(function (txt) { renderMarkdown(txt, rdBody); })
					.catch(function () { rdBody.textContent = 'README.md 加载失败'; });
			}
		}
	}

	// ---- GitHub File Viewer ----
	function showFile(entry) {
		switchTab('code');
		currentFile = entry.path;
		renderBreadcrumb(entry.path, true);

		var viewer = document.getElementById('viewer');
		viewer.innerHTML = '';

		var box = el('div', 'gh-box');
		var head = el('div', 'gh-box-header');
		var left = el('div', 'gh-box-header-left');
		var lineBadge = el('span', 'gh-pill', entry.binary ? 'Binary' : '…');
		left.appendChild(lineBadge);
		left.appendChild(el('span', 'gh-pill', formatSize(entry.size)));
		left.appendChild(el('span', 'gh-pill', entry.language));

		var right = el('div', 'gh-box-header-right');
		var shaPill = el('span', 'gh-pill mono clickable', 'sha256: ' + entry.sha256.slice(0, 12));
		shaPill.title = '点击复制完整 SHA-256: ' + entry.sha256;
		shaPill.addEventListener('click', function () { copy(entry.sha256, shaPill, '已复制 SHA-256 ✓'); });
		right.appendChild(shaPill);

		var cp = el('button', 'btn sm', '复制');
		cp.type = 'button';
		var dl = el('a', 'btn sm', 'Raw / 下载');
		dl.href = 'files/' + encodePath(entry.path);
		dl.setAttribute('download', '');
		right.appendChild(cp);
		right.appendChild(dl);

		head.appendChild(left);
		head.appendChild(right);
		box.appendChild(head);

		if (entry.binary) {
			box.appendChild(el('div', 'empty', '二进制文件，无法在线预览。请点击右上角「Raw / 下载」或下载 source.zip 查看。'));
			viewer.appendChild(box);
			return;
		}

		var bodySlot = el('div');
		bodySlot.appendChild(el('div', 'empty', '加载文件内容中…'));
		box.appendChild(bodySlot);
		viewer.appendChild(box);

		fetch('files/' + encodePath(entry.path)).then(function (r) { return r.text(); }).then(function (text) {
			var lines = text.split('\n');
			lineBadge.textContent = lines.length + ' lines';
			cp.addEventListener('click', function () { copy(text, cp); });

			function buildCode() {
				var wrap = el('div', 'gh-code-wrap');
				var pre = el('pre', 'code');
				var big = entry.size > 200 * 1024;
				for (var i = 0; i < lines.length; i++) {
					var row = el('div', 'line');
					var ln = el('span', 'ln mono', String(i + 1));
					(function (rEl) {
						ln.addEventListener('click', function () {
							pre.querySelectorAll('.line.hl').forEach(function (x) { x.classList.remove('hl'); });
							rEl.classList.add('hl');
						});
					})(row);
					row.appendChild(ln);
					var cell = el('span', 'lc mono');
					if (big) cell.textContent = lines[i];
					else cell.appendChild(highlightLine(lines[i], entry.language));
					row.appendChild(cell);
					pre.appendChild(row);
				}
				wrap.appendChild(pre);
				if (big) wrap.appendChild(el('div', 'empty', '文件较大，已关闭语法高亮以保持流畅。'));
				return wrap;
			}

			bodySlot.innerHTML = '';
			if (entry.language === 'markdown') {
				var seg = el('div', 'gh-seg');
				var btnPrev = el('button', 'active', 'Preview'); btnPrev.type = 'button';
				var btnCode = el('button', '', 'Code'); btnCode.type = 'button';
				seg.appendChild(btnPrev);
				seg.appendChild(btnCode);
				left.insertBefore(seg, left.firstChild);

				var mdBox = el('div', 'md');
				renderMarkdown(text, mdBox);
				var codeBox = null;
				bodySlot.appendChild(mdBox);

				btnPrev.addEventListener('click', function () {
					btnPrev.classList.add('active'); btnCode.classList.remove('active');
					bodySlot.innerHTML = ''; bodySlot.appendChild(mdBox);
				});
				btnCode.addEventListener('click', function () {
					btnCode.classList.add('active'); btnPrev.classList.remove('active');
					if (!codeBox) codeBox = buildCode();
					bodySlot.innerHTML = ''; bodySlot.appendChild(codeBox);
				});
			} else {
				bodySlot.appendChild(buildCode());
			}
		}).catch(function (e) {
			bodySlot.innerHTML = '';
			bodySlot.appendChild(el('div', 'empty', '加载失败：' + e.message));
		});
	}

	// ---- Dedicated Audit & Hashes Tab ----
	function renderAuditTab() {
		var container = document.getElementById('auditView');
		container.innerHTML = '';

		var box1 = el('div', 'gh-box');
		var h1 = el('div', 'gh-box-header');
		h1.appendChild(el('strong', null, '🔐 确定性源码快照证明链'));
		h1.appendChild(el('span', 'gh-pill verified', 'Deterministic Build'));
		box1.appendChild(h1);

		var grid = el('div', 'audit-grid');
		function addRow(k, v, mono) {
			grid.appendChild(el('div', 'k', k));
			grid.appendChild(el('div', mono ? 'v mono' : 'v', v));
		}
		addRow('快照版本', manifest.version);
		addRow('构建生成时间', formatTime(manifest.generatedAt) + ' (' + manifest.generatedAt + ')');
		addRow('入选文件数量', manifest.files.length + ' 个文件');
		addRow('source.zip 大小', formatSize(manifest.archive.size));
		addRow('source.zip SHA-256', manifest.archive.sha256, true);
		if (manifest.buildInfo) {
			addRow('复现构建命令', manifest.buildInfo.command + ' (Node ' + manifest.buildInfo.nodeVersion + ')', true);
			if (manifest.buildInfo.note) addRow('确定性说明', manifest.buildInfo.note);
		}
		box1.appendChild(grid);

		var verifyCmd = 'sha256sum -c SHA256SUMS';
		var cmdBox = el('div', 'audit-cmd');
		cmdBox.appendChild(el('code', 'mono', verifyCmd));
		var copyCmdBtn = el('button', 'btn sm', '复制校验命令');
		copyCmdBtn.type = 'button';
		copyCmdBtn.addEventListener('click', function () { copy(verifyCmd, copyCmdBtn); });
		cmdBox.appendChild(copyCmdBtn);
		box1.appendChild(cmdBox);
		container.appendChild(box1);

		if (manifest.deployedAssets && manifest.deployedAssets.length) {
			var box2 = el('div', 'gh-box');
			var h2 = el('div', 'gh-box-header');
			h2.appendChild(el('strong', null, '📦 线上部署产物哈希对账（浏览器运行代码 = 公布源码）'));
			h2.appendChild(el('span', 'gh-pill', manifest.deployedAssets.length + ' 项资产'));
			box2.appendChild(h2);

			var tbl = el('table', 'audit-table');
			var thead = document.createElement('thead');
			var thr = document.createElement('tr');
			thr.appendChild(el('th', null, '线上产物 URL / 路径'));
			thr.appendChild(el('th', null, 'SHA-256'));
			thr.appendChild(el('th', null, '操作'));
			thead.appendChild(thr);
			tbl.appendChild(thead);

			var tbody = document.createElement('tbody');
			manifest.deployedAssets.forEach(function (a) {
				var tr = document.createElement('tr');
				var td1 = el('td', 'mono');
				var url = a.url || a.path;
				if (safeHref(url)) {
					var lk = document.createElement('a');
					lk.href = url; lk.target = '_blank'; lk.rel = 'noopener noreferrer';
					lk.textContent = url;
					td1.appendChild(lk);
				} else {
					td1.textContent = url;
				}
				tr.appendChild(td1);
				tr.appendChild(el('td', 'mono', a.sha256));
				var td3 = el('td');
				var cpBtn = el('button', 'btn sm', '复制验证命令');
				cpBtn.type = 'button';
				cpBtn.addEventListener('click', function () {
					copy('curl -s "' + url + '" | sha256sum', cpBtn);
				});
				td3.appendChild(cpBtn);
				tr.appendChild(td3);
				tbody.appendChild(tr);
			});
			tbl.appendChild(tbody);
			box2.appendChild(tbl);
			container.appendChild(box2);
		}
	}

	function selectFile(path, domEl) {
		document.querySelectorAll('.tree-row.active').forEach(function (e) { e.classList.remove('active'); });
		if (domEl) domEl.classList.add('active');
		location.hash = '#/' + path;
		var entry = manifest.files.find(function (f) { return f.path === path; });
		if (entry) showFile(entry);
	}

	function applyFilter(q) {
		q = (q || '').toLowerCase().trim();
		document.querySelectorAll('.tree-row[data-path]').forEach(function (e) {
			var match = !q || e.dataset.path.toLowerCase().indexOf(q) >= 0;
			e.parentElement.style.display = match ? '' : 'none';
			if (q && match) {
				var p = e.parentElement.parentElement;
				while (p && p.id !== 'tree') {
					if (p.tagName === 'UL') p.style.display = 'block';
					p = p.parentElement;
				}
			}
		});
	}

	function routeFromHash() {
		if (!manifest) return;
		if (!location.hash || location.hash === '#' || location.hash === '#/') {
			openDirectory('', true);
			return;
		}
		if (location.hash === '#audit') {
			switchTab('audit');
			return;
		}
		if (location.hash.indexOf('#/') === 0) {
			var p = hashPath();
			if (!p) { openDirectory('', true); return; }
			if (p.endsWith('/')) {
				openDirectory(p.replace(/\/+$/, ''), true);
				return;
			}
			var entry = manifest.files.find(function (f) { return f.path === p; });
			if (entry) {
				var dom = findDomByPath(p);
				document.querySelectorAll('.tree-row.active').forEach(function (e) { e.classList.remove('active'); });
				if (dom) dom.classList.add('active');
				showFile(entry);
			} else if (getDirNode(p)) {
				openDirectory(p, true);
			} else {
				openDirectory('', true);
			}
		}
	}

	function init() {
		initTheme();
		initMobileDrawer();

		document.getElementById('tabCode').addEventListener('click', function () {
			switchTab('code');
			if (!currentFile) openDirectory(currentDir);
		});
		document.getElementById('tabAudit').addEventListener('click', function () {
			switchTab('audit');
			location.hash = '#audit';
		});
		document.getElementById('repoRootBtn').addEventListener('click', function () {
			openDirectory('');
		});

		fetch('manifest.json').then(function (r) { return r.json(); }).then(function (m) {
			manifest = m;
			treeRoot = buildTree(m.files);

			document.getElementById('title').textContent = m.title || 'source-audit';
			document.getElementById('subtitle').textContent = '版本 ' + m.version + ' · 更新于 ' + formatTime(m.generatedAt);
			document.getElementById('fileCountBadge').textContent = String(m.files.length);
			document.getElementById('assetCountBadge').textContent = String((m.deployedAssets && m.deployedAssets.length) || 0);

			var zipPill = document.getElementById('zipHashPill');
			if (zipPill && m.archive && m.archive.sha256) {
				zipPill.textContent = 'sha256: ' + m.archive.sha256.slice(0, 10);
				zipPill.title = '点击复制 source.zip 完整 SHA-256:\n' + m.archive.sha256;
				zipPill.addEventListener('click', function () { copy(m.archive.sha256, zipPill, '已复制 ✓'); });
			}

			var tree = document.getElementById('tree');
			tree.innerHTML = '';
			renderSidebarTree(treeRoot, tree, 0);
			renderAuditTab();

			document.getElementById('search').addEventListener('input', function (e) { applyFilter(e.target.value); });
			routeFromHash();
		}).catch(function (e) {
			document.getElementById('subtitle').textContent = '加载 manifest.json 失败';
			document.getElementById('viewer').innerHTML = '';
			document.getElementById('viewer').appendChild(el('div', 'empty', '加载 manifest.json 失败：' + e.message));
		});
	}

	window.addEventListener('hashchange', routeFromHash);
	init();
})();

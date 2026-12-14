// Import necessary modules
// 导入必要的模块
import { deflateSync, inflateSync } from 'fflate';
import { showFileUploadModal } from './util.fileUpload.js';

// 分卷大小统一配置
const DEFAULT_VOLUME_SIZE = 256 * 1024; // 512KB

// 安全:Phase1-A2 接收侧硬上限 —— 对端完全可控,不加限制可被内存 DoS / 压缩炸弹打爆标签页。
const MAX_FILE_BYTES = 200 * 1024 * 1024;      // 单文件/归档原始大小上限
const MAX_VOLUMES = 4096;                      // 分卷数上限(拒绝 new Array(4e9))
const MAX_VOLUME_B64_LEN = 1024 * 1024;        // 单分卷 base64 字符串长度上限(256KB 原始 ≈ 342KB b64)
const MAX_TRANSFERS = 16;                      // 同时在途传输数上限
const MAX_PER_SENDER_RECEIVING = 4;            // 同一发送者并发未完成接收数上限(防单人占满 16 槽位)
const TRANSFER_IDLE_TTL_MS = 2 * 60 * 1000;    // 未完成接收空闲超时回收(2 分钟)
const TRANSFER_DONE_TTL_MS = 30 * 60 * 1000;   // 已完成未下载传输过期回收(30 分钟)
const MAX_INFLATE_BYTES = 512 * 1024 * 1024;   // 解压后体积上限(压缩炸弹防护)
const MAX_ARCHIVE_FILES = 512;                 // 归档内文件数上限

// 安全:统一净化落盘文件名(去路径分隔符、控制字符、前导点并限长)
function sanitizeDownloadName(name) {
	return String(name || '')
		.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_')
		.replace(/^\.+/, '_')
		.slice(0, 255) || 'file';
}

// 安全:回收长期空闲/过期的传输槽位,防止恶意成员发残缺 file_start 永久耗尽 MAX_TRANSFERS
function pruneStaleTransfers() {
	const now = Date.now();
	for (const [id, tr] of window.fileTransfers.entries()) {
		if (!tr) { window.fileTransfers.delete(id); continue; }
		const last = tr.lastActivity || tr.createdAt || 0;
		if (tr.status === 'receiving' && (now - last > TRANSFER_IDLE_TTL_MS)) {
			tr.volumeData = [];
			tr.receivedVolumes = new Set();
			window.fileTransfers.delete(id);
		} else if ((tr.status === 'completed' || tr.status === 'failed') && (now - last > TRANSFER_DONE_TTL_MS)) {
			tr.volumeData = [];
			tr.receivedVolumes = new Set();
			window.fileTransfers.delete(id);
		}
	}
}

// File transfer state management
// 文件传输状态管理
window.fileTransfers = new Map();

// 清理匹配条件的文件传输缓存与分片内存(用于撤回、阅后即焚到期、成员离房或退出房间)
export function purgeFileTransfers({ fileIds = null, senderId = null, roomId = null, isLocalSender = false } = {}) {
	for (const [id, tr] of window.fileTransfers.entries()) {
		if (!tr) { window.fileTransfers.delete(id); continue; }
		const byId = !!(fileIds && fileIds.has(id));
		const bySender = !!(senderId && tr.senderId === senderId && (!roomId || tr.roomId === roomId));
		const byLocal = !!(isLocalSender && tr.isLocalSender && (!roomId || tr.roomId === roomId));
		const byRoom = !!(roomId && !senderId && !isLocalSender && tr.roomId === roomId);
		if (byId || bySender || byLocal || byRoom) {
			tr.volumeData = [];
			tr.receivedVolumes = new Set();
			tr.status = 'purged';
			window.fileTransfers.delete(id);
		}
	}
}

// Base64 encoding for binary data (more efficient than hex)
// Base64编码用于二进制数据（比十六进制更高效）
function arrayBufferToBase64(buffer) {
	const uint8Array = new Uint8Array(buffer);
	let binary = '';
	const chunkSize = 0x8000; // 32KB chunks to avoid call stack limits
	
	for (let i = 0; i < uint8Array.length; i += chunkSize) {
		const chunk = uint8Array.subarray(i, i + chunkSize);
		binary += String.fromCharCode.apply(null, chunk);
	}
	
	return btoa(binary);
}

// Base64 decoding back to binary
// Base64解码回二进制数据
function base64ToArrayBuffer(base64) {
	const binary = atob(base64);
	const uint8Array = new Uint8Array(binary.length);
	
	for (let i = 0; i < binary.length; i++) {
		uint8Array[i] = binary.charCodeAt(i);
	}
	
	return uint8Array;
}

// Generate unique file ID
// 生成唯一文件ID
function generateFileId() {
	// 安全:Phase1-A2 原 Math.random 可被预测/碰撞(用于传输状态键),改用 CSPRNG
	const rnd = new Uint8Array(16);
	crypto.getRandomValues(rnd);
	const hex = Array.from(rnd, b => b.toString(16).padStart(2, '0')).join('');
	return 'file_' + Date.now().toString(36) + '_' + hex;
}

// Calculate SHA-256 hash for data integrity verification
// 计算SHA-256哈希值用于数据完整性验证
async function calculateHash(data) {
	const hashBuffer = await crypto.subtle.digest('SHA-256', data);
	const hashArray = Array.from(new Uint8Array(hashBuffer));
	return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}



// Compress file into volumes with optimized compression
// 将文件压缩为分卷，优化压缩算法
async function compressFileToVolumes(file, volumeSize = DEFAULT_VOLUME_SIZE) { // 96KB原始数据，base64后约128KB
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = async function(e) {
			const arrayBuffer = new Uint8Array(e.target.result);
			
			try {
				// Calculate hash of original file for integrity
				const originalHash = await calculateHash(arrayBuffer);
				
				// Use synchronous deflateSync so no blob: Web Worker is spawned under strict CSP
				const compressed = deflateSync(arrayBuffer, {
					level: 6, // 平衡压缩级别
					mem: 8    // 合理内存使用
				});

				// Split compressed data into volumes
				const volumes = [];
				for (let i = 0; i < compressed.length; i += volumeSize) {
					const volume = compressed.slice(i, i + volumeSize);
					volumes.push(arrayBufferToBase64(volume));
				}

				resolve({
					volumes,
					originalSize: file.size,
					compressedSize: compressed.length,
					originalHash
				});
			} catch (hashError) {
				reject(hashError);
			}
		};
		reader.onerror = () => reject(reader.error);
		reader.readAsArrayBuffer(file);
	});
}

// Compress multiple files into a single archive with volumes
// 将多个文件压缩为单个分卷归档
async function compressFilesToArchive(files, volumeSize = DEFAULT_VOLUME_SIZE) {	try {
		// Create a simple archive format: [file1_size][file1_name_length][file1_name][file1_data][file2_size]...
		// 创建简单的归档格式
		const archiveData = [];
		const fileManifest = [];
		
		for (const file of files) {
			const fileBuffer = await readFileAsArrayBuffer(file);
			const nameBytes = new TextEncoder().encode(file.name);
			
			// Add file metadata to manifest
			fileManifest.push({
				name: file.name,
				size: file.size,
				offset: 0 // Will be calculated later
			});
			
			// File format: [name_length(4)][name][size(8)][data]
			// Use separate arrays to avoid alignment issues
			const nameLengthBytes = new Uint8Array(4);
			const nameLengthView = new DataView(nameLengthBytes.buffer);
			nameLengthView.setUint32(0, nameBytes.length, true); // little endian
			
			const fileSizeBytes = new Uint8Array(8);
			const fileSizeView = new DataView(fileSizeBytes.buffer);
			fileSizeView.setBigUint64(0, BigInt(file.size), true); // little endian
			
			archiveData.push(
				nameLengthBytes,
				nameBytes,
				fileSizeBytes,
				new Uint8Array(fileBuffer)
			);
		}		
		// Combine all data
		const totalLength = archiveData.reduce((sum, part) => sum + part.length, 0);
		
		const combinedData = new Uint8Array(totalLength);
		let offset = 0;
		
		for (const part of archiveData) {
			combinedData.set(part, offset);
			offset += part.length;
		}
		
		// Calculate hash of the entire archive
		const archiveHash = await calculateHash(combinedData);
		
		// Compress the archive synchronously (avoids CSP-blocked blob: Web Worker)
		const compressed = deflateSync(combinedData, {
			level: 6,
			mem: 8
		});

		// Split compressed data into volumes
		const volumes = [];
		for (let i = 0; i < compressed.length; i += volumeSize) {
			const volume = compressed.slice(i, i + volumeSize);
			volumes.push(arrayBufferToBase64(volume));
		}

		return {
			volumes,
			originalSize: totalLength,
			compressedSize: compressed.length,
			archiveHash,
			fileCount: files.length,
			fileManifest
		};
	} catch (error) {
		throw new Error(`Archive compression failed: ${error.message}`);
	}
}

// Helper function to read file as array buffer
// 辅助函数：将文件读取为ArrayBuffer
function readFileAsArrayBuffer(file) {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = (e) => resolve(e.target.result);
		reader.onerror = () => reject(reader.error);
		reader.readAsArrayBuffer(file);
	});
}

// Decompress volumes back to file
// 将分卷解压回文件
async function decompressVolumesToFile(volumes, fileName, originalHash = null) {
	try {
		// Combine all volumes using base64 decoding
		const combinedData = volumes.map(volume => {
			return base64ToArrayBuffer(volume);
		});
		
		const totalLength = combinedData.reduce((sum, arr) => sum + arr.length, 0);
		const compressed = new Uint8Array(totalLength);
		let offset = 0;
		
		for (const data of combinedData) {
			compressed.set(data, offset);
			offset += data.length;
		}
		// Decompress synchronously (avoids CSP-blocked blob: Web Worker)
		const decompressed = inflateSync(compressed);
		if (decompressed.length > MAX_INFLATE_BYTES) {
			throw new Error('解压结果超过上限(疑似压缩炸弹)');
		}

		// Verify hash if provided
		if (originalHash) {
			const calculatedHash = await calculateHash(decompressed);
			if (calculatedHash !== originalHash) {
				throw new Error('File integrity check failed: hash mismatch');
			}
		}

		// Create blob and download
		const blob = new Blob([decompressed]);
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = sanitizeDownloadName(fileName);
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		// 安全:同步 revoke 会让 Firefox/Safari 取消下载;延迟释放
		setTimeout(() => URL.revokeObjectURL(url), 10000);
	} catch (error) {
		console.error('Decompression error:', error);
		throw error;
	}
}

// Decompress archive volumes to multiple files
// 将归档分卷解压为多个文件
async function decompressArchiveToFiles(volumes, fileManifest, archiveHash = null) {
	try {
		// Combine all volumes using base64 decoding
		const combinedData = volumes.map(volume => {
			return base64ToArrayBuffer(volume);
		});
		
		const totalLength = combinedData.reduce((sum, arr) => sum + arr.length, 0);
		const compressed = new Uint8Array(totalLength);
		let offset = 0;
		
		for (const data of combinedData) {
			compressed.set(data, offset);
			offset += data.length;
		}
		
		// Decompress archive synchronously (avoids CSP-blocked blob: Web Worker)
		const decompressed = inflateSync(compressed);
		if (decompressed.length > MAX_INFLATE_BYTES) {
			throw new Error('解压结果超过上限(疑似压缩炸弹)');
		}
		if (!Array.isArray(fileManifest) || fileManifest.length > MAX_ARCHIVE_FILES) {
			throw new Error('归档清单条目异常');
		}

		// Verify archive hash if provided
		if (archiveHash) {
			const calculatedHash = await calculateHash(decompressed);
			if (calculatedHash !== archiveHash) {
				throw new Error('Archive integrity check failed: hash mismatch');
			}
		}

		// Extract files from archive
		let dataOffset = 0;
		const extractedFiles = [];
		for (const fileInfo of fileManifest) {
			// Read file metadata: [name_length(4)][name][size(8)][data]
			if (dataOffset + 4 > decompressed.length) throw new Error('归档结构越界(nameLength)');
			const nameLength = new DataView(decompressed.buffer, decompressed.byteOffset + dataOffset, 4).getUint32(0, true);
			dataOffset += 4;
			if (nameLength > 1024 || dataOffset + nameLength + 8 > decompressed.length) throw new Error('文件名长度非法或越界');

			const nameBytes = decompressed.slice(dataOffset, dataOffset + nameLength);
			let fileName = new TextDecoder().decode(nameBytes);
			dataOffset += nameLength;

			// Use DataView to read BigUint64 safely
			const fileSize = Number(new DataView(decompressed.buffer, decompressed.byteOffset + dataOffset, 8).getBigUint64(0, true));
			dataOffset += 8;
			if (!Number.isSafeInteger(fileSize) || fileSize < 0 || dataOffset + fileSize > decompressed.length) throw new Error('文件大小非法或越界');

			const fileData = decompressed.slice(dataOffset, dataOffset + fileSize);
			dataOffset += fileSize;

			// 安全:净化文件名(去路径分隔符与控制字符),避免落盘到意外路径
			fileName = sanitizeDownloadName(fileName);

			// Create and download file
			const blob = new Blob([fileData]);
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			a.download = fileName;
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			setTimeout(() => URL.revokeObjectURL(url), 10000);

			extractedFiles.push(fileName);

			// Add small delay between downloads to avoid overwhelming the browser
			await new Promise(r => setTimeout(r, 100));
		}

		return extractedFiles;
	} catch (error) {
		console.error('Archive decompression error:', error);
		throw error;
	}
}

// Setup file sending functionality
// 设置文件发送功能
export function setupFileSend({
	inputSelector,
	attachBtnSelector,
	fileInputSelector,
	onSend,
	getSenderSnapshot
}) {
	const attachBtn = document.querySelector(attachBtnSelector);
	
	if (attachBtn) {
		// 点击附件按钮显示文件上传模态框
		// Click attach button to show file upload modal
		attachBtn.addEventListener('click', (e) => {
			e.preventDefault();
			e.stopPropagation();
			
			showFileUploadModal(async (files) => {
				// 安全:Phase1-D 在"确认发送"这一刻快照房间实例,后续全部分卷绑定它。
				// 原来每批分卷都重读 activeRoomIndex → 传输途中切换房间会把剩余分卷
				// 发给新房间(跨房间内容泄露)。同时顺带修 P2-23:window.roomsData 从未赋值
				// 导致文件发送者恒显示 Anonymous。
				const snapshot = (typeof getSenderSnapshot === 'function') ? getSenderSnapshot() : null;
				const userName = (snapshot && snapshot.myUserName) || '';
				const roomId = (snapshot && snapshot.roomId) || null;
				const burnTtl = (snapshot && Number.isInteger(snapshot.burnTtl) && snapshot.burnTtl >= 1 && snapshot.burnTtl <= 10) ? snapshot.burnTtl : 0;
				const purgeEpoch = (snapshot && typeof snapshot.purgeEpoch === 'number') ? snapshot.purgeEpoch : 0;
				const isCancelled = () => {
					if (!snapshot) return false;
					if (!snapshot.chat) return true;
					if (typeof snapshot.chat.isOpen === 'function' && !snapshot.chat.isOpen()) return true;
					return (snapshot.purgeEpoch || 0) !== purgeEpoch;
				};
				await handleFilesUpload(files, (msg) => {
					if (isCancelled()) return false;
					// 返回 false 表示房间已失效 → sendVolumes 立即中止
					return onSend({ ...msg, userName }, snapshot);
				}, { roomId, burnTtl, isCancelled });
			});
		});
	}
}

// Handle files upload
// 处理文件上传
async function handleFilesUpload(files, onSend, meta = {}) {
	if (!files || files.length === 0) return;
	const roomId = meta.roomId || null;
	const burnTtl = (Number.isInteger(meta.burnTtl) && meta.burnTtl >= 1 && meta.burnTtl <= 10) ? meta.burnTtl : 0;
	const isCancelled = (typeof meta.isCancelled === 'function') ? meta.isCancelled : () => false;
	if (isCancelled()) return;
	
	const fileId = generateFileId();
	
	try {
		// Show compression progress
		let progressElement = null;
		
		function showProgress(message) {
			// 删除系统提示
		}
		
		function updateProgress(message) {
			// 删除系统提示
		}
		
		if (files.length === 1) {
			// Single file upload
			const file = files[0];
			showProgress();
			
			const { volumes, originalSize, compressedSize, originalHash } = await compressFileToVolumes(file);
			if (isCancelled()) return;
			
			updateProgress();
			
			// Create file transfer state
			const fileTransfer = {
				fileId,
				fileName: file.name,
				originalSize,
				compressedSize,
				totalVolumes: volumes.length,
				sentVolumes: 0,
				status: 'sending',
				originalHash,
				roomId,
				isLocalSender: true,
				burnTtl
			};
			
			window.fileTransfers.set(fileId, fileTransfer);
			
			// Send file start message
			const startPayload = {
				type: 'file_start',
				fileId,
				fileName: file.name,
				originalSize,
				compressedSize,
				totalVolumes: volumes.length,
				originalHash
			};
			if (burnTtl > 0) startPayload.burnTtl = burnTtl;
			if (onSend(startPayload) === false) {
				window.fileTransfers.delete(fileId);
				return;
			}
			
			// Send volumes
			await sendVolumes(fileId, volumes, onSend, updateProgress, file.name);
			
		} else {
			// Multiple files upload - create archive
			const totalSize = files.reduce((sum, file) => sum + file.size, 0);
			showProgress();
			
			const { volumes, originalSize, compressedSize, archiveHash, fileCount, fileManifest } = await compressFilesToArchive(files);
			if (isCancelled()) return;
			
			updateProgress();
			
			// Create file transfer state for archive
			const fileTransfer = {
				fileId,
				fileName: `${files.length} files.zip`, // Virtual archive name
				originalSize,
				compressedSize,
				totalVolumes: volumes.length,
				sentVolumes: 0,
				status: 'sending',
				archiveHash,
				fileCount,
				fileManifest,
				isArchive: true,
				roomId,
				isLocalSender: true,
				burnTtl
			};
			
			window.fileTransfers.set(fileId, fileTransfer);
			
			// Send archive start message
			const startPayload = {
				type: 'file_start',
				fileId,
				fileName: `${files.length} files`,
				originalSize,
				compressedSize,
				totalVolumes: volumes.length,
				archiveHash,
				fileCount,
				fileManifest,
				isArchive: true
			};
			if (burnTtl > 0) startPayload.burnTtl = burnTtl;
			if (onSend(startPayload) === false) {
				window.fileTransfers.delete(fileId);
				return;
			}
			
			// Send volumes
			await sendVolumes(fileId, volumes, onSend, updateProgress, `${files.length} files`);
		}
		
	} catch (error) {
		console.error('File compression error:', error);
		if (window.addSystemMsg) {
			window.addSystemMsg(`Failed to compress files: ${error.message}`);
		}
	}
}

// Send volumes with progress tracking
// 发送分卷并跟踪进度
async function sendVolumes(fileId, volumes, onSend, updateProgress, fileName) {
	const fileTransfer = window.fileTransfers.get(fileId);
	if (!fileTransfer) return;
	
	let currentVolume = 0;
	const batchSize = 5; // 每批发送5个分卷
	
	function sendNextBatch() {
		if (!window.fileTransfers.has(fileId) || fileTransfer.status === 'purged') {
			return;
		}
		if (currentVolume >= volumes.length) {
			// 发送完成消息
			// 安全:Phase1-D 房间失效则不再发完成消息,标记失败
			if (onSend({
				type: 'file_complete',
				fileId
			}) === false) {
				fileTransfer.status = 'failed';
				updateFileProgress(fileId);
				return;
			}
			
			fileTransfer.status = 'completed';
			updateFileProgress(fileId);
			if (typeof window.onFileTransferComplete === 'function') {
				window.onFileTransferComplete(fileId);
			}
			updateProgress(`✓ Sent ${fileName} successfully`);
			return;
		}
		
		// 发送当前批次
		const batchEnd = Math.min(currentVolume + batchSize, volumes.length);
		const batch = [];
		
		for (let i = currentVolume; i < batchEnd; i++) {
			batch.push({
				type: 'file_volume',
				fileId,
				volumeIndex: i,
				volumeData: volumes[i],
				isLast: i === volumes.length - 1
			});
		}
		
		// 发送批次中的所有分卷
		// 安全:Phase1-D 任一分卷返回 false(房间已失效)→ 立即中止,绝不把剩余内容发到别处
		const results = batch.map(volumeMsg => onSend(volumeMsg));
		if (results.some(r => r === false)) {
			fileTransfer.status = 'failed';
			updateFileProgress(fileId);
			return;
		}
		
		// 更新发送进度
		fileTransfer.sentVolumes = batchEnd;
		updateFileProgress(fileId);
		
		currentVolume = batchEnd;
		
		// 继续发送下一批，使用较短的延迟
		setTimeout(sendNextBatch, 100);
	}
	
	// 开始发送
	sendNextBatch();
}

// Update file progress in chat
// 更新聊天中的文件进度
function updateFileProgress(fileId) {
	const transfer = window.fileTransfers.get(fileId);
	if (!transfer) return;
	const elements = document.querySelectorAll(`[data-file-id="${CSS.escape(fileId)}"]`);
	elements.forEach(element => {
		const progressContainer = element.querySelector('.file-progress-container');
		const progressBar = element.querySelector('.file-progress');
		const statusText = element.querySelector('.file-status');
		const downloadBtn = element.querySelector('.file-download-btn');
		
		// 判断是否为发送方（发送方没有volumeData）
		const isSender = !transfer.volumeData || transfer.volumeData.length === 0;
		
		if (transfer.status === 'sending') {
			const progress = (transfer.sentVolumes / transfer.totalVolumes) * 100;
			if (progressContainer) {
				progressContainer.style.display = 'block';
				progressContainer.classList.remove('fade-out');
			}
			if (progressBar) progressBar.style.width = `${progress}%`;
			if (statusText) statusText.textContent = `Sending ${transfer.sentVolumes}/${transfer.totalVolumes}`;
			if (downloadBtn) {
				downloadBtn.classList.remove('show', 'animate-in');
				downloadBtn.style.display = 'none';
			}
		} else if (transfer.status === 'receiving') {
			const progress = (transfer.receivedVolumes.size / transfer.totalVolumes) * 100;
			if (progressContainer) {
				progressContainer.style.display = 'block';
				progressContainer.classList.remove('fade-out');
			}
			if (progressBar) progressBar.style.width = `${progress}%`;
			if (statusText) statusText.textContent = `Receiving ${transfer.receivedVolumes.size}/${transfer.totalVolumes}`;
			if (downloadBtn) {
				downloadBtn.classList.remove('show', 'animate-in');
				downloadBtn.style.display = 'none';
			}
		} else if (transfer.status === 'completed') {
			// 传输完成时的动画序列
			if (progressContainer) {
				// 先添加淡出动画类
				progressContainer.classList.add('fade-out');
				// 延迟后完全隐藏
				setTimeout(() => {
					progressContainer.style.display = 'none';
				}, 400);
			}
			
			if (downloadBtn) {
				// 只有接收方才显示下载按钮
				if (isSender) {
					downloadBtn.classList.remove('show', 'animate-in');
					downloadBtn.style.display = 'none';
				} else {
					// 延迟显示下载按钮，等进度条消失动画完成
					setTimeout(() => {
						downloadBtn.style.display = 'flex';
						downloadBtn.classList.add('show');
						downloadBtn.disabled = false;
						// 添加进入动画
						setTimeout(() => {
							downloadBtn.classList.add('animate-in');
						}, 50);
						// 清理动画类
						setTimeout(() => {
							downloadBtn.classList.remove('animate-in');
						}, 550);
					}, 200);
				}
			}
		}
	});
}

// Handle incoming file messages
// 处理接收到的文件消息
export function handleFileMessage(message, isPrivate = false, isActiveRoom = true, extra = null) {
	const { type, fileId, userName } = message;
	
	switch (type) {
		case 'file_start':
			handleFileStart(message, isPrivate, isActiveRoom, extra);
			break;
		case 'file_volume':
			handleFileVolume(message);
			break;
		case 'file_complete':
			handleFileComplete(message);
			break;
	}
}

// Handle file start message
// 处理文件开始消息
function handleFileStart(message, isPrivate, isActiveRoom = true, extra = null) {
	const { fileId, fileName, originalSize, compressedSize, totalVolumes, originalHash, archiveHash, fileCount, fileManifest, isArchive, userName } = message;

	// 安全:Phase1-A2 全部字段来自对端,必须校验后再分配内存
	if (typeof fileId !== 'string' || fileId.length === 0 || fileId.length > 128) return;
	if (!Number.isInteger(totalVolumes) || totalVolumes < 1 || totalVolumes > MAX_VOLUMES) return;
	if (!Number.isFinite(originalSize) || originalSize < 0 || originalSize > MAX_FILE_BYTES) return;
	if (typeof fileName !== 'string' || fileName.length > 512) return;
	if (isArchive && (!Array.isArray(fileManifest) || fileManifest.length > MAX_ARCHIVE_FILES)) return;
	// 禁止覆盖在途传输(防 fileId 抢占/投毒),先回收过期槽位再检查全局及单发送者上限
	pruneStaleTransfers();
	if (window.fileTransfers.has(fileId)) return;
	if (window.fileTransfers.size >= MAX_TRANSFERS) return;
	const senderId = (extra && extra.senderId) || null;
	const roomId = (extra && extra.roomId) || null;
	const senderKey = senderId || (typeof userName === 'string' ? userName : '');
	let senderReceiving = 0;
	for (const tr of window.fileTransfers.values()) {
		if (tr && tr.status === 'receiving' && (tr.senderId || tr.userName || '') === senderKey) senderReceiving++;
	}
	if (senderReceiving >= MAX_PER_SENDER_RECEIVING) return;

	const now = Date.now();
	const fileTransfer = {
		fileId,
		fileName,
		originalSize,
		compressedSize,
		totalVolumes,
		receivedVolumes: new Set(),
		volumeData: new Array(totalVolumes),
		receivedBytes: 0,
		status: 'receiving',
		createdAt: now,
		lastActivity: now,
		originalHash,
		archiveHash,
		fileCount,
		fileManifest,
		isArchive,
		userName, // 记录发送者名字
		senderId,
		roomId,
		isLocalSender: false
	};

	window.fileTransfers.set(fileId, fileTransfer);
	
	// 仅在当前激活房间时向聊天区渲染文件卡片(后台房间切回时由 renderChatArea 统一渲染)
	if (isActiveRoom && window.addOtherMsg) {
		let displayData;
		if (isArchive) {
			displayData = {
				type: 'file',
				fileId,
				fileName: `${fileCount} files`,
				originalSize,
				totalVolumes,
				fileCount,
				isArchive: true,
				userName
			};
		} else {
			displayData = {
				type: 'file',
				fileId,
				fileName,
				originalSize,
				totalVolumes,
				userName
			};
		}
		
		window.addOtherMsg(displayData, userName, userName, false, isPrivate ? 'file_private' : 'file', null, extra && extra.msgMeta ? extra.msgMeta : null);
	}
}

// Handle file volume message
// 处理文件分卷消息
function handleFileVolume(message) {
	const { fileId, volumeIndex, volumeData } = message;
	const transfer = window.fileTransfers.get(fileId);

	if (!transfer) return;

	// 安全:Phase1-A2 索引必须是 [0,totalVolumes) 的整数;分卷长度受限;重复分卷丢弃
	if (!Number.isInteger(volumeIndex) || volumeIndex < 0 || volumeIndex >= transfer.totalVolumes) return;
	if (typeof volumeData !== 'string' || volumeData.length > MAX_VOLUME_B64_LEN) return;
	if (transfer.receivedVolumes.has(volumeIndex)) return;

	transfer.receivedVolumes.add(volumeIndex);
	transfer.volumeData[volumeIndex] = volumeData;
	transfer.receivedBytes = (transfer.receivedBytes || 0) + volumeData.length;
	transfer.lastActivity = Date.now();
	// 累计超预算(声明大小不可信)→ 直接放弃该传输,防止内存被打满
	if (transfer.receivedBytes > MAX_FILE_BYTES * 2) {
		window.fileTransfers.delete(fileId);
		return;
	}

	updateFileProgress(fileId);
}

// Handle file complete message
// 处理文件完成消息
function handleFileComplete(message) {
	const { fileId } = message;
	const transfer = window.fileTransfers.get(fileId);
	
	if (!transfer) return;

	// 安全:Phase1-A2 必须 0..totalVolumes-1 全部到齐;仅比"个数"会放过 {5,7} 这类空洞索引
	for (let i = 0; i < transfer.totalVolumes; i++) {
		if (!transfer.receivedVolumes.has(i)) return;
	}
	transfer.status = 'completed';
	transfer.lastActivity = Date.now();
	updateFileProgress(fileId);
	if (typeof window.onFileTransferComplete === 'function') {
		window.onFileTransferComplete(fileId);
	}
}

// Download file from volumes
// 从分卷下载文件
export async function downloadFile(fileId) {
	const transfer = window.fileTransfers.get(fileId);
	if (!transfer || transfer.status !== 'completed') return;
	
	try {
		if (transfer.isArchive) {
			// Download archive as multiple files
			await decompressArchiveToFiles(transfer.volumeData, transfer.fileManifest, transfer.archiveHash);
			// 删除系统提示
		} else {
			// Download single file
			await decompressVolumesToFile(transfer.volumeData, transfer.fileName, transfer.originalHash);
			// 删除系统提示
		}
		// 安全:Phase1-A2 下载成功后释放分卷内存(原来从不清理,可被反复发送打满标签页)
		transfer.volumeData = [];
		transfer.receivedVolumes = new Set();
		transfer.status = 'downloaded';
		window.fileTransfers.delete(fileId);
	} catch (error) {
		console.error('Download error:', error);
		window.addSystemMsg(`Failed to download: ${error.message}`);
	}
}

// Format file size
// 格式化文件大小
export function formatFileSize(bytes) {
	if (bytes === 0) return '0 Bytes';
	const k = 1024;
	const sizes = ['Bytes', 'KB', 'MB', 'GB'];
	const i = Math.floor(Math.log(bytes) / Math.log(k));
	return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// Legacy image send function for backward compatibility
// 向后兼容的图片发送函数
export function setupImageSend(config) {
	setupFileSend(config);
}
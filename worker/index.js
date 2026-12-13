import { generateClientId, encryptMessage, decryptMessage, logEvent, isString, isObject, getTime } from './utils.js';

// 安全:P1-2/P1-3 硬上限 + 限速,防止单连接/大房间把共享 DO(128MB/单线程)拖垮。
// 说明:文件传输实测约 50 条/秒(batchSize=5 / 100ms),故限速须放行该速率。
const MAX_CLIENTS = 200;          // 全站并发连接数上限
const MAX_ROOM_SIZE = 30;         // 单房间成员上限(成员列表广播是 O(N²),且通道广播体积随人数线性增长)
const MAX_MSG_BYTES = 8 * 1024 * 1024;  // 单条消息字节上限(按 UTF-8 字节,非字符数)
const RATE_PER_SEC = 60;          // 每连接每秒补充令牌数(> 文件传输 50/s)
const RATE_BURST = 120;           // 突发容量

// 安全:P1-5 统一安全响应头。
// script-src 已去掉 'unsafe-inline',改用 hash 白名单(仅放行 index.html 里那段首屏防闪烁内联脚本),
// 并加入 'wasm-unsafe-eval'(仅允许 WebAssembly.instantiate 编译 ML-KEM-768 WASM,不放行 JS eval/Function)。
// 若 index.html 那段内联脚本内容变更,必须重新计算 sha256 并更新此处。
// style-src 暂留 'unsafe-inline'(内联 style 属性散落多处,收紧需跨文件重构,风险较高,列为后续项)。
const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; " +
    "script-src 'self' 'wasm-unsafe-eval' 'sha256-1egGLb8ogcB5rRJmFNF4mhyQvWMDWt/KZzojuSZZl5U='; " +
    "style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: blob:; connect-src 'self' ws: wss:; font-src 'self' data:; " +
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=(), interest-cohort=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload'
};
function withSecurityHeaders(res) {
  const h = new Headers(res.headers);
  for (const k in SECURITY_HEADERS) h.set(k, SECURITY_HEADERS[k]);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 处理WebSocket请求
    const upgradeHeader = request.headers.get('Upgrade');
    if (upgradeHeader && upgradeHeader === 'websocket') {
      // 安全:P1-4 CSWSH 防护 —— 浏览器跨站来源禁止驱动中继;原生客户端(无 Origin)放行。
      const origin = request.headers.get('Origin');
      if (origin) {
        let originHost = '';
        try { originHost = new URL(origin).host; } catch (e) { return new Response('Bad origin', { status: 400 }); }
        if (originHost !== url.host) return new Response('Forbidden origin', { status: 403 });
      }
      const id = env.CHAT_ROOM.idFromName('chat-room');
      const stub = env.CHAT_ROOM.get(id);
      return stub.fetch(request);
    }

    // 处理API请求
    if (url.pathname.startsWith('/api/')) {
      // 安全:P2-15 无鉴权占位处理器易被误用/遮蔽静态资源,统一返回 404。
      return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/plain', 'X-Content-Type-Options': 'nosniff' } });
    }

    // 其余全部交给 ASSETS 处理（自动支持 hash 文件名和 SPA fallback）
    return withSecurityHeaders(await env.ASSETS.fetch(request));
  }
};

export class ChatRoom {  constructor(state, env) {
    this.state = state;
    
    // 安全:P0-4 用无原型对象,杜绝房间名 '__proto__'/'constructor' 等被当普通键时的原型链注入。
    // 所有访问均为方括号/动态键、Object.keys、for...in、delete,均兼容无原型对象。
    this.clients = Object.create(null);
    this.channels = Object.create(null);
    
    this.config = {
      seenTimeout: 60000,
      debug: false
    };
    
    // 安全:P2-13 用单一 Promise 收敛初始化。构造函数与 fetch 若并发各跑一次
    // initRSAKeyPair,会生成两套 RSA 密钥:客户端可能拿到 #1 的公钥,而消息用 #2 的私钥签名
    // → 验签必失败 → 用户静默永远进不了房间。
    this.keyPairReady = this.initRSAKeyPair();
  }

  async initRSAKeyPair() {
    try {
      let stored = await this.state.storage.get('rsaKeyPair');
      if (!stored) {
        console.log('Generating new RSA keypair...');
          const keyPair = await crypto.subtle.generateKey(
          {
            name: 'RSASSA-PKCS1-v1_5',
            modulusLength: 2048,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: 'SHA-256'
          },
          true,
          ['sign', 'verify']
        );

        // 并行导出公钥和私钥以提高性能
        const [publicKeyBuffer, privateKeyBuffer] = await Promise.all([
          crypto.subtle.exportKey('spki', keyPair.publicKey),
          crypto.subtle.exportKey('pkcs8', keyPair.privateKey)
        ]);
        
        stored = {
          rsaPublic: btoa(String.fromCharCode(...new Uint8Array(publicKeyBuffer))),
          rsaPrivateData: Array.from(new Uint8Array(privateKeyBuffer)),
          createdAt: Date.now() // 记录密钥创建时间，用于后续判断是否需要轮换
        };
        
        await this.state.storage.put('rsaKeyPair', stored);
        console.log('RSA key pair generated and stored');
      }
      
      // Reconstruct the private key
      if (stored.rsaPrivateData) {
        const privateKeyBuffer = new Uint8Array(stored.rsaPrivateData);
        
        stored.rsaPrivate = await crypto.subtle.importKey(
          'pkcs8',
          privateKeyBuffer,
          {
            name: 'RSASSA-PKCS1-v1_5',
            hash: 'SHA-256'
          },
          false,
          ['sign']
        );      }
        this.keyPair = stored;
      
      // 检查密钥是否需要轮换（如果已创建超过24小时）
      if (stored.createdAt && (Date.now() - stored.createdAt > 24 * 60 * 60 * 1000)) {
        // 如果没有任何客户端，则执行密钥轮换
        if (Object.keys(this.clients).length === 0) {
          console.log('密钥已使用24小时，进行轮换...');
          await this.state.storage.delete('rsaKeyPair');
          this.keyPair = null;
          await this.initRSAKeyPair();
        } else {
          // 否则标记需要在客户端全部断开后进行轮换
          await this.state.storage.put('pendingKeyRotation', true);
        }
      }
    } catch (error) {
      console.error('Error initializing RSA key pair:', error);
      throw error;
    }
  }

  async fetch(request) {
    // Check for WebSocket upgrade
    const upgradeHeader = request.headers.get('Upgrade');
    if (!upgradeHeader || upgradeHeader !== 'websocket') {
      return new Response('Expected WebSocket Upgrade', { status: 426 });
    }

    // Ensure RSA keys are initialized
    // 安全:P2-13 先等待构造函数发起的初始化;仅当其失败(keyPair 仍为空)才重试一次
    await this.keyPairReady;
    if (!this.keyPair) {
      this.keyPairReady = this.initRSAKeyPair();
      await this.keyPairReady;
    }

    const webSocketPair = new WebSocketPair();
    const [client, server] = Object.values(webSocketPair);

    // Accept the WebSocket connection
    this.handleSession(server);

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }  // WebSocket connection event handler
  async handleSession(connection) {    connection.accept();

    // 安全:P2-14 清理不再放在最前面。cleanupOldConnections 内部有 storage I/O(await),
    // 若在此期间连接立即断开,close 事件会因监听器尚未注册而丢失 → client 记录永久泄漏、
    // 密钥轮换永不触发。改为:先建记录并注册监听器,最后再做清理。
    const clientId = generateClientId();

    if (!clientId || this.clients[clientId]) {
      this.closeConnection(connection);
      return;
    }

    // 安全:P1-2 全站连接数硬上限,超出直接拒绝
    if (Object.keys(this.clients).length >= MAX_CLIENTS) {
      this.closeConnection(connection);
      return;
    }

    logEvent('connection', clientId, 'debug');    // Store client information
    this.clients[clientId] = {
      connection: connection,
      seen: getTime(),
      key: null,
      shared: null,
      channel: null,
      tokens: RATE_BURST,
      lastRefill: getTime()
    };

    // Send RSA public key
    try {
      logEvent('sending-public-key', clientId, 'debug');
      // 安全:Phase3-2 附带 self=本连接的 clientId,让客户端知道自己的 id(原先服务端在成员
      // 列表里把自己剔除,客户端永远看不到自己,也无法判断"这条是发给我的")。
      this.sendMessage(connection, JSON.stringify({
        type: 'server-key',
        key: this.keyPair.rsaPublic,
        self: clientId
      }));
    } catch (error) {
      logEvent('sending-public-key', error, 'error');
    }    // Handle messages
    connection.addEventListener('message', async (event) => {
      const message = event.data;

      if (!isString(message) || !this.clients[clientId]) {
        return;
      }

      this.clients[clientId].seen = getTime();

      if (message === 'ping') {
        this.sendMessage(connection, 'pong');
        return;
      }

      // 安全:P1-2 令牌桶限速。放行文件传输(约 50 条/秒),但拦住持续洪泛。
      {
        const c = this.clients[clientId];
        const now = getTime();
        const elapsed = Math.max(0, now - (c.lastRefill || now));
        c.tokens = Math.min(RATE_BURST, (typeof c.tokens === 'number' ? c.tokens : RATE_BURST) + (elapsed / 1000) * RATE_PER_SEC);
        c.lastRefill = now;
        if (c.tokens < 1) {
          logEvent('rate-limit', clientId, 'error');
          this.closeConnection(connection);
          return;
        }
        c.tokens -= 1;
      }

      logEvent('message', [clientId, message], 'debug');      // Handle key exchange
      if (!this.clients[clientId].shared && message.length < 2048) {
        try {
          // Generate ECDH key pair using P-384 curve (equivalent to secp384r1)
          const keys = await crypto.subtle.generateKey(
            {
              name: 'ECDH',
              namedCurve: 'P-384'
            },
            true,
            ['deriveBits', 'deriveKey']
          );

          const publicKeyBuffer = await crypto.subtle.exportKey('raw', keys.publicKey);
          
          // Sign the public key using PKCS1 padding (compatible with original)
          const signature = await crypto.subtle.sign(
            {
              name: 'RSASSA-PKCS1-v1_5'
            },
            this.keyPair.rsaPrivate,
            publicKeyBuffer
          );

          // Convert hex string to Uint8Array for client public key
          const clientPublicKeyHex = message;
          const clientPublicKeyBytes = new Uint8Array(clientPublicKeyHex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
          
          // Import client's public key
          const clientPublicKey = await crypto.subtle.importKey(
            'raw',
            clientPublicKeyBytes,
            { name: 'ECDH', namedCurve: 'P-384' },
            false,
            []
          );

          // Derive shared secret bits (equivalent to computeSecret in Node.js)
          const sharedSecretBits = await crypto.subtle.deriveBits(
            {
              name: 'ECDH',
              public: clientPublicKey
            },
            keys.privateKey,
            384 // P-384 produces 48 bytes (384 bits)
          );          // Take bytes 8-40 (32 bytes) for AES-256 key
          this.clients[clientId].shared = new Uint8Array(sharedSecretBits).slice(8, 40);

          const response = Array.from(new Uint8Array(publicKeyBuffer))
            .map(b => b.toString(16).padStart(2, '0')).join('') + 
            '|' + btoa(String.fromCharCode(...new Uint8Array(signature)));
          
          this.sendMessage(connection, response);

        } catch (error) {
          logEvent('message-key', [clientId, error], 'error');
          this.closeConnection(connection);
        }

        return;
      }

      // Handle encrypted messages
      // 安全:P1-2 按 UTF-8 字节(非字符数)判定上限;超限显式断开而非静默丢弃
      if (this.clients[clientId].shared) {
        const byteLen = new TextEncoder().encode(message).length;
        if (byteLen > MAX_MSG_BYTES) {
          logEvent('message-too-large', [clientId, byteLen], 'error');
          this.closeConnection(connection);
          return;
        }
        this.processEncryptedMessage(clientId, message);
      }
    });    // Handle connection close
    connection.addEventListener('close', async (event) => {
      logEvent('close', [clientId, event], 'debug');

      // 安全:P0-4 记录可能已被清理路径删除;无守卫时下面解引用会抛 TypeError 中断整个
      // async 处理器,导致 clients/channels 记录永久泄漏、密钥轮换永久失效。
      const selfClient = this.clients[clientId];
      if (!selfClient) return;

      const channel = selfClient.channel;

      if (channel && this.channels[channel]) {
        const members = this.channels[channel];
        const pos = members.indexOf(clientId);
        // 安全:P0-7 indexOf 返回 -1 时 splice(-1,1) 会误删最后一名成员
        if (pos >= 0) members.splice(pos, 1);

        if (members.length === 0) {
          delete(this.channels[channel]);
        } else {
          // 安全:Phase3-2 只广播"离开"增量,不再向全员重发完整列表
          this.broadcastMemberList(channel, { leaveId: clientId });
        }
      }

      if (this.clients[clientId]) {
        delete(this.clients[clientId]);
      }
    });

    // 安全:P2-14 监听器已全部注册后再做清理(此处 await 不会丢失 close 事件)
    try {
      await this.cleanupOldConnections();
    } catch (e) {
      logEvent('cleanup-old-connections', e, 'error');
    }
  }
  // Process encrypted messages
  processEncryptedMessage(clientId, message) {
    let decrypted = null;

    try {
      decrypted = decryptMessage(message, this.clients[clientId].shared);

      logEvent('message-decrypted', [clientId, decrypted], 'debug');

      if (!isObject(decrypted) || !isString(decrypted.a)) {
        return;
      }

      const action = decrypted.a;

      if (action === 'j') {
        this.handleJoinChannel(clientId, decrypted);
      } else if (action === 'c') {
        this.handleClientMessage(clientId, decrypted);
      } else if (action === 'w') {
        this.handleChannelMessage(clientId, decrypted);
      }

    } catch (error) {
      logEvent('process-encrypted-message', [clientId, error], 'error');
    } finally {
      decrypted = null;
    }
  }
  // Handle channel join requests
  handleJoinChannel(clientId, decrypted) {
    if (!isString(decrypted.p) || this.clients[clientId].channel) {
      return;
    }

    try {
      const channel = decrypted.p;

      // 安全:P1-3 房间人数硬上限 —— 成员列表广播是 O(N²),通道广播体积随人数线性增长
      const existing = this.channels[channel];
      if (existing && existing.length >= MAX_ROOM_SIZE) {
        logEvent('room-full', [clientId, channel], 'error');
        this.closeConnection(this.clients[clientId].connection);
        return;
      }

      this.clients[clientId].channel = channel;

      if (!this.channels[channel]) {
        this.channels[channel] = [clientId];
      } else {
        this.channels[channel].push(clientId);
      }

      this.broadcastMemberList(channel, { joinId: clientId });

    } catch (error) {
      logEvent('message-join', [clientId, error], 'error');
    }
  }
  // Handle client messages
  handleClientMessage(clientId, decrypted) {
    if (!isString(decrypted.p) || !isString(decrypted.c) || !this.clients[clientId].channel) {
      return;
    }

    try {
      const channel = this.clients[clientId].channel;
      const targetClient = this.clients[decrypted.c];

      if (this.isClientInChannel(targetClient, channel)) {
        const messageObj = {
          a: 'c',
          p: decrypted.p,
          c: clientId
        };

        const encrypted = encryptMessage(messageObj, targetClient.shared);
        this.sendMessage(targetClient.connection, encrypted);

        messageObj.p = null;
      }

    } catch (error) {
      logEvent('message-client', [clientId, error], 'error');
    }
  }  // Handle channel messages
  handleChannelMessage(clientId, decrypted) {
    if (!isObject(decrypted.p) || !this.clients[clientId].channel) {
      return;
    }
    
    try {
      const channel = this.clients[clientId].channel;
      // 过滤有效的目标成员
      const validMembers = Object.keys(decrypted.p).filter(member => {
        const targetClient = this.clients[member];
        return isString(decrypted.p[member]) && this.isClientInChannel(targetClient, channel);
      });

      // 处理所有有效的目标成员
      for (const member of validMembers) {
        const targetClient = this.clients[member];
        const messageObj = {
          a: 'c',
          p: decrypted.p[member],
          c: clientId
        };        const encrypted = encryptMessage(messageObj, targetClient.shared);
        this.sendMessage(targetClient.connection, encrypted);

        messageObj.p = null;
      }

    } catch (error) {
      logEvent('message-channel', [clientId, error], 'error');
    }
  }
  // Broadcast member list to channel
  // 安全:Phase3-2 增量广播,消除 O(N²):原来每次有人进出都向房间内每名成员发"完整成员列表",
  // 单次进出产生 N 条消息 × 每条 N 个 id ≈ 36N² 字节。改为:新成员收完整列表,其余成员只收
  // 一条 l+[新id] / l-[离开id] 的增量(各 1 个 id),总量降到 O(N)。
  broadcastMemberList(channel, opts) {
    try {
      const members = this.channels[channel];
      if (!members) return;
      const joinId = opts && opts.joinId;
      const leaveId = opts && opts.leaveId;

      for (const member of members) {
        const client = this.clients[member];
        if (!this.isClientInChannel(client, channel)) continue;

        let messageObj;
        if (leaveId) {
          messageObj = { a: 'l-', p: [leaveId] };
        } else if (joinId && member !== joinId) {
          messageObj = { a: 'l+', p: [joinId] };
        } else {
          // 完整列表(新成员入房时,或无增量上下文时)
          messageObj = { a: 'l', p: members.filter((value) => value !== member) };
        }

        const encrypted = encryptMessage(messageObj, client.shared);
        this.sendMessage(client.connection, encrypted);
      }
    } catch (error) {
      logEvent('broadcast-member-list', error, 'error');
    }
  }  // Check if client is in channel
  isClientInChannel(client, channel) {
    return (
      client &&
      client.connection &&
      client.shared &&
      client.channel &&
      client.channel === channel ?
      true :
      false
    );
  }
  // Send message helper
  sendMessage(connection, message) {
    try {
      // In Cloudflare Workers, WebSocket.READY_STATE_OPEN is 1
      if (connection.readyState === 1) {
        connection.send(message);
      }
    } catch (error) {
      logEvent('sendMessage', error, 'error');
    }
  }  // Close connection helper
  closeConnection(connection) {
    try {
      connection.close();    } catch (error) {
      logEvent('closeConnection', error, 'error');
    }
  }
  
  // 连接清理方法
  async cleanupOldConnections() {
    const seenThreshold = getTime() - this.config.seenTimeout;
    const clientsToRemove = [];

    // 先收集需要移除的客户端，避免在迭代时修改对象
    for (const clientId in this.clients) {
      if (this.clients[clientId].seen < seenThreshold) {
        clientsToRemove.push(clientId);
      }
    }

    // 然后一次性移除所有过期客户端
    for (const clientId of clientsToRemove) {
      try {
        logEvent('connection-seen', clientId, 'debug');
        // 安全:P1-1 只关闭,不在此同步 delete。
        // 先删记录会让随后到达的 close 事件因"记录已消失"而早退,房间成员列表里留下僵尸 ID、
        // 房间条目永不回收。统一交由 close 处理器完成清理(现已幂等)。
        if (this.clients[clientId] && this.clients[clientId].connection) {
          this.clients[clientId].connection.close();
        }
      } catch (error) {
        logEvent('connection-seen', error, 'error');      }
    }
    
    // 如果没有任何客户端和房间，检查是否需要轮换密钥
    if (Object.keys(this.clients).length === 0 && Object.keys(this.channels).length === 0) {
      const pendingRotation = await this.state.storage.get('pendingKeyRotation');
      if (pendingRotation) {
        console.log('没有活跃客户端或房间，执行密钥轮换...');
        await this.state.storage.delete('rsaKeyPair');        await this.state.storage.delete('pendingKeyRotation');
        this.keyPair = null;
        await this.initRSAKeyPair();
      }
    }
    
    return clientsToRemove.length; // 返回清理的连接数量
  }
}

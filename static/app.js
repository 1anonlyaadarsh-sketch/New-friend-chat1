/* ===================================================================
   Friend Chat — Hacker Edition  |  app.js
   =================================================================== */

(function () {
  'use strict';

  /* ---------------------------------------------------------------
     DOM references
     --------------------------------------------------------------- */
  // Screens
  const authScreen   = document.getElementById('auth-screen');
  const joinScreen   = document.getElementById('join-screen');
  const chatScreen   = document.getElementById('chat-screen');

  // Auth elements
  const authTabs       = document.querySelectorAll('.auth-tab');
  const loginForm      = document.getElementById('login-form');
  const registerForm   = document.getElementById('register-form');
  const loginUserId    = document.getElementById('login-userid');
  const loginPassword  = document.getElementById('login-password');
  const loginError     = document.getElementById('login-error');
  const regUserId      = document.getElementById('register-userid');
  const regPassword    = document.getElementById('register-password');
  const regError       = document.getElementById('register-error');
  const regSuccess     = document.getElementById('register-success');
  const loggedInUser   = document.getElementById('logged-in-user');
  const logoutBtn      = document.getElementById('logout-btn');

  // Join elements
  const joinForm       = document.getElementById('join-form');
  const usernameInput  = document.getElementById('username');
  const roomCodeInput  = document.getElementById('room-code');
  const createRoomBtn  = document.getElementById('create-room-btn');
  const joinError      = document.getElementById('join-error');

  // Chat elements
  const leaveBtn         = document.getElementById('leave-btn');
  const roomTitle        = document.getElementById('room-title');
  const renameBtn        = document.getElementById('rename-btn');
  const renameInput      = document.getElementById('rename-input');
  const connectionStatus = document.getElementById('connection-status');
  const onlineCount      = document.getElementById('online-count');
  const messagesEl       = document.getElementById('messages');
  const typingIndicator  = document.getElementById('typing-indicator');
  const messageForm      = document.getElementById('message-form');
  const messageInput     = document.getElementById('message-input');
  const sendBtn          = messageForm.querySelector('.btn-send');

  // Install buttons
  const installBtnAuth = document.getElementById('install-btn-auth');
  const installBtnJoin = document.getElementById('install-btn-join');
  const installBtnChat = document.getElementById('install-btn-chat');

  /* ---------------------------------------------------------------
     State
     --------------------------------------------------------------- */
  let ws              = null;
  let currentRoom     = '';
  let currentUser     = '';
  let reconnectTimer  = null;
  let reconnectDelay  = 1000;
  let typingTimeout   = null;
  let isTyping        = false;
  let deferredPrompt  = null;

  /* ---------------------------------------------------------------
     Screen switching
     --------------------------------------------------------------- */
  function showScreen(screen) {
    authScreen.classList.remove('active');
    joinScreen.classList.remove('active');
    chatScreen.classList.remove('active');
    screen.classList.add('active');
  }

  /* ---------------------------------------------------------------
     Auth — Tab switching
     --------------------------------------------------------------- */
  authTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      authTabs.forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');

      if (tab.dataset.tab === 'login') {
        loginForm.classList.remove('hidden');
        registerForm.classList.add('hidden');
      } else {
        loginForm.classList.add('hidden');
        registerForm.classList.remove('hidden');
      }

      // Clear errors / success
      loginError.classList.add('hidden');
      regError.classList.add('hidden');
      regSuccess.classList.add('hidden');
    });
  });

  /* ---------------------------------------------------------------
     Auth — Login
     --------------------------------------------------------------- */
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');

    const userId   = loginUserId.value.trim();
    const password = loginPassword.value;

    if (!userId || !password) return;

    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, password: password })
      });

      const data = await res.json();

      if (!res.ok) {
        loginError.textContent = data.error || 'Login failed';
        loginError.classList.remove('hidden');
        return;
      }

      // Store token and user_id
      localStorage.setItem('token', data.token);
      localStorage.setItem('user_id', data.user_id);

      transitionToJoinScreen(data.user_id);
    } catch (err) {
      loginError.textContent = 'Network error — try again';
      loginError.classList.remove('hidden');
    }
  });

  /* ---------------------------------------------------------------
     Auth — Register
     --------------------------------------------------------------- */
  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    regError.classList.add('hidden');
    regSuccess.classList.add('hidden');

    const userId   = regUserId.value.trim();
    const password = regPassword.value;

    if (!userId || !password) return;

    try {
      const res = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, password: password })
      });

      const data = await res.json();

      if (!res.ok) {
        regError.textContent = data.error || 'Registration failed';
        regError.classList.remove('hidden');
        return;
      }

      regSuccess.textContent = 'Account created! Switching to login…';
      regSuccess.classList.remove('hidden');

      // Auto-fill login and switch tab after a short delay
      setTimeout(() => {
        loginUserId.value = userId;
        loginPassword.value = '';
        authTabs.forEach((t) => t.classList.remove('active'));
        authTabs[0].classList.add('active');
        loginForm.classList.remove('hidden');
        registerForm.classList.add('hidden');
        regSuccess.classList.add('hidden');
      }, 1500);
    } catch (err) {
      regError.textContent = 'Network error — try again';
      regError.classList.remove('hidden');
    }
  });

  /* ---------------------------------------------------------------
     Auth — Token check on load
     --------------------------------------------------------------- */
  async function checkExistingToken() {
    const token  = localStorage.getItem('token');
    const userId = localStorage.getItem('user_id');

    if (!token || !userId) return;

    try {
      const res = await fetch(`/api/me?token=${encodeURIComponent(token)}`);
      if (!res.ok) {
        // Token invalid — clear
        localStorage.removeItem('token');
        localStorage.removeItem('user_id');
        return;
      }

      const data = await res.json();
      transitionToJoinScreen(data.user_id || userId);
    } catch (err) {
      // Network error, stay on auth screen
    }
  }

  /* ---------------------------------------------------------------
     Auth — Transition to join screen
     --------------------------------------------------------------- */
  function transitionToJoinScreen(userId) {
    loggedInUser.textContent = userId;

    // Pre-fill display name if empty
    if (!usernameInput.value) {
      const saved = localStorage.getItem('username');
      usernameInput.value = saved || userId;
    }

    showScreen(joinScreen);
  }

  /* ---------------------------------------------------------------
     Auth — Logout
     --------------------------------------------------------------- */
  logoutBtn.addEventListener('click', () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user_id');
    loginUserId.value = '';
    loginPassword.value = '';
    showScreen(authScreen);
  });

  /* ---------------------------------------------------------------
     PWA — Service Worker registration
     --------------------------------------------------------------- */
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('SW registration failed:', err);
    });
  }

  /* ---------------------------------------------------------------
     PWA — Install prompt
     --------------------------------------------------------------- */
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBtnAuth.classList.remove('hidden');
    installBtnJoin.classList.remove('hidden');
    installBtnChat.classList.remove('hidden');
  });

  function handleInstallClick() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then((result) => {
      deferredPrompt = null;
      installBtnAuth.classList.add('hidden');
      installBtnJoin.classList.add('hidden');
      installBtnChat.classList.add('hidden');
    });
  }

  installBtnAuth.addEventListener('click', handleInstallClick);
  installBtnJoin.addEventListener('click', handleInstallClick);
  installBtnChat.addEventListener('click', handleInstallClick);

  // Hide install buttons if already installed
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installBtnAuth.classList.add('hidden');
    installBtnJoin.classList.add('hidden');
    installBtnChat.classList.add('hidden');
  });

  // Check if already in standalone mode
  if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone) {
    installBtnAuth.classList.add('hidden');
    installBtnJoin.classList.add('hidden');
    installBtnChat.classList.add('hidden');
  }

  /* ---------------------------------------------------------------
     Room code utilities
     --------------------------------------------------------------- */
  const adjectives = ['cool','fast','lazy','wild','dark','bright','silent','bold','epic','neon',
                      'chill','rad','funky','swift','fierce','cosmic','mystic','turbo','stealth','phantom'];
  const nouns      = ['fox','wolf','hawk','bear','lynx','cobra','raven','tiger','shark','viper',
                      'ghost','ninja','cyber','pixel','blade','storm','flash','orbit','spark','glitch'];

  function generateRoomCode() {
    const adj  = adjectives[Math.floor(Math.random() * adjectives.length)];
    const noun = nouns[Math.floor(Math.random() * nouns.length)];
    const num  = Math.floor(Math.random() * 900) + 100;
    return `${adj}-${noun}-${num}`;
  }

  function normalizeRoomCode(code) {
    return code.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-_]/g, '');
  }

  createRoomBtn.addEventListener('click', () => {
    roomCodeInput.value = generateRoomCode();
  });

  /* ---------------------------------------------------------------
     Join screen — form submit
     --------------------------------------------------------------- */
  function showJoinError(msg) {
    joinError.textContent = msg;
    joinError.classList.remove('hidden');
  }

  function clearJoinError() {
    joinError.classList.add('hidden');
  }

  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    clearJoinError();

    const name = usernameInput.value.trim();
    const code = normalizeRoomCode(roomCodeInput.value);

    if (!name) { showJoinError('Enter a display name'); return; }
    if (!code) { showJoinError('Enter or generate a room code'); return; }
    if (name.length > 24)  { showJoinError('Name too long (max 24)'); return; }
    if (code.length > 32)  { showJoinError('Room code too long (max 32)'); return; }

    roomCodeInput.value = code;
    localStorage.setItem('username', name);

    currentUser = name;
    currentRoom = code;
    roomTitle.textContent = code;

    connectWebSocket();
    showScreen(chatScreen);
  });

  /* ---------------------------------------------------------------
     Leave room
     --------------------------------------------------------------- */
  leaveBtn.addEventListener('click', () => {
    disconnectWebSocket();
    messagesEl.innerHTML = '';
    disableInput();
    showScreen(joinScreen);
  });

  /* ---------------------------------------------------------------
     Room rename
     --------------------------------------------------------------- */
  renameBtn.addEventListener('click', () => {
    renameInput.value = roomTitle.textContent;
    roomTitle.classList.add('hidden');
    renameBtn.classList.add('hidden');
    renameInput.classList.remove('hidden');
    renameInput.focus();
    renameInput.select();
  });

  function commitRename() {
    const newName = renameInput.value.trim();
    renameInput.classList.add('hidden');
    roomTitle.classList.remove('hidden');
    renameBtn.classList.remove('hidden');

    if (newName && newName !== roomTitle.textContent && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'rename_room', name: newName }));
    }
  }

  function cancelRename() {
    renameInput.classList.add('hidden');
    roomTitle.classList.remove('hidden');
    renameBtn.classList.remove('hidden');
  }

  renameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitRename();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelRename();
    }
  });

  renameInput.addEventListener('blur', () => {
    // Small delay so keydown Escape fires first
    setTimeout(() => {
      if (!renameInput.classList.contains('hidden')) {
        commitRename();
      }
    }, 100);
  });

  /* ---------------------------------------------------------------
     WebSocket — connect
     --------------------------------------------------------------- */
  function connectWebSocket() {
    if (ws) disconnectWebSocket();

    setStatus('connecting', 'Connecting…');

    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const token = localStorage.getItem('token') || '';
    const url   = `${proto}://${location.host}/ws/${encodeURIComponent(currentRoom)}?username=${encodeURIComponent(currentUser)}&token=${encodeURIComponent(token)}`;

    ws = new WebSocket(url);

    ws.addEventListener('open', () => {
      setStatus('connected', 'Connected');
      enableInput();
      reconnectDelay = 1000;
      ws.send(JSON.stringify({ type: 'join', username: currentUser }));
    });

    ws.addEventListener('message', (event) => {
      handleMessage(event.data);
    });

    ws.addEventListener('close', (event) => {
      setStatus('disconnected', 'Disconnected');
      disableInput();

      // Only reconnect if we're still on chat screen
      if (chatScreen.classList.contains('active')) {
        scheduleReconnect();
      }
    });

    ws.addEventListener('error', () => {
      // Will fire close after this
    });
  }

  /* ---------------------------------------------------------------
     WebSocket — disconnect
     --------------------------------------------------------------- */
  function disconnectWebSocket() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws) {
      ws.close();
      ws = null;
    }
  }

  /* ---------------------------------------------------------------
     WebSocket — reconnect
     --------------------------------------------------------------- */
  function scheduleReconnect() {
    if (reconnectTimer) return;
    setStatus('connecting', `Reconnecting in ${Math.round(reconnectDelay / 1000)}s…`);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      reconnectDelay = Math.min(reconnectDelay * 2, 30000);
      connectWebSocket();
    }, reconnectDelay);
  }

  /* ---------------------------------------------------------------
     WebSocket — handle incoming messages
     --------------------------------------------------------------- */
  function handleMessage(raw) {
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      return;
    }

    switch (data.type) {
      case 'message':
        appendMessage(data.username, data.text, data.time, data.username === currentUser);
        break;

      case 'history':
        messagesEl.innerHTML = '';
        if (data.display_name) {
          roomTitle.textContent = data.display_name;
        }
        if (Array.isArray(data.messages)) {
          data.messages.forEach((m) => {
            appendMessage(m.username, m.text, m.time, m.username === currentUser);
          });
        }
        break;

      case 'system':
        appendSystem(data.text);
        break;

      case 'users':
        updateOnline(data.users ? data.users.length : 0);
        break;

      case 'typing':
        showTyping(data.username);
        break;

      case 'room_renamed':
        roomTitle.textContent = data.name || currentRoom;
        break;

      default:
        break;
    }
  }

  /* ---------------------------------------------------------------
     Chat — append message bubble
     --------------------------------------------------------------- */
  function appendMessage(username, text, time, isMine) {
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + (isMine ? 'mine' : 'theirs');

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.textContent = text;

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    meta.textContent = (isMine ? '' : username + ' · ') + formatTime(time);

    wrap.appendChild(bubble);
    wrap.appendChild(meta);
    messagesEl.appendChild(wrap);

    scrollToBottom();
  }

  /* ---------------------------------------------------------------
     Chat — append system message
     --------------------------------------------------------------- */
  function appendSystem(text) {
    const div = document.createElement('div');
    div.className = 'msg-system';
    div.textContent = text;
    messagesEl.appendChild(div);
    scrollToBottom();
  }

  /* ---------------------------------------------------------------
     Chat — send message
     --------------------------------------------------------------- */
  messageForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = messageInput.value.trim();
    if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;

    ws.send(JSON.stringify({ type: 'message', text: text }));
    messageInput.value = '';
    isTyping = false;
  });

  /* ---------------------------------------------------------------
     Chat — typing indicator
     --------------------------------------------------------------- */
  messageInput.addEventListener('input', () => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    if (!isTyping) {
      isTyping = true;
      ws.send(JSON.stringify({ type: 'typing' }));
    }

    if (typingTimeout) clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
      isTyping = false;
    }, 3000);
  });

  function showTyping(username) {
    typingIndicator.textContent = `${username} is typing…`;
    typingIndicator.classList.remove('hidden');

    clearTimeout(typingIndicator._timer);
    typingIndicator._timer = setTimeout(() => {
      typingIndicator.classList.add('hidden');
    }, 3000);
  }

  /* ---------------------------------------------------------------
     Helpers
     --------------------------------------------------------------- */
  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function formatTime(ts) {
    return ts || '';
  }

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function setStatus(cls, text) {
    connectionStatus.className = 'status ' + cls;
    connectionStatus.textContent = text;
  }

  function updateOnline(count) {
    onlineCount.textContent = count + ' online';
  }

  function enableInput() {
    messageInput.disabled = false;
    sendBtn.disabled = false;
    messageInput.focus();
  }

  function disableInput() {
    messageInput.disabled = true;
    sendBtn.disabled = true;
  }

  /* ---------------------------------------------------------------
     Init — pre-fill from localStorage, check token
     --------------------------------------------------------------- */
  (function init() {
    // Restore saved username
    const savedUser = localStorage.getItem('username');
    if (savedUser) usernameInput.value = savedUser;

    // Pre-fill room code from URL hash
    if (location.hash && location.hash.length > 1) {
      roomCodeInput.value = normalizeRoomCode(decodeURIComponent(location.hash.slice(1)));
    }

    // Check existing auth token
    checkExistingToken();
  })();
})();

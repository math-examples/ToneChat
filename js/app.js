(function () {
  'use strict';

  var NS = window.ToneChat;
  var P = NS.protocol;
  var A = NS.audio;
  var T = NS.i18n.t;

  var MAX_ATTEMPTS = 3;
  var ACK_TIMEOUT_MS = 3500;
  var NAME_MAX_BYTES = 24;

  function $(id) { return document.getElementById(id); }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  var els = {
    nameForm: $('name-form'),
    nameInput: $('name-input'),
    connectBtn: $('connect-btn'),
    allowMic: $('allow-mic'),
    permBack: $('perm-back'),
    leave: $('leave-btn'),
    peerName: $('peer-name'),
    pill: $('pill'),
    notice: $('notice'),
    retry: $('retry-connect'),
    empty: $('empty'),
    messages: $('messages'),
    composerForm: $('composer-form'),
    composer: $('composer'),
    counter: $('counter'),
    sendBtn: $('send-btn'),
    permNotice: null
  };

  var state = {
    name: '',
    peer: '',
    connected: false,
    busy: false,
    sendSeq: 0,
    recvSeq: null,
    messages: [],
    nextId: 1,
    pendingAck: null,
    pill: 'connecting',
    pillTimer: null,
    noticeTimer: null
  };

  function showScreen(name) {
    ['welcome', 'permission', 'chat'].forEach(function (n) {
      $('screen-' + n).hidden = (n !== name);
    });
  }

  function showNotice(text) {
    els.notice.textContent = text;
    els.notice.hidden = false;
    clearTimeout(state.noticeTimer);
    state.noticeTimer = setTimeout(function () { els.notice.hidden = true; }, 5000);
  }

  function hideNotice() {
    clearTimeout(state.noticeTimer);
    els.notice.hidden = true;
  }

  function renderPill() {
    els.pill.textContent = T('pill_' + state.pill);
    els.pill.setAttribute('data-state', state.pill);
  }

  function setPill(key) {
    state.pill = key;
    clearTimeout(state.pillTimer);
    renderPill();
    if ((key === 'delivered' || key === 'failed') && state.connected) {
      state.pillTimer = setTimeout(function () { setPill('listening'); }, 2500);
    }
  }

  function renderPeer() {
    els.peerName.textContent = state.peer || '';
  }

  function statusText(m) {
    if (m.status === 'sending') return T('statusSending');
    if (m.status === 'retrying') return T('statusRetrying', { n: m.attempt, max: MAX_ATTEMPTS });
    if (m.status === 'delivered') return T('statusDelivered');
    if (m.status === 'failed') return T('statusFailed');
    return '';
  }

  function renderMessages() {
    var list = els.messages;
    list.textContent = '';
    els.empty.hidden = state.messages.length > 0;

    state.messages.forEach(function (m) {
      var li = document.createElement('li');
      li.className = 'bubble-row ' + m.dir;

      var bubble = document.createElement('div');
      bubble.className = 'bubble';
      bubble.textContent = m.text;
      li.appendChild(bubble);

      if (m.dir === 'out') {
        var meta = document.createElement('div');
        meta.className = 'meta';
        meta.setAttribute('data-status', m.status);
        meta.textContent = statusText(m);
        li.appendChild(meta);

        if (m.status === 'failed') {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chip-btn';
          btn.textContent = T('resend');
          btn.addEventListener('click', function () { dispatch(m.text); });
          li.appendChild(btn);
        }
      }
      list.appendChild(li);
    });

    list.scrollTop = list.scrollHeight;
  }

  function addMessage(dir, text) {
    var m = {
      id: state.nextId++,
      dir: dir,
      text: text,
      status: dir === 'in' ? 'received' : 'sending',
      attempt: 1
    };
    state.messages.push(m);
    renderMessages();
    return m;
  }

  function updateComposer() {
    var value = els.composer.value;
    var left = P.MAX_PAYLOAD - P.encodeText(value).length;
    els.counter.textContent = T('bytesLeft', { n: left });
    els.counter.setAttribute('data-over', left < 0 ? 'true' : 'false');
    els.sendBtn.disabled = state.busy || !state.connected || value.trim() === '' || left < 0;
  }

  // Sends a frame and waits for a matching ACK, retrying up to MAX_ATTEMPTS times.
  // Resolves with the ACK frame, or null if every attempt failed.
  function sendReliable(type, seq, payload, onAttempt) {
    var attempt = 1;

    function once() {
      if (onAttempt) onAttempt(attempt);

      var ackPromise = new Promise(function (resolve) {
        state.pendingAck = { seq: seq, resolve: resolve };
      });

      return A.send(P.encodeFrame(type, seq, payload)).then(function () {
        return Promise.race([
          ackPromise,
          sleep(ACK_TIMEOUT_MS).then(function () { return null; })
        ]);
      }, function () {
        return null;
      }).then(function (ack) {
        state.pendingAck = null;
        if (ack) return ack;
        if (attempt >= MAX_ATTEMPTS) return null;
        attempt += 1;
        return sleep(400 + Math.random() * 800).then(once);
      });
    }

    return once();
  }

  function replyAck(seq, payload) {
    A.send(P.encodeFrame(P.TYPE.ACK, seq, payload || new Uint8Array(0))).catch(function () {});
  }

  function connect() {
    state.connected = false;
    els.retry.hidden = true;
    hideNotice();
    setPill('connecting');
    state.sendSeq = 0;
    state.recvSeq = null;

    return sendReliable(P.TYPE.HELLO, 0, P.encodeText(state.name), null).then(function (ack) {
      if (ack) {
        state.connected = true;
        state.peer = P.decodeText(ack.payload) || T('peerDefault');
        renderPeer();
        setPill('listening');
      } else if (state.connected) {
        setPill('listening');
      } else {
        setPill('failed');
        showNotice(T('connectFailed'));
        els.retry.hidden = false;
      }
      updateComposer();
    });
  }

  function onFrame(f) {
    if (f.type === P.TYPE.ACK) {
      var p = state.pendingAck;
      if (p && p.seq === f.seq) {
        state.pendingAck = null;
        p.resolve(f);
      }
      return;
    }

    if (f.type === P.TYPE.HELLO) {
      state.peer = P.decodeText(f.payload) || T('peerDefault');
      state.sendSeq = 0;
      state.recvSeq = null;
      state.connected = true;
      renderPeer();
      els.retry.hidden = true;
      hideNotice();
      setPill('listening');
      updateComposer();
      replyAck(f.seq, P.encodeText(state.name));
      return;
    }

    if (f.type === P.TYPE.DATA) {
      // Duplicate frames (a repeated send after a lost ACK) are acknowledged but not shown again.
      if (state.recvSeq !== f.seq) {
        state.recvSeq = f.seq;
        addMessage('in', P.decodeText(f.payload));
      }
      replyAck(f.seq, null);
    }
  }

  function dispatch(text) {
    text = (text || '').trim();
    var bytes = P.encodeText(text);
    if (!text || state.busy || !state.connected || bytes.length > P.MAX_PAYLOAD) return;

    state.busy = true;
    els.composer.value = '';
    var msg = addMessage('out', text);
    var seq = state.sendSeq;
    updateComposer();

    return sendReliable(P.TYPE.DATA, seq, bytes, function (n) {
      msg.attempt = n;
      msg.status = n > 1 ? 'retrying' : 'sending';
      setPill(n > 1 ? 'retrying' : 'sending');
      renderMessages();
    }).then(function (ack) {
      state.sendSeq ^= 1;
      msg.status = ack ? 'delivered' : 'failed';
      state.busy = false;
      setPill(ack ? 'delivered' : 'failed');
      renderMessages();
      updateComposer();
    });
  }

  function errorKey(e) {
    var code = e && e.code;
    if (code === 'unsupported') return 'errUnsupported';
    if (code === 'https') return 'errHttps';
    if (code === 'denied') return 'errDenied';
    if (code === 'nomic') return 'errNoMic';
    return 'errMic';
  }

  function onAllowMic() {
    els.allowMic.disabled = true;
    els.permNotice.hidden = true;

    A.init().then(function () {
      els.allowMic.disabled = false;
      A.setListener(onFrame);
      state.messages = [];
      renderMessages();
      renderPeer();
      showScreen('chat');
      return connect();
    }, function (e) {
      els.allowMic.disabled = false;
      els.permNotice.textContent = T(errorKey(e));
      els.permNotice.hidden = false;
    }).catch(function () {});
  }

  function leave() {
    A.stop();
    state.connected = false;
    state.peer = '';
    state.busy = false;
    state.messages = [];
    state.pendingAck = null;
    state.sendSeq = 0;
    state.recvSeq = null;
    clearTimeout(state.pillTimer);
    els.composer.value = '';
    els.retry.hidden = true;
    setPill('connecting');
    renderMessages();
    renderPeer();
    hideNotice();
    updateComposer();
    showScreen('welcome');
  }

  function init() {
    els.permNotice = document.createElement('p');
    els.permNotice.className = 'notice';
    els.permNotice.setAttribute('role', 'alert');
    els.permNotice.hidden = true;
    els.allowMic.parentNode.insertBefore(els.permNotice, els.allowMic);

    els.nameInput.addEventListener('input', function () {
      els.connectBtn.disabled = els.nameInput.value.trim() === '';
    });

    els.nameForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = P.fitUtf8(els.nameInput.value.trim(), NAME_MAX_BYTES);
      if (!name) return;
      state.name = name;
      showScreen('permission');
    });

    els.permBack.addEventListener('click', function () { showScreen('welcome'); });
    els.allowMic.addEventListener('click', onAllowMic);
    els.leave.addEventListener('click', leave);
    els.retry.addEventListener('click', function () { connect(); });

    els.composer.addEventListener('input', updateComposer);
    els.composerForm.addEventListener('submit', function (e) {
      e.preventDefault();
      dispatch(els.composer.value);
    });

    document.addEventListener('tonechat:langchange', function () {
      renderPill();
      renderMessages();
      updateComposer();
    });

    renderPill();
    renderMessages();
    updateComposer();
  }

  init();
})();

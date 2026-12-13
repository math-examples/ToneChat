(function () {
  'use strict';

  var NS = (window.ToneChat = window.ToneChat || {});
  var STORAGE_KEY = 'tonechat.lang';

  var DICT = {
    en: {
      docTitle: 'ToneChat',
      brand: 'ToneChat',
      langToggle: '中文',
      welcomeTitle: 'Say it with sound',
      welcomeLead: 'Send short messages to nearby phones. No Wi-Fi, no mobile data, no Bluetooth.',
      nameLabel: 'Your display name',
      namePlaceholder: 'How nearby phones will see you',
      connect: 'Connect',
      permTitle: 'Allow microphone',
      permBody: 'ToneChat needs the microphone to hear the sound tones that carry your messages.',
      permPoint1: 'Audio is decoded in real time and never recorded.',
      permPoint2: 'Nothing is saved or uploaded. Messages stay on this phone.',
      permPoint3: 'Leave the chat at any time to stop listening.',
      permAllow: 'Allow microphone',
      back: 'Back',
      leave: 'Leave',
      peerLabel: 'Chatting with',
      peerDefault: 'Friend',
      retry: 'Try again',
      emptyState: 'Messages appear here and disappear when you leave the chat.',
      composerPlaceholder: 'Type a short message',
      sendBySound: 'Send by sound',
      bytesLeft: '{n} bytes left',
      pill_connecting: 'Connecting…',
      pill_listening: 'Listening…',
      pill_sending: 'Sending…',
      pill_retrying: 'Retrying…',
      pill_delivered: 'Delivered',
      pill_failed: 'Failed',
      statusSending: 'Sending…',
      statusRetrying: 'Retrying ({n}/{max})…',
      statusDelivered: 'Delivered',
      statusFailed: 'Not delivered',
      resend: 'Resend',
      connectFailed: 'Could not connect. Hold the phones close together and try again.',
      errUnsupported: 'This browser cannot use the microphone. Try Safari on iPhone or Chrome on Android.',
      errHttps: 'The microphone needs a secure (HTTPS) address.',
      errDenied: 'Microphone access was denied. Enable it in your browser settings to continue.',
      errNoMic: 'No microphone was found on this device.',
      errMic: 'The microphone could not be opened. Please try again.'
    },
    zh: {
      docTitle: '声语 ToneChat',
      brand: '声语',
      langToggle: 'EN',
      welcomeTitle: '用声音说话',
      welcomeLead: '向附近的手机发送短消息。无需 Wi-Fi、移动数据或蓝牙。',
      nameLabel: '你的昵称',
      namePlaceholder: '附近的手机会看到这个昵称',
      connect: '连接',
      permTitle: '允许使用麦克风',
      permBody: '声语需要麦克风来听取承载消息的声音信号。',
      permPoint1: '音频仅被实时解码，不会被录制。',
      permPoint2: '不会保存或上传任何内容，消息只留在这部手机上。',
      permPoint3: '随时离开聊天即可停止聆听。',
      permAllow: '允许使用麦克风',
      back: '返回',
      leave: '离开',
      peerLabel: '聊天对象',
      peerDefault: '朋友',
      retry: '重试',
      emptyState: '消息会显示在这里，离开聊天后即消失。',
      composerPlaceholder: '输入简短的消息',
      sendBySound: '通过声音发送',
      bytesLeft: '剩余 {n} 字节',
      pill_connecting: '连接中…',
      pill_listening: '正在聆听…',
      pill_sending: '发送中…',
      pill_retrying: '重试中…',
      pill_delivered: '已送达',
      pill_failed: '失败',
      statusSending: '发送中…',
      statusRetrying: '重试中（{n}/{max}）…',
      statusDelivered: '已送达',
      statusFailed: '未送达',
      resend: '重新发送',
      connectFailed: '无法连接。请将两部手机靠近后重试。',
      errUnsupported: '此浏览器无法使用麦克风。iPhone 请使用 Safari，Android 请使用 Chrome。',
      errHttps: '麦克风需要安全连接（HTTPS）。',
      errDenied: '麦克风权限被拒绝。请在浏览器设置中开启后继续。',
      errNoMic: '此设备上未找到麦克风。',
      errMic: '无法打开麦克风，请重试。'
    }
  };

  var current = 'en';

  function readSaved() {
    try {
      var v = window.localStorage.getItem(STORAGE_KEY);
      return v === 'en' || v === 'zh' ? v : null;
    } catch (e) {
      return null;
    }
  }

  function saveLang(lang) {
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch (e) {
      /* storage unavailable (private mode); the choice simply lasts this visit */
    }
  }

  function detectBrowserLang() {
    var list = (navigator.languages && navigator.languages.length)
      ? navigator.languages
      : [navigator.language || 'en'];
    return /^zh/i.test(list[0] || '') ? 'zh' : 'en';
  }

  function t(key, vars) {
    var dict = DICT[current] || DICT.en;
    var s = dict[key] !== undefined ? dict[key] : (DICT.en[key] !== undefined ? DICT.en[key] : key);
    if (vars) {
      s = s.replace(/\{(\w+)\}/g, function (m, name) {
        return vars[name] !== undefined ? String(vars[name]) : m;
      });
    }
    return s;
  }

  function apply() {
    document.documentElement.lang = current === 'zh' ? 'zh-Hans' : 'en';
    document.title = t('docTitle');

    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    document.querySelectorAll('[data-i18n-aria-label]').forEach(function (el) {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria-label')));
    });

    document.dispatchEvent(new CustomEvent('tonechat:langchange', { detail: { lang: current } }));
  }

  function setLang(lang, persist) {
    current = lang === 'zh' ? 'zh' : 'en';
    if (persist) saveLang(current);
    apply();
  }

  function toggle() {
    setLang(current === 'zh' ? 'en' : 'zh', true);
  }

  current = readSaved() || detectBrowserLang();

  var toggleBtn = document.getElementById('lang-toggle');
  if (toggleBtn) toggleBtn.addEventListener('click', toggle);

  apply();

  NS.i18n = Object.freeze({
    t: t,
    getLang: function () { return current; },
    toggle: toggle
  });
})();

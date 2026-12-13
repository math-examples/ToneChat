(function () {
  'use strict';

  var NS = (window.ToneChat = window.ToneChat || {});
  var P = NS.protocol;

  var SYMBOL_S = P.SYMBOL_MS / 1000;
  var AMP = 0.6;
  var TAIL_MS = 250;        // silence after our own tones before listening again
  var DOMINANCE = 0.6;      // dominant tone must hold at least 60% of total energy
  var MIN_POWER = 5e-6;     // estimated energy floor (tune on real devices)
  var HUNT = 0;
  var DATA = 1;

  var ctx = null;
  var stream = null;
  var source = null;
  var proc = null;
  var muteOut = null;
  var ready = false;
  var listener = null;

  var sr = 48000;
  var SYM = 3840;
  var HALF = 1920;
  var HOP = 480;
  var CAP = 0;
  var ring = null;
  var total = 0;

  var state = HUNT;
  var nextEval = 0;
  var syncRun = 0;
  var syncS = null;
  var dataStart = 0;
  var k = 0;
  var nibbles = [];
  var rx = [];

  var muted = false;
  var pending = 0;
  var queue = Promise.resolve();

  function makeError(code) {
    var e = new Error(code);
    e.code = code;
    return e;
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function micErrorCode(e) {
    var name = e && e.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
    if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'nomic';
    return 'mic';
  }

  function teardown() {
    try {
      if (proc) { proc.onaudioprocess = null; proc.disconnect(); }
      if (source) source.disconnect();
      if (muteOut) muteOut.disconnect();
    } catch (e) { /* already disconnected */ }
    if (stream) {
      stream.getTracks().forEach(function (track) { track.stop(); });
    }
    if (ctx) {
      ctx.close().catch(function () {});
    }
    ctx = null;
    stream = null;
    source = null;
    proc = null;
    muteOut = null;
    ring = null;
    ready = false;
    muted = false;
    pending = 0;
    queue = Promise.resolve();
  }

  function resetHunt(nextPos) {
    state = HUNT;
    syncRun = 0;
    syncS = null;
    nibbles = [];
    rx = [];
    nextEval = nextPos;
  }

  function setupDecoder() {
    sr = ctx.sampleRate;
    SYM = Math.round(sr * P.SYMBOL_MS / 1000);
    HALF = Math.round(SYM / 2);
    HOP = Math.round(sr * 0.01);
    CAP = SYM * 8;
    ring = new Float32Array(CAP);
    total = 0;

    source = ctx.createMediaStreamSource(stream);
    proc = ctx.createScriptProcessor(4096, 1, 1);
    muteOut = ctx.createGain();
    muteOut.gain.value = 0;   // keeps the processor running without playing the mic

    proc.onaudioprocess = function (ev) {
      onAudio(ev.inputBuffer.getChannelData(0));
    };
    source.connect(proc);
    proc.connect(muteOut);
    muteOut.connect(ctx.destination);

    resetHunt(SYM);
  }

  function init() {
    if (ready) return Promise.resolve();

    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(makeError('unsupported'));
    }
    if (window.isSecureContext === false) {
      return Promise.reject(makeError('https'));
    }

    // Start the permission request synchronously, inside the user's tap.
    var micPromise = navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    ctx = new AC();

    return micPromise.then(function (s) {
      stream = s;
      return ctx.resume();
    }, function (e) {
      throw makeError(micErrorCode(e));
    }).then(function () {
      setupDecoder();
      ready = true;
    }, function (e) {
      teardown();
      throw (e && e.code) ? e : makeError('mic');
    });
  }

  function setListener(fn) {
    listener = typeof fn === 'function' ? fn : null;
  }

  // Goertzel power of each of the 17 tones over the 80 ms window ending at `end`.
  function powers(end) {
    var out = new Float64Array(17);
    var start = end - SYM;
    for (var t = 0; t < 17; t++) {
      var c = 2 * Math.cos(2 * Math.PI * P.FREQS[t] / sr);
      var s1 = 0;
      var s2 = 0;
      for (var i = 0; i < SYM; i++) {
        var s0 = ring[(start + i) % CAP] + c * s1 - s2;
        s2 = s1;
        s1 = s0;
      }
      out[t] = (s1 * s1 + s2 * s2 - c * s1 * s2) / (SYM * SYM);
    }
    return out;
  }

  // Returns the symbol index (0..16) if one tone clearly dominates, otherwise -1.
  function classify(p) {
    var sum = 0;
    var best = 0;
    var idx = -1;
    for (var i = 0; i < 17; i++) {
      sum += p[i];
      if (p[i] > best) { best = p[i]; idx = i; }
    }
    if (sum < MIN_POWER || best < sum * DOMINANCE) return -1;
    return idx;
  }

  function enterData() {
    state = DATA;
    dataStart = syncS + P.PREAMBLE_SYMBOLS * SYM;
    k = 0;
    nibbles = [];
    rx = [];
  }

  // Searches for the SYNC preamble. Works on windows ending at position e.
  function hunt(e) {
    if (syncS !== null) {
      var chkEnd = syncS + (P.PREAMBLE_SYMBOLS - 1) * SYM + HALF;
      if (e >= chkEnd) {
        if (classify(powers(chkEnd)) === P.SYNC_SYMBOL) {
          enterData();
        } else {
          syncS = null;
          syncRun = 0;
        }
        return;
      }
    }

    var c = classify(powers(e));
    if (c === P.SYNC_SYMBOL) {
      syncRun += 1;
      if (syncRun === 3 && syncS === null) {
        // The first SYNC-dominant window ends roughly half a symbol after the preamble starts.
        syncS = (e - 2 * HOP) - HALF;
      }
    } else {
      syncRun = 0;
    }
  }

  // Decodes the symbol whose window ends at e while in the DATA state.
  function dataStep(e) {
    var c = classify(powers(e));
    k += 1;

    if (c < 0 || c === P.SYNC_SYMBOL) {
      resetHunt(e + HOP);
      return;
    }

    nibbles.push(c);
    if (nibbles.length < 2) return;

    rx.push((nibbles[0] << 4) | nibbles[1]);
    nibbles = [];

    if (rx.length === P.HEADER_LEN) {
      var len = rx[3];
      if (rx[0] !== P.MAGIC || len > P.MAX_PAYLOAD || !P.isValidType(rx[1])) {
        resetHunt(e + HOP);
        return;
      }
    }

    if (rx.length >= P.HEADER_LEN && rx.length === P.HEADER_LEN + rx[3] + P.CRC_LEN) {
      var frame = P.parseFrame(Uint8Array.from(rx));
      resetHunt(e + HOP);
      if (frame && listener) listener(frame);
    }
  }

  function run() {
    while (!muted && ctx) {
      if (state === HUNT) {
        if (nextEval > total) break;
        hunt(nextEval);
        nextEval += HOP;
      } else {
        var e = dataStart + (k + 1) * SYM;
        if (e > total) break;
        dataStep(e);
      }
    }
  }

  function onAudio(input) {
    var n = input.length;
    for (var i = 0; i < n; i++) {
      ring[(total + i) % CAP] = input[i];
    }
    total += n;
    if (muted) return;
    run();
  }

  // Plays one frame as tones. Resolves once the tones have finished playing.
  function play(frameBytes) {
    if (!ctx) return Promise.reject(makeError('notready'));
    return ctx.resume().then(function () {
      if (!ctx) throw makeError('notready');

      var symbols = P.buildSymbols(frameBytes);
      var start = ctx.currentTime + 0.1;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();

      osc.type = 'sine';
      gain.gain.setValueAtTime(0, start);

      for (var i = 0; i < symbols.length; i++) {
        var t0 = start + i * SYMBOL_S;
        var t1 = t0 + SYMBOL_S;
        osc.frequency.setValueAtTime(P.FREQS[symbols[i]], t0);
        gain.gain.setValueAtTime(0, t0);
        gain.gain.linearRampToValueAtTime(AMP, t0 + 0.004);
        gain.gain.setValueAtTime(AMP, t1 - 0.004);
        gain.gain.linearRampToValueAtTime(0, t1);
      }

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + symbols.length * SYMBOL_S + 0.05);

      var ms = (start - ctx.currentTime + symbols.length * SYMBOL_S) * 1000;
      return sleep(Math.max(0, ms));
    });
  }

  // Transmits one frame. Listening is muted until playback and a short tail have finished.
  function send(frameBytes) {
    if (!ready) return Promise.reject(makeError('notready'));

    pending += 1;
    muted = true;

    var job = queue.then(function () { return play(frameBytes); });
    queue = job.then(function () { return sleep(TAIL_MS); }, function () { return sleep(TAIL_MS); });

    return queue.then(function () {
      pending = Math.max(0, pending - 1);
      if (pending === 0 && ready) {
        resetHunt(total + SYM);
        muted = false;
      }
    });
  }

  function stop() {
    listener = null;
    teardown();
  }

  NS.audio = Object.freeze({
    init: init,
    setListener: setListener,
    send: send,
    stop: stop,
    isReady: function () { return ready; }
  });
})();

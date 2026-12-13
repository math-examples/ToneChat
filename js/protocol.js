(function () {
  'use strict';

  var NS = (window.ToneChat = window.ToneChat || {});

  var MAGIC = 0x54;
  var TYPE = Object.freeze({ HELLO: 1, DATA: 2, ACK: 3 });
  var SYMBOL_MS = 80;
  var SYNC_SYMBOL = 16;
  var PREAMBLE_SYMBOLS = 8;
  var MAX_PAYLOAD = 64;
  var HEADER_LEN = 4;   // MAGIC, TYPE, SEQ, LEN
  var CRC_LEN = 2;

  // 16 data tones (1000 + k * 200 Hz) followed by the SYNC tone (800 Hz) at index 16.
  var FREQS = [];
  for (var i = 0; i < 16; i++) FREQS.push(1000 + i * 200);
  FREQS.push(800);
  Object.freeze(FREQS);

  var encoder = new TextEncoder();
  var decoder = new TextDecoder('utf-8');

  function encodeText(str) {
    return encoder.encode(String(str));
  }

  function decodeText(bytes) {
    return decoder.decode(bytes);
  }

  // Trims a string to at most maxBytes of UTF-8 without splitting a character.
  function fitUtf8(str, maxBytes) {
    var out = '';
    var chars = Array.from(String(str));
    for (var j = 0; j < chars.length; j++) {
      if (encodeText(out + chars[j]).length > maxBytes) break;
      out += chars[j];
    }
    return out;
  }

  // CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF, no reflection, no final XOR.
  function crc16(bytes) {
    var crc = 0xffff;
    for (var b = 0; b < bytes.length; b++) {
      crc ^= (bytes[b] << 8);
      for (var bit = 0; bit < 8; bit++) {
        crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xffff) : ((crc << 1) & 0xffff);
      }
    }
    return crc;
  }

  function isValidType(t) {
    return t === TYPE.HELLO || t === TYPE.DATA || t === TYPE.ACK;
  }

  // Builds MAGIC | TYPE | SEQ | LEN | PAYLOAD | CRC (big-endian).
  function encodeFrame(type, seq, payload) {
    var body = payload || new Uint8Array(0);
    if (body.length > MAX_PAYLOAD) throw new RangeError('payload too long');
    var out = new Uint8Array(HEADER_LEN + body.length + CRC_LEN);
    out[0] = MAGIC;
    out[1] = type;
    out[2] = seq & 0xff;
    out[3] = body.length;
    out.set(body, HEADER_LEN);
    var end = HEADER_LEN + body.length;
    var crc = crc16(out.subarray(0, end));
    out[end] = (crc >> 8) & 0xff;
    out[end + 1] = crc & 0xff;
    return out;
  }

  // Parses and validates a complete frame. Returns null when anything is wrong.
  function parseFrame(bytes) {
    if (!bytes || bytes.length < HEADER_LEN + CRC_LEN) return null;
    if (bytes[0] !== MAGIC) return null;
    var len = bytes[3];
    if (len > MAX_PAYLOAD || bytes.length !== HEADER_LEN + len + CRC_LEN) return null;
    if (!isValidType(bytes[1])) return null;
    var end = HEADER_LEN + len;
    var received = (bytes[end] << 8) | bytes[end + 1];
    if (crc16(bytes.subarray(0, end)) !== received) return null;
    return {
      type: bytes[1],
      seq: bytes[2],
      payload: bytes.slice(HEADER_LEN, end)
    };
  }

  // Symbol list for transmission: SYNC preamble, then each byte as two nibbles (high first).
  function buildSymbols(frameBytes) {
    var symbols = [];
    for (var p = 0; p < PREAMBLE_SYMBOLS; p++) symbols.push(SYNC_SYMBOL);
    for (var i = 0; i < frameBytes.length; i++) {
      symbols.push(frameBytes[i] >> 4);
      symbols.push(frameBytes[i] & 0x0f);
    }
    return symbols;
  }

  NS.protocol = Object.freeze({
    MAGIC: MAGIC,
    TYPE: TYPE,
    SYMBOL_MS: SYMBOL_MS,
    SYNC_SYMBOL: SYNC_SYMBOL,
    PREAMBLE_SYMBOLS: PREAMBLE_SYMBOLS,
    MAX_PAYLOAD: MAX_PAYLOAD,
    HEADER_LEN: HEADER_LEN,
    CRC_LEN: CRC_LEN,
    FREQS: FREQS,
    encodeText: encodeText,
    decodeText: decodeText,
    fitUtf8: fitUtf8,
    crc16: crc16,
    isValidType: isValidType,
    encodeFrame: encodeFrame,
    parseFrame: parseFrame,
    buildSymbols: buildSymbols
  });
})();

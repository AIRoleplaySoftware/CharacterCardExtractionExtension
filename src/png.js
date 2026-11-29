(function () {
  "use strict";

  const NS = (window.JAIX = window.JAIX || {});
  const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
  const CARD_KEYS = new Set(["chara", "ccv3"]);

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function utf8ToBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
  }

  function chunk(type, data) {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  }

  function textChunk(keyword, text) {
    const latin1 = keyword + "\0" + text;
    return chunk("tEXt", Uint8Array.from(latin1, (c) => c.charCodeAt(0)));
  }

  function* walk(png) {
    for (let i = 0; i < SIG.length; i++) {
      if (png[i] !== SIG[i]) throw new Error("not-a-png");
    }
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    let pos = 8;
    while (pos + 12 <= png.length) {
      const len = view.getUint32(pos);
      const type = String.fromCharCode(png[pos + 4], png[pos + 5], png[pos + 6], png[pos + 7]);
      const end = pos + 12 + len;
      if (end > png.length) throw new Error("truncated-png");
      yield { type, start: pos, end, data: png.subarray(pos + 8, pos + 8 + len) };
      pos = end;
      if (type === "IEND") return;
    }
  }

  function keywordOf(c) {
    const nul = c.data.indexOf(0);
    return nul < 0 ? "" : String.fromCharCode.apply(null, c.data.subarray(0, nul)).toLowerCase();
  }

  // Writes the JSON (base64, as SillyTavern does) into one tEXt chunk per keyword, replacing any
  // existing card chunks so a re-exported image never carries two different cards.
  function embedCard(png, json, keywords) {
    const parts = [png.subarray(0, 8)];
    const b64 = utf8ToBase64(json);
    for (const c of walk(png)) {
      if (c.type === "IEND") keywords.forEach((k) => parts.push(textChunk(k, b64)));
      const isCard = /^(tEXt|iTXt|zTXt)$/.test(c.type) && CARD_KEYS.has(keywordOf(c));
      if (!isCard) parts.push(png.subarray(c.start, c.end));
    }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }

  function readCards(png) {
    const found = {};
    for (const c of walk(png)) {
      if (c.type !== "tEXt") continue;
      const k = keywordOf(c);
      if (!CARD_KEYS.has(k)) continue;
      const text = String.fromCharCode.apply(null, c.data.subarray(k.length + 1));
      found[k] = base64ToUtf8(text);
    }
    return found;
  }

  function validCrcs(png) {
    for (const c of walk(png)) {
      const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
      if (view.getUint32(c.end - 4) !== crc32(png.subarray(c.start + 4, c.end - 4))) return false;
    }
    return true;
  }

  NS.png = { crc32, chunk, embedCard, readCards, validCrcs, SIG };
})();

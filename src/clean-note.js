// cleanNoteHtml(html): a JanitorAI creator note made safer and more portable, looking the same.
// Needs a browser DOM (content script / extension page; a service worker has no DOMParser).
// Authored by the Rin Chat (aicc-chat) session; adapted here to the JAIX namespace.
(function () {
  "use strict";
  const NS = (window.JAIX = window.JAIX || {});

  const DROP = "script,style,iframe,frame,object,embed,link,meta,base,svg,math,template,noscript,audio,video,source,track";
  const UNWRAP = "form,button,select,option,optgroup,textarea,datalist,output,fieldset,label";
  const KEEP_ATTR = new Set(["style", "href", "target", "rel", "src", "alt", "title", "width", "height", "align", "color", "size", "face",
    "colspan", "rowspan", "open", "start", "type", "lang", "dir"]);
  const WEB_IMG = /^url\("(https?:\/\/[^"\\]+)"\)$/i;
  const https = (u) => u.replace(/^http:/i, "https:");
  /** Every url() in a value is https or an inline picture. */
  const urlsOk = (v) => [...v.matchAll(/url\(\s*["']?([^"')]*)/gi)].every((m) => /^(https:|data:image\/)/i.test(m[1]));

  function cleanStyle(el) {
    const raw = el.getAttribute("style");
    if (raw === null) return;
    const s = el.style;
    // JanitorAI's filter turns `position:relative;z-index:3` into `:3`. Put it back: it is what layers the design.
    const z = /(?:^|;)\s*:\s*(-?\d{1,4})\s*(?=;|$)/.exec(raw);
    for (const p of Array.from(s)) {
      const v = s.getPropertyValue(p);
      if (p.startsWith("--") || /image-set\(|expression\(|\\/i.test(v)) { s.removeProperty(p); continue; }
      if (/url\(/i.test(v)) {
        const up = v.replace(/url\("http:/gi, 'url("https:');
        if (!urlsOk(up)) s.removeProperty(p);
        else if (up !== v) s.setProperty(p, up);
      }
    }
    if (/^(fixed|sticky)$/i.test(s.position)) s.removeProperty("position");
    if (z && !s.zIndex) { s.zIndex = z[1]; if (!s.position) s.position = "relative"; }
    if (s.length) el.setAttribute("style", s.cssText); else el.removeAttribute("style");
  }

  /** An empty box whose background is one web picture becomes an <img> of the same shape. Returns it, or null. */
  function toImg(el) {
    const s = el.style, m = WEB_IMG.exec(s.backgroundImage || "");
    if (!m || el.tagName !== "DIV" || el.children.length || el.textContent.trim()) return null;
    if (!/^(cover|contain)$/.test(s.backgroundSize)) return null;
    const pct = /^([\d.]+)%$/.exec(s.paddingTop);
    if (!pct && !s.height) return null; // no shape of its own to keep
    const img = el.ownerDocument.createElement("img");
    img.setAttribute("src", https(m[1]));
    img.setAttribute("alt", "");
    const t = img.style;
    t.cssText = s.cssText;
    t.objectFit = s.backgroundSize;
    if (s.backgroundPosition) t.objectPosition = s.backgroundPosition;
    for (const p of Array.from(t)) if (/^background-(?!color)/.test(p)) t.removeProperty(p);
    t.display = "block";
    if (!t.width) t.width = "100%";
    if (pct) { t.removeProperty("padding-top"); t.aspectRatio = `100 / ${pct[1]}`; }
    el.replaceWith(img);
    return img;
  }

  function cleanNoteHtml(html) {
    if (typeof DOMParser === "undefined") return String(html || "");
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html"), body = doc.body;
    body.querySelectorAll(DROP).forEach((e) => e.remove());
    body.querySelectorAll("input").forEach((e) => e.remove());
    body.querySelectorAll(UNWRAP).forEach((e) => e.replaceWith(...e.childNodes));
    const walk = doc.createTreeWalker(body, 128); // comments
    const comments = []; while (walk.nextNode()) comments.push(walk.currentNode);
    comments.forEach((c) => c.remove());
    for (const el of body.querySelectorAll("*")) {
      for (const a of Array.from(el.attributes)) if (!KEEP_ATTR.has(a.name)) el.removeAttribute(a.name);
      cleanStyle(el);
      const href = el.getAttribute("href");
      if (href !== null && !/^\s*(https?:|mailto:)/i.test(href)) el.removeAttribute("href");
      if (el.tagName === "A") el.setAttribute("rel", "noopener noreferrer");
      const src = el.getAttribute("src");
      if (src !== null) { if (el.tagName === "IMG" && /^\s*(https?:|data:image\/)/i.test(src)) el.setAttribute("src", https(src.trim())); else el.removeAttribute("src"); }
    }
    const imgs = [...body.querySelectorAll("div")].map(toImg).filter(Boolean);
    // An <img> paints over a later box's background where a <div>'s own background did not, so whatever is pulled up
    // over one is lifted: the next element, at each level the picture is the last thing in.
    for (const img of imgs) {
      for (let at = img; at && at !== body; at = at.parentElement) {
        const next = at.nextElementSibling;
        if (!next) continue;
        if (parseFloat(next.style.marginTop) < 0 && !next.style.zIndex) { next.style.zIndex = "1"; if (!next.style.position) next.style.position = "relative"; }
        break;
      }
    }
    // Notes are read as Markdown: a blank line ends an HTML block and an indented line becomes code.
    return body.innerHTML.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
  }

  NS.cleanNoteHtml = cleanNoteHtml;
})();

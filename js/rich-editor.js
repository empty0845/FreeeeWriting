/* ==========================================================================
   拾简 · 富文本工具
   --------------------------------------------------------------------------
   - sanitize(html)：用白名单清洗正文。无论是粘贴来的网页，还是导入的备份，
     都先经过这里，再放进可编辑区域，避免脚本、事件属性、外链图片等混进来。
   - sanitizeContent(html)：在清洗后，把完全没有文字的内容规范成空字符串。
   - htmlToText / wordCount / snippet：用于字数、搜索、列表摘要等纯文本场景。
   编辑器本身使用浏览器的 contenteditable 与 execCommand，不依赖任何第三方库。
   ========================================================================== */
(function (global) {
  'use strict';

  var ALLOWED_TAGS = {
    P: true, DIV: true, BR: true,
    H1: true, H2: true, H3: true, H4: true,
    BLOCKQUOTE: true, UL: true, OL: true, LI: true,
    STRONG: true, B: true, EM: true, I: true, U: true, S: true, STRIKE: true, DEL: true,
    SPAN: true, A: true, IMG: true, HR: true, PRE: true, CODE: true
  };

  var DROP_ENTIRELY = {
    SCRIPT: true, STYLE: true, NOSCRIPT: true, TEMPLATE: true,
    IFRAME: true, FRAME: true, FRAMESET: true, OBJECT: true, EMBED: true, APPLET: true,
    SVG: true, MATH: true, CANVAS: true,
    FORM: true, INPUT: true, BUTTON: true, SELECT: true, TEXTAREA: true, OPTION: true,
    PICTURE: true, VIDEO: true, AUDIO: true, SOURCE: true, TRACK: true, MAP: true, AREA: true,
    LINK: true, META: true, BASE: true, TITLE: true, HEAD: true
  };

  // 正文只允许插入拾简自己保存在 data/images 里的图片；外链图片、data URL 仍会被移除。
  // 新格式：data/images/<文章ID>/图片文件；同时兼容旧的平铺格式 data/images/图片文件。
  var LOCAL_IMAGE_SRC_RE = /^data\/images\/(?:[A-Za-z0-9_-]{1,80}\/)?[A-Za-z0-9_-]{1,120}\.(?:png|jpe?g|gif|webp|bmp|avif)$/i;

  var BLOCK_TAGS = {
    P: true, DIV: true, H1: true, H2: true, H3: true, H4: true,
    BLOCKQUOTE: true, LI: true, PRE: true
  };

  var STYLE_PROPS = [
    'color', 'background-color', 'font-family', 'font-size',
    'font-weight', 'font-style', 'text-decoration', 'text-decoration-line'
  ];

  var UNSAFE_CSS = /(?:url|expression|var|env|attr|image-set|cross-fade)\s*\(|@import|javascript:|behavior\s*:|-moz-binding/i;
  var FONT_FAMILY_RE = /^[\w\u00C0-\uFFFF\s,"'\-]+$/;
  var FONT_SIZE_RE = /^(\d+(\.\d+)?(px|pt|em|rem|%)|xx-small|x-small|small|medium|large|x-large|xx-large|xxx-large|smaller|larger)$/i;
  var FONT_WEIGHT_RE = /^(normal|bold|bolder|lighter|[1-9]00)$/i;
  var FONT_STYLE_RE = /^(normal|italic|oblique)$/i;
  var TEXT_DECORATION_RE = /^(none|underline|line-through|overline)(\s+(underline|line-through|overline)){0,2}$/i;
  var ALIGN_RE = /^(left|right|center|justify|start|end)$/i;
  var FONT_SIZE_MAP = { 1: '10px', 2: '13px', 3: '16px', 4: '18px', 5: '24px', 6: '32px', 7: '48px' };

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function supportsCss(prop, value) {
    try {
      if (global.CSS && typeof global.CSS.supports === 'function') {
        return global.CSS.supports(prop, value);
      }
    } catch (err) { /* 忽略 */ }
    return false;
  }

  function safeColor(value) {
    if (!value || value.length > 80 || UNSAFE_CSS.test(value)) return false;
    if (/^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%\/]+\)|hsla?\([\d\s.,%\/a-z]+\)|[a-z]+)$/i.test(value)) {
      return supportsCss('color', value);
    }
    return false;
  }

  function safeStyleValue(prop, value, tag) {
    if (!value || value.length > 160 || UNSAFE_CSS.test(value)) return false;
    if (prop === 'color' || prop === 'background-color') return safeColor(value);
    if (prop === 'font-family') return value.length <= 120 && FONT_FAMILY_RE.test(value);
    if (prop === 'font-size') return FONT_SIZE_RE.test(value) || (supportsCss('font-size', value) && /^[\d.]+(px|pt|em|rem|%)$/i.test(value));
    if (prop === 'font-weight') return FONT_WEIGHT_RE.test(value);
    if (prop === 'font-style') return FONT_STYLE_RE.test(value);
    if (prop === 'text-decoration' || prop === 'text-decoration-line') return TEXT_DECORATION_RE.test(value.trim());
    if (prop === 'text-align') return !!BLOCK_TAGS[tag] && ALIGN_RE.test(value);
    return false;
  }

  function cleanStyle(source, tag) {
    var result = '';
    if (!source.style) return result;
    STYLE_PROPS.forEach(function (prop) {
      var value = source.style.getPropertyValue(prop);
      if (!value) return;
      value = value.trim();
      if (safeStyleValue(prop, value, tag)) result += prop + ': ' + value + '; ';
      // contenteditable 有时给出 text-decoration-line，有时是 text-decoration 简写。
      if (prop === 'text-decoration' && !value) return;
    });
    if (BLOCK_TAGS[tag]) {
      var align = source.style.getPropertyValue('text-align');
      if (align && safeStyleValue('text-align', align.trim(), tag)) {
        result += 'text-align: ' + align.trim() + '; ';
      }
    }
    return result.trim();
  }

  function cleanHref(value) {
    if (!value) return null;
    try {
      var url = new URL(value, global.location.href);
      if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') {
        return url.href;
      }
    } catch (err) { /* 无效链接直接丢弃 */ }
    return null;
  }

  function cleanNode(node, depth) {
    if (!node) return null;
    if (node.nodeType === 3) {
      return document.createTextNode(node.nodeValue || '');
    }
    if (node.nodeType !== 1) return null;

    // HTML 元素的 tagName 是大写，而 SVG / MathML 会保留小写；统一成大写再查白名单。
    var tag = String(node.tagName || '').toUpperCase();
    if (DROP_ENTIRELY[tag]) return null;

    if (depth > 70) {
      // 极深嵌套时只保留文字，避免递归爆栈。
      var txt = document.createTextNode((node.textContent || '').slice(0, 200000));
      return txt;
    }

    var children = document.createDocumentFragment();
    var child = node.firstChild;
    while (child) {
      var cleaned = cleanNode(child, depth + 1);
      if (cleaned) children.appendChild(cleaned);
      child = child.nextSibling;
    }

    // 旧式 <font> 转为等价的 span 样式；应用自身只产生带 CSS 的 span。
    if (tag === 'FONT') {
      var fontSpan = document.createElement('span');
      var fontColor = (node.getAttribute('color') || '').trim();
      var fontFace = (node.getAttribute('face') || '').trim();
      var fontSizeAttr = (node.getAttribute('size') || '').trim();
      if (fontColor && safeColor(fontColor)) fontSpan.style.color = fontColor;
      if (fontFace && FONT_FAMILY_RE.test(fontFace) && fontFace.length <= 80) fontSpan.style.fontFamily = fontFace;
      if (FONT_SIZE_MAP[fontSizeAttr]) fontSpan.style.fontSize = FONT_SIZE_MAP[fontSizeAttr];
      if (fontSpan.getAttribute('style')) {
        fontSpan.appendChild(children);
        return fontSpan;
      }
      return children;
    }

    if (!ALLOWED_TAGS[tag]) {
      // 不在白名单中的标签：去掉标签壳，保留干净的内部文字/格式。
      if (tag === 'TD' || tag === 'TH') children.appendChild(document.createTextNode(' '));
      return children;
    }

    if (tag === 'IMG') {
      var imgSrc = (node.getAttribute('src') || '').trim();
      if (!LOCAL_IMAGE_SRC_RE.test(imgSrc)) return null;
      var img = document.createElement('img');
      img.setAttribute('src', imgSrc);
      var imgAlt = (node.getAttribute('alt') || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 160);
      img.setAttribute('alt', imgAlt);
      // 拖动调整大小后只保存宽度；高度由 CSS 按比例自适应。
      var imgWidth = node.style ? node.style.getPropertyValue('width').trim() : '';
      if (imgWidth && /^(?:\d{1,4}(?:\.\d+)?px|\d{1,3}%)$/i.test(imgWidth)) {
        img.setAttribute('style', 'width: ' + imgWidth + ';');
      } else {
        var widthAttr = (node.getAttribute('width') || '').trim();
        if (/^\d{1,4}$/.test(widthAttr)) img.setAttribute('style', 'width: ' + widthAttr + 'px;');
      }
      return img;
    }

    if (tag === 'A') {
      var href = cleanHref(node.getAttribute('href'));
      if (!href) return children;
      var a = document.createElement('a');
      a.setAttribute('href', href);
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      var aStyle = cleanStyle(node, tag);
      if (aStyle) a.setAttribute('style', aStyle);
      a.appendChild(children);
      return a;
    }

    if (tag === 'SPAN') {
      var spanStyle = cleanStyle(node, tag);
      if (!spanStyle) return children;
      var span = document.createElement('span');
      span.setAttribute('style', spanStyle);
      span.appendChild(children);
      return span;
    }

    var el = document.createElement(tag.toLowerCase());
    var style = cleanStyle(node, tag);
    if (style && tag !== 'BR' && tag !== 'HR') el.setAttribute('style', style);
    if (tag === 'OL') {
      var start = parseInt(node.getAttribute('start') || '', 10);
      if (Number.isFinite(start) && start >= 1 && start <= 100000) el.setAttribute('start', String(start));
    }
    // 链接里嵌套 A 时，去掉内部的 A：只保留外部有效链接。
    if (children.childNodes.length) el.appendChild(children);
    return el;
  }

  function sanitize(html) {
    if (typeof html !== 'string' || !html) return '';
    var parsed;
    try {
      parsed = new DOMParser().parseFromString(html, 'text/html');
    } catch (err) {
      return '';
    }
    var out = document.createDocumentFragment();
    var child = parsed.body.firstChild;
    while (child) {
      var cleaned = cleanNode(child, 0);
      if (cleaned) out.appendChild(cleaned);
      child = child.nextSibling;
    }
    var holder = document.createElement('div');
    holder.appendChild(out);
    return holder.innerHTML;
  }

  function parseClean(html) {
    try {
      return new DOMParser().parseFromString(html || '', 'text/html');
    } catch (err) {
      return null;
    }
  }

  function htmlToText(html) {
    if (!html) return '';
    var doc = parseClean(html);
    if (!doc) return '';
    var body = doc.body;
    var breaks = body.querySelectorAll('br');
    for (var i = 0; i < breaks.length; i++) {
      breaks[i].parentNode.replaceChild(doc.createTextNode('\n'), breaks[i]);
    }
    var hrs = body.querySelectorAll('hr');
    for (var h = 0; h < hrs.length; h++) {
      hrs[h].parentNode.replaceChild(doc.createTextNode('\n'), hrs[h]);
    }
    var blocks = body.querySelectorAll('p,div,li,blockquote,h1,h2,h3,h4,pre');
    for (var b = 0; b < blocks.length; b++) {
      blocks[b].appendChild(doc.createTextNode('\n'));
    }
    var text = body.textContent || '';
    return text
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^[\s\u200b]+|[\s\u200b]+$/g, '');
  }

  function sanitizeContent(html) {
    var cleaned = sanitize(html);
    if (!cleaned) return '';
    // 只有空白、空段落，没有列表、分隔线或图片时，视为还没开始写，统一保存为空。
    if (!/<(?:hr|li|img)\b/i.test(cleaned) && htmlToText(cleaned).trim() === '') return '';
    return cleaned;
  }

  function wordCount(html) {
    return htmlToText(html).replace(/\s+/g, '').length;
  }

  function snippet(html) {
    return htmlToText(html).replace(/\s+/g, ' ').trim();
  }

  global.ShijianEditor = Object.freeze({
    escapeHtml: escapeHtml,
    sanitize: sanitize,
    sanitizeContent: sanitizeContent,
    htmlToText: htmlToText,
    wordCount: wordCount,
    snippet: snippet
  });
})(window);

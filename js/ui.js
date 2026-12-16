/* Gridora UI layer — visual only. Never changes text content or behaviour:
   emoji are wrapped in a hidden span (textContent unchanged) and an SVG is drawn next to them. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var I = window.GR_ICONS || {}, E = window.GR_EMOJI || {};
  var keys = Object.keys(E).sort(function (a, b) { return b.length - a.length; });
  var RE = keys.length ? new RegExp('(' + keys.map(function (k) { return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')\uFE0F?', 'g') : null;
  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, OPTION: 1, IFRAME: 1, CANVAS: 1, SVG: 1, PATH: 1 };

  function icon(name, cls) {
    var p = I[name]; if (!p) return null;
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('class', 'gr-ico' + (cls ? ' ' + cls : ''));
    s.innerHTML = p;
    return s;
  }

  function swap(root) {
    if (!RE) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var p = n.parentNode; if (!p || SKIP[p.nodeName]) return NodeFilter.FILTER_REJECT;
        if (p.closest && (p.closest('[data-gr-skip]') || p.closest('.gr-em'))) return NodeFilter.FILTER_REJECT;
        RE.lastIndex = 0; return RE.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(function (t) {
      var txt = t.nodeValue, frag = document.createDocumentFragment(), last = 0, m;
      RE.lastIndex = 0;
      while ((m = RE.exec(txt))) {
        var name = E[m[1]]; if (!name) continue;
        if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
        var hide = document.createElement('span'); hide.className = 'gr-em'; hide.textContent = m[0];
        frag.appendChild(hide);
        var sv = icon(name); if (sv) frag.appendChild(sv);
        last = m.index + m[0].length;
      }
      if (!frag.childNodes.length) return;
      if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
      t.parentNode.replaceChild(frag, t);
    });
  }

  function rgb(str) {
    var m = /rgba?\(([^)]+)\)/.exec(str || ''); if (!m) return null;
    var p = m[1].split(',').map(parseFloat);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }

  function isPrimary(cs) {
    var c = rgb(cs.backgroundColor); if (!c || c.a < 0.4) return false;
    var mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b);
    return mx - mn > 38 && mx > 90;
  }

  function classify(root) {
    // panels
    var all = root.querySelectorAll ? root.querySelectorAll('div') : [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.classList.contains('gr-card')) continue;
      if (el.tagName !== 'DIV' || el.id === 'r') continue;
      var cvs = el.querySelector('canvas');
      if (cvs) {
        var cr0 = cvs.getBoundingClientRect();
        if (cr0.width >= window.innerWidth - 2 && cr0.height >= window.innerHeight - 2) continue;
      }
      var cs = getComputedStyle(el);
      var w = el.offsetWidth, h = el.offsetHeight;
      if (w < 180 || h < 60) continue;
      var bg = rgb(cs.backgroundColor);
      if (!bg) continue;
      // full-screen dark overlay holding one panel: treat as modal backdrop even when it is lightly tinted
      if (bg.a >= 0.15 && w >= window.innerWidth - 2 && h >= window.innerHeight - 2 &&
          bg.r < 30 && bg.g < 34 && bg.b < 46 && el.firstElementChild) {
        el.classList.add('gr-backdrop');
        var mc = el.firstElementChild;
        if (mc.offsetWidth > 180) mc.classList.add('gr-card');
        continue;
      }
      if (bg.a < 0.5) continue;
      // modal backdrop
      if (bg.r < 12 && bg.g < 14 && bg.b < 20 && el.firstElementChild) {
        el.classList.add('gr-backdrop');
        var card = el.firstElementChild;
        if (card.offsetWidth > 180) card.classList.add('gr-card');
        continue;
      }
      // dark surface panel
      if (bg.r < 42 && bg.g < 48 && bg.b < 62 && parseFloat(cs.borderRadius) >= 10) {
        el.classList.add('gr-card');
      }
    }
    // buttons
    var btns = root.querySelectorAll('button,a[data-go],a[href^="https://wa.me"]');
    for (var j = 0; j < btns.length; j++) {
      var b = btns[j];
      if (b.dataset.grBtn && b.dataset.grSig === (b.textContent || '').trim()) continue;
      var t = (b.textContent || '').trim();
      var st = b.getAttribute('style') || '';
      var inlineBg = /background(-color)?:\s*[^;]+/i.test(st) && !/background:\s*(none|transparent)/i.test(st);
      if (inlineBg && b.offsetWidth <= 64 && b.offsetHeight <= 64 && t === '') {
        b.classList.add('gr-btn'); b.dataset.grBtn = 'swatch'; continue;
      }
      var label = b.getAttribute('aria-label') || b.getAttribute('title') || '';
      var c2 = getComputedStyle(b);
      b.classList.add('gr-btn');
      var variant;
      if ((t.length <= 2 || t === '') && (label || b.querySelector('img') || b.querySelector('svg'))) {
        variant = 'icon';
        if (b.querySelector('img')) b.classList.add('gr-round');
      } else if (isPrimary(c2)) variant = 'primary';
      else if (c2.borderTopWidth !== '0px' && rgb(c2.backgroundColor) && rgb(c2.backgroundColor).a < 0.35) variant = 'secondary';
      else variant = 'secondary';
      b.dataset.grBtn = variant; b.dataset.grSig = t;
    }
    // inputs
    root.querySelectorAll('input[type=text],input:not([type]),input[type=number],input[type=search],textarea,select').forEach(function (el) {
      if (el.type === 'file' || el.type === 'range' || el.type === 'checkbox' || el.type === 'radio') return;
      el.classList.add('gr-input');
    });
    // headings inside cards
    root.querySelectorAll('.gr-card b,.gr-card strong').forEach(function (el) {
      if (el.closest('button')) return;
      if (parseFloat(getComputedStyle(el).fontSize) >= 15) el.classList.add('gr-title');
    });
  }

  function snap(root) {
    var cards = root.querySelectorAll('.gr-card');
    cards.forEach(function (card) {
      var cs = getComputedStyle(card);
      var pad = Math.round(parseFloat(cs.paddingTop) / 4) * 4;
      if (pad >= 8 && pad <= 32) card.style.setProperty('padding', pad + 'px', 'important');
      var kids = card.querySelectorAll('div');
      for (var i = 0; i < kids.length; i++) {
        var k = kids[i], s = getComputedStyle(k);
        if (s.display.indexOf('flex') === 0 || s.display === 'grid') {
          var g = parseFloat(s.rowGap || s.gap);
          if (g > 0 && g <= 24) {
            var ng = Math.max(4, Math.round(g / 4) * 4);
            if (ng !== g) k.style.setProperty('gap', ng + 'px');
          }
        }
      }
    });
  }

  function fixOverflow(root) {
    var cards = root.querySelectorAll('.gr-card');
    cards.forEach(function (card) {
      var els = card.querySelectorAll('div,span,label,p,b,strong');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (el.scrollWidth - el.clientWidth > 2 && getComputedStyle(el).overflowX !== 'auto') {
          var cs = getComputedStyle(el);
          if (cs.display.indexOf('flex') === 0 || cs.display === 'grid') {
            el.style.setProperty('flex-wrap', 'wrap', 'important');
            el.style.setProperty('min-width', '0', 'important');
          } else if (cs.whiteSpace === 'nowrap' && !el.dataset.grEllipsis) {
            el.style.setProperty('white-space', 'normal', 'important');
          }
        }
      }
      var kids = card.querySelectorAll('div > *');
      for (var j = 0; j < kids.length; j++) {
        if (kids[j].tagName === 'BUTTON') continue;
        kids[j].style.setProperty('min-width', '0', 'important');
      }
    });
  }

  function run(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.closest && root.closest('iframe')) return;
    swap(root); classify(root); snap(root); fixOverflow(root);
  }

  var pending = null;
  function schedule() {
    if (pending) return;
    pending = requestAnimationFrame(function () { pending = null; try { run(document.body); } catch (e) { } });
  }

  function boot() {
    run(document.body);
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        if (muts[i].addedNodes.length) { schedule(); return; }
      }
    }).observe(document.body, { childList: true, subtree: true });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { try { run(document.body); } catch (e) { } });
    var n = 0, t = setInterval(function () { try { run(document.body); } catch (e) { } if (++n > 8) clearInterval(t); }, 700);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* canvas wordmark for the intro + HUD (called from the game bundle) */
  window.__grWordmark = function (ctx, cx, cy, size, opt) {
    opt = opt || {};
    var text = 'GRIDORA', fam = '"Baloo Bhaijaan 2", "Cairo", system-ui, sans-serif';
    ctx.save();
    ctx.font = '800 ' + size + 'px ' + fam;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.direction = 'ltr';
    var track = size * 0.055;
    var widths = [], total = 0, i, ch;
    for (i = 0; i < text.length; i++) { ch = text[i]; widths.push(ctx.measureText(ch).width); total += widths[i] + track; }
    total -= track;
    var x = cx - total / 2, y = cy + size * 0.34;
    var g = ctx.createLinearGradient(x, 0, x + total, 0);
    g.addColorStop(0, '#8FE6D6'); g.addColorStop(0.45, '#7FD6C4'); g.addColorStop(1, '#FFD166');
    ctx.shadowColor = 'rgba(127,214,196,0.45)'; ctx.shadowBlur = size * 0.55;
    ctx.fillStyle = g;
    for (i = 0; i < text.length; i++) { ctx.fillText(text[i], x, y); x += widths[i] + track; }
    ctx.restore();
    return total;
  };
  window.__grType = { head: '"Baloo Bhaijaan 2", "Cairo", system-ui, sans-serif', text: '"Cairo", system-ui, sans-serif' };
})();

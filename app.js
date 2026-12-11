(function () {
  'use strict';

  var KEYS = { hist: 'qamoos.history.v1', favs: 'qamoos.favs.v1', theme: 'qamoos.theme.v1' };
  var NAME = { ar: 'عربي', en: 'إنجليزي' };
  var MAX_HIST = 12;

  var el = {
    input: document.getElementById('input'),
    counter: document.getElementById('counter'),
    clear: document.getElementById('clearBtn'),
    go: document.getElementById('goBtn'),
    status: document.getElementById('status'),
    srcLang: document.getElementById('srcLang'),
    dstLang: document.getElementById('dstLang'),
    swap: document.getElementById('swapBtn'),
    card: document.getElementById('resultCard'),
    result: document.getElementById('result'),
    engine: document.getElementById('engine'),
    copy: document.getElementById('copyBtn'),
    speak: document.getElementById('speakBtn'),
    fav: document.getElementById('favBtn'),
    use: document.getElementById('useBtn'),
    histSec: document.getElementById('histSec'),
    histList: document.getElementById('histList'),
    clearHist: document.getElementById('clearHist'),
    favSec: document.getElementById('favSec'),
    favList: document.getElementById('favList'),
    theme: document.getElementById('themeBtn')
  };

  var dir = { from: 'ar', to: 'en' };
  var last = null;
  var busy = false;

  /* ---------- storage ---------- */
  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  /* ---------- helpers ---------- */
  function hasArabic(s) { return /[\u0600-\u06FF\u0750-\u077F]/.test(s); }

  function detect(text) {
    var ar = hasArabic(text);
    var en = /[A-Za-z]/.test(text);
    if (ar && !en) return 'ar';
    if (en && !ar) return 'en';
    if (ar) return 'ar';
    return 'en';
  }

  function setStatus(msg) {
    el.status.textContent = msg || '';
    el.status.classList.remove('info');
  }

  function setInfo(msg) {
    el.status.textContent = msg || '';
    el.status.classList.add('info');
    setTimeout(function () {
      if (el.status.textContent === msg) { el.status.textContent = ''; el.status.classList.remove('info'); }
    }, 4500);
  }

  function setBusy(on) {
    busy = on;
    el.go.disabled = on;
    el.go.textContent = on ? 'بيترجم…' : 'ترجم';
  }

  function syncDir() {
    el.srcLang.textContent = NAME[dir.from];
    el.dstLang.textContent = NAME[dir.to];
    el.srcLang.classList.add('on');
    el.dstLang.classList.remove('on');
    document.documentElement.lang = 'ar';
  }

  function flip() {
    var t = dir.from; dir.from = dir.to; dir.to = t;
    syncDir();
  }

  /* ---------- engines ---------- */
  function withTimeout(ms) {
    var ctl = new AbortController();
    var id = setTimeout(function () { ctl.abort(); }, ms);
    return { signal: ctl.signal, done: function () { clearTimeout(id); } };
  }

  function gtxOne(q, from, to) {
    var url = 'https://translate.googleapis.com/translate_a/single?client=gtx&dt=t'
      + '&sl=' + encodeURIComponent(from) + '&tl=' + encodeURIComponent(to)
      + '&q=' + encodeURIComponent(q);
    var t = withTimeout(15000);
    return fetch(url, { signal: t.signal }).then(function (r) {
      t.done();
      if (!r.ok) throw new Error('gtx ' + r.status);
      return r.json();
    }).then(function (d) {
      if (!d || !Array.isArray(d[0])) throw new Error('gtx shape');
      var out = '';
      for (var i = 0; i < d[0].length; i++) {
        var seg = d[0][i];
        if (seg && typeof seg[0] === 'string') out += seg[0];
      }
      out = out.trim();
      if (!out) throw new Error('gtx empty');
      return out;
    });
  }

  function mmOne(q, from, to) {
    var url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(q)
      + '&langpair=' + encodeURIComponent(from) + '|' + encodeURIComponent(to);
    var t = withTimeout(15000);
    return fetch(url, { signal: t.signal }).then(function (r) {
      t.done();
      if (!r.ok) throw new Error('mm ' + r.status);
      return r.json();
    }).then(function (d) {
      var txt = d && d.responseData && d.responseData.translatedText;
      if (!txt || typeof txt !== 'string') throw new Error('mm shape');
      if (/MYMEMORY WARNING/i.test(txt)) throw new Error('mm quota');
      return decodeEntities(txt).trim();
    });
  }

  function decodeEntities(s) {
    var ta = document.createElement('textarea');
    ta.innerHTML = s;
    return ta.value;
  }

  function chunk(text, limit) {
    if (text.length <= limit) return [text];
    var parts = [];
    var rest = text;
    while (rest.length > limit) {
      var cut = -1;
      var window_ = rest.slice(0, limit);
      var m = window_.match(/[.!?؟\n]\s/g);
      if (m && m.length) {
        var idx = window_.lastIndexOf(m[m.length - 1]);
        cut = idx + m[m.length - 1].length;
      }
      if (cut < limit * 0.4) {
        var sp = window_.lastIndexOf(' ');
        cut = sp > limit * 0.4 ? sp + 1 : limit;
      }
      parts.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut);
    }
    if (rest.trim()) parts.push(rest.trim());
    return parts;
  }

  function translateAll(text, from, to, fn, limit) {
    var parts = chunk(text, limit);
    var out = [];
    return parts.reduce(function (chain, part) {
      return chain.then(function () {
        return fn(part, from, to).then(function (r) { out.push(r); });
      });
    }, Promise.resolve()).then(function () { return out.join(' '); });
  }

  /* ---------- main ---------- */
  function run() {
    var text = el.input.value.trim();
    if (!text || busy) return;

    var detected = detect(text);
    if (detected !== dir.from) {
      dir.from = detected;
      dir.to = detected === 'ar' ? 'en' : 'ar';
      syncDir();
    }

    var from = dir.from;
    var to = dir.to;
    setBusy(true);
    setStatus('');

    translateAll(text, from, to, gtxOne, 1600)
      .then(function (r) { return { text: r, engine: '' }; })
      .catch(function () {
        return translateAll(text, from, to, mmOne, 450)
          .then(function (r) { return { text: r, engine: 'محرك احتياطي' }; });
      })
      .then(function (res) {
        if (!res.text) throw new Error('empty');
        last = { q: text, r: res.text, from: from, to: to, ts: Date.now() };
        el.card.hidden = false;
        el.result.textContent = res.text;
        el.result.dir = to === 'ar' ? 'rtl' : 'ltr';
        el.engine.textContent = res.engine;
        el.fav.classList.remove('starred');
        el.fav.textContent = 'حفظ';
        addHistory(last);
      })
      .catch(function () {
        setStatus('مش قادر أوصل للترجمة دلوقتي. اتأكد من النت وجرب تاني.');
      })
      .then(function () { setBusy(false); });
  }

  /* ---------- history ---------- */
  function addHistory(item) {
    var list = read(KEYS.hist, []);
    list = list.filter(function (x) { return !(x.q === item.q && x.from === item.from); });
    list.unshift({ q: item.q, r: item.r, from: item.from, to: item.to, ts: item.ts });
    list = list.slice(0, MAX_HIST);
    write(KEYS.hist, list);
    renderHistory();
  }

  function renderHistory() {
    var list = read(KEYS.hist, []);
    el.histList.innerHTML = '';
    el.histSec.hidden = list.length === 0;
    list.forEach(function (item) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = item.q.length > 34 ? item.q.slice(0, 34) + '…' : item.q;
      var tag = document.createElement('small');
      tag.textContent = item.from === 'ar' ? 'ع→إ' : 'إ→ع';
      b.appendChild(tag);
      b.addEventListener('click', function () {
        el.input.value = item.q;
        updateCounter();
        dir.from = item.from;
        dir.to = item.to;
        syncDir();
        el.result.textContent = item.r;
        el.result.dir = item.to === 'ar' ? 'rtl' : 'ltr';
        el.card.hidden = false;
        last = { q: item.q, r: item.r, from: item.from, to: item.to, ts: item.ts };
        el.fav.classList.remove('starred');
        el.fav.textContent = 'حفظ';
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      el.histList.appendChild(b);
    });
  }

  /* ---------- favorites ---------- */
  function favKey(x) { return x.from + '|' + x.q; }

  function isFav(item) {
    if (!item) return false;
    var favs = read(KEYS.favs, []);
    return favs.some(function (f) { return favKey(f) === favKey(item); });
  }

  function toggleFav() {
    if (!last) return;
    var favs = read(KEYS.favs, []);
    if (isFav(last)) {
      favs = favs.filter(function (f) { return favKey(f) !== favKey(last); });
    } else {
      favs.unshift({ q: last.q, r: last.r, from: last.from, to: last.to, ts: Date.now() });
    }
    write(KEYS.favs, favs);
    el.fav.classList.toggle('starred', isFav(last));
    el.fav.textContent = isFav(last) ? 'محفوظة ✓' : 'حفظ';
    renderFavs();
  }

  function renderFavs() {
    var favs = read(KEYS.favs, []);
    el.favList.innerHTML = '';
    el.favSec.hidden = favs.length === 0;
    favs.forEach(function (item) {
      var li = document.createElement('li');
      li.className = 'fav';

      var box = document.createElement('div');
      box.className = 'fav-txt';
      var q = document.createElement('p');
      q.className = 'fav-q';
      q.textContent = item.q;
      q.dir = 'auto';
      var r = document.createElement('p');
      r.className = 'fav-r';
      r.textContent = item.r;
      r.dir = 'auto';
      box.appendChild(q);
      box.appendChild(r);
      box.addEventListener('click', function () {
        el.input.value = item.q;
        updateCounter();
        dir.from = item.from;
        dir.to = item.to;
        syncDir();
        el.result.textContent = item.r;
        el.result.dir = item.to === 'ar' ? 'rtl' : 'ltr';
        el.card.hidden = false;
        last = item;
        el.fav.classList.add('starred');
        el.fav.textContent = 'محفوظة ✓';
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'fav-del';
      del.setAttribute('aria-label', 'حذف من المحفوظات');
      del.textContent = '✕';
      del.addEventListener('click', function () {
        var rest = read(KEYS.favs, []).filter(function (f) { return favKey(f) !== favKey(item); });
        write(KEYS.favs, rest);
        renderFavs();
        if (last && favKey(last) === favKey(item)) {
          el.fav.classList.remove('starred');
          el.fav.textContent = 'حفظ';
        }
      });

      li.appendChild(box);
      li.appendChild(del);
      el.favList.appendChild(li);
    });
  }

  /* ---------- actions ---------- */
  function updateCounter() {
    var n = el.input.value.length;
    el.counter.textContent = n ? n + ' حرف' : '';
  }

  function copyResult() {
    var txt = el.result.textContent;
    if (!txt) return;
    function ok() {
      el.copy.classList.add('done');
      el.copy.textContent = 'تم النسخ ✓';
      setTimeout(function () { el.copy.classList.remove('done'); el.copy.textContent = 'نسخ'; }, 1600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(ok, fallback);
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = txt;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); ok(); } catch (e) { setStatus('النسخ مش شغال على المتصفح ده.'); }
      document.body.removeChild(ta);
    }
  }

  function speak() {
    var txt = el.result.textContent;
    if (!txt) return;
    if (!('speechSynthesis' in window)) {
      setInfo('المتصفح ده مش بيدعم الصوت.');
      return;
    }
    var lang = dir.to;
    var voices = speechSynthesis.getVoices() || [];
    var match = voices.filter(function (v) { return (v.lang || '').toLowerCase().indexOf(lang) === 0; })[0];
    if (!match && voices.length) {
      setInfo(lang === 'ar'
        ? 'مفيش صوت عربي متسطب على الجهاز، فمش هينفع يقراها.'
        : 'مفيش صوت إنجليزي متسطب على الجهاز.');
      return;
    }
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(txt);
    u.lang = lang === 'ar' ? 'ar-EG' : 'en-US';
    u.rate = 0.95;
    if (match) u.voice = match;
    speechSynthesis.speak(u);
    el.speak.classList.add('done');
    setTimeout(function () { el.speak.classList.remove('done'); }, 1200);
  }

  function useAsInput() {
    if (!last) return;
    el.input.value = last.r;
    updateCounter();
    flip();
    el.card.hidden = true;
    el.input.focus();
  }

  /* ---------- theme ---------- */
  function applyTheme(name) {
    document.documentElement.setAttribute('data-theme', name);
    var icon = document.getElementById('themeIcon');
    if (icon) {
      icon.setAttribute('d', name === 'dark'
        ? 'M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8Z'
        : 'M12 4.5V2M12 22v-2.5M4.5 12H2M22 12h-2.5M6.3 6.3 4.5 4.5M19.5 19.5l-1.8-1.8M6.3 17.7l-1.8 1.8M19.5 4.5l-1.8 1.8M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z');
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', name === 'dark' ? '#0a0d14' : '#f4f6fb');
    write(KEYS.theme, name);
  }

  /* ---------- wire up ---------- */
  el.go.addEventListener('click', run);
  el.input.addEventListener('input', function () {
    updateCounter();
    var t = el.input.value.trim();
    if (!t) return;
    var d = detect(t);
    if (d !== dir.from) {
      dir.from = d;
      dir.to = d === 'ar' ? 'en' : 'ar';
      syncDir();
    }
  });
  el.input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      run();
    }
  });
  el.clear.addEventListener('click', function () {
    el.input.value = '';
    updateCounter();
    setStatus('');
    el.input.focus();
  });
  el.swap.addEventListener('click', function () {
    if (last) {
      var r = el.result.textContent;
      if (r) { el.input.value = r; updateCounter(); }
    }
    flip();
  });
  el.srcLang.addEventListener('click', function () { if (dir.from !== 'ar') flip(); });
  el.dstLang.addEventListener('click', function () { if (dir.from !== 'en') flip(); });
  el.copy.addEventListener('click', copyResult);
  el.speak.addEventListener('click', speak);
  el.fav.addEventListener('click', toggleFav);
  el.use.addEventListener('click', useAsInput);
  el.clearHist.addEventListener('click', function () {
    write(KEYS.hist, []);
    renderHistory();
  });
  el.theme.addEventListener('click', function () {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  if ('speechSynthesis' in window) {
    speechSynthesis.getVoices();
    speechSynthesis.addEventListener('voiceschanged', function () { speechSynthesis.getVoices(); });
  }

  applyTheme(read(KEYS.theme, 'dark'));
  syncDir();
  renderHistory();
  renderFavs();
  updateCounter();

  var prefill = '';
  try { prefill = new URLSearchParams(location.search).get('q') || ''; } catch (e) {}
  if (prefill.trim()) {
    el.input.value = prefill.trim();
    updateCounter();
    run();
  }

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();

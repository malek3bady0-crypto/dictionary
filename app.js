(function () {
  'use strict';

  var KEYS = {
    hist: 'qamoos.history.v1',
    favs: 'qamoos.favs.v1',
    theme: 'qamoos.theme.v1',
    dir: 'qamoos.dir.v2'
  };
  var MAX_HIST = 12;
  var TTS_LIMIT = 170;      // Google's speech endpoint takes ~200 chars per request
  var SLOW_RATE = 0.6;

  /* ---------- languages ---------- */
  var LANGS = [
    { code: 'ar', ar: 'عربي', nat: 'العربية', short: 'ع', rtl: true },
    { code: 'en', ar: 'إنجليزي', nat: 'English', short: 'إ' },
    { code: 'de', ar: 'ألماني', nat: 'Deutsch', short: 'أل' },
    { code: 'fr', ar: 'فرنساوي', nat: 'Français', short: 'فر' },
    { code: 'es', ar: 'إسباني', nat: 'Español', short: 'إس' },
    { code: 'it', ar: 'إيطالي', nat: 'Italiano', short: 'إط' },
    { code: 'pt', ar: 'برتغالي', nat: 'Português', short: 'بر' },
    { code: 'tr', ar: 'تركي', nat: 'Türkçe', short: 'تر' },
    { code: 'ru', ar: 'روسي', nat: 'Русский', short: 'رو' },
    { code: 'nl', ar: 'هولندي', nat: 'Nederlands', short: 'هل' },
    { code: 'pl', ar: 'بولندي', nat: 'Polski', short: 'بو' },
    { code: 'sv', ar: 'سويدي', nat: 'Svenska', short: 'سو' },
    { code: 'el', ar: 'يوناني', nat: 'Ελληνικά', short: 'يو' },
    { code: 'ro', ar: 'روماني', nat: 'Română', short: 'روم' },
    { code: 'zh-CN', ar: 'صيني', nat: '中文', short: 'صي' },
    { code: 'ja', ar: 'ياباني', nat: '日本語', short: 'يا' },
    { code: 'ko', ar: 'كوري', nat: '한국어', short: 'كو' },
    { code: 'hi', ar: 'هندي', nat: 'हिन्दी', short: 'هن' },
    { code: 'ur', ar: 'أردو', nat: 'اردو', short: 'أر', rtl: true },
    { code: 'he', ar: 'عبري', nat: 'עברית', short: 'عب', rtl: true },
    { code: 'id', ar: 'إندونيسي', nat: 'Indonesia', short: 'إن' },
    { code: 'th', ar: 'تايلاندي', nat: 'ไทย', short: 'تا' },
    { code: 'vi', ar: 'فيتنامي', nat: 'Tiếng Việt', short: 'في' }
  ];
  var BY = {};
  LANGS.forEach(function (l) { BY[l.code] = l; });

  function nameOf(code) { return code === 'auto' ? 'تلقائي' : (BY[code] ? BY[code].ar : code); }
  function shortOf(code) { return code === 'auto' ? 'تلقائي' : (BY[code] ? BY[code].short : code); }
  function rtlOf(code) { return !!(BY[code] && BY[code].rtl); }
  function baseOf(code) { return String(code || '').toLowerCase().split('-')[0]; }
  function sameLang(a, b) { return !!a && !!b && baseOf(a) === baseOf(b); }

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
    theme: document.getElementById('themeBtn'),
    sheetWrap: document.getElementById('sheetWrap'),
    sheetTitle: document.getElementById('sheetTitle'),
    sheetSearch: document.getElementById('sheetSearch'),
    sheetList: document.getElementById('sheetList'),
    sheetClose: document.getElementById('sheetClose')
  };

  var state = { from: 'auto', to: 'en' };
  var last = null;
  var busy = false;
  var speakNext = 'normal';
  var speakToken = 0;
  var audioEl = null;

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
  function setStatus(msg) {
    el.status.textContent = msg || '';
    el.status.classList.remove('info');
  }
  function setInfo(msg) {
    el.status.textContent = msg || '';
    el.status.classList.add('info');
    setTimeout(function () {
      if (el.status.textContent === msg) { el.status.textContent = ''; el.status.classList.remove('info'); }
    }, 5000);
  }
  function setBusy(on) {
    busy = on;
    el.go.disabled = on;
    el.go.textContent = on ? 'بيترجم…' : 'ترجم';
  }

  function guessLang(text) {
    if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text)) return 'ar';
    if (/[\u0400-\u04FF]/.test(text)) return 'ru';
    if (/[\u0370-\u03FF]/.test(text)) return 'el';
    if (/[\u0590-\u05FF]/.test(text)) return 'he';
    if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(text)) return 'ko';
    if (/[\u3040-\u30FF]/.test(text)) return 'ja';
    if (/[\u4E00-\u9FFF\u3400-\u4DBF]/.test(text)) return 'zh-CN';
    if (/[\u0900-\u097F]/.test(text)) return 'hi';
    if (/[\u0E00-\u0E7F]/.test(text)) return 'th';
    return 'en';
  }

  function syncDir() {
    el.srcLang.textContent = nameOf(state.from);
    el.dstLang.textContent = nameOf(state.to);
    el.srcLang.classList.add('on');
    el.dstLang.classList.remove('on');
    el.srcLang.setAttribute('data-code', state.from);
    el.dstLang.setAttribute('data-code', state.to);
    if (last) el.result.dir = rtlOf(last.to) ? 'rtl' : 'ltr';
  }

  function saveDir() { write(KEYS.dir, state); }

  function loadDir() {
    var saved = read(KEYS.dir, null);
    if (saved && typeof saved === 'object') {
      if (saved.from === 'auto' || BY[saved.from]) state.from = saved.from;
      if (BY[saved.to]) state.to = saved.to;
    }
    if (state.from !== 'auto' && state.from === state.to) state.to = state.to === 'ar' ? 'en' : 'ar';
  }

  function flip() {
    if (state.from === 'auto') {
      state.from = state.to;
      state.to = state.to === 'ar' ? 'en' : 'ar';
    } else {
      var t = state.from; state.from = state.to; state.to = t;
    }
    if (state.from === state.to) state.to = state.to === 'ar' ? 'en' : 'ar';
    syncDir();
    saveDir();
  }

  /* ---------- language sheet ---------- */
  var sheetTarget = 'to';

  function openSheet(which) {
    sheetTarget = which;
    el.sheetTitle.textContent = which === 'to' ? 'الترجمة إلى' : 'اللغة الأصلية';
    el.sheetSearch.value = '';
    renderSheet('');
    el.sheetWrap.hidden = false;
    document.body.classList.add('sheet-open');
    setTimeout(function () { try { el.sheetSearch.focus(); } catch (e) {} }, 80);
  }

  function closeSheet() {
    el.sheetWrap.hidden = true;
    document.body.classList.remove('sheet-open');
  }

  function renderSheet(query) {
    var q = (query || '').trim().toLowerCase();
    var current = sheetTarget === 'to' ? state.to : state.from;
    var rows = [{ code: 'auto', ar: 'تلقائي', nat: 'Auto detect', short: 'تلقائي' }].concat(LANGS);
    el.sheetList.innerHTML = '';
    var shown = 0;
    rows.forEach(function (l) {
      if (sheetTarget === 'to' && l.code === 'auto') return;
      if (q) {
        var hay = (l.ar + ' ' + l.nat + ' ' + l.code + ' ' + (l.short || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return;
      }
      shown++;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'lang-row' + (l.code === current ? ' sel' : '');
      b.setAttribute('data-code', l.code);

      var box = document.createElement('span');
      box.className = 'lang-row-txt';
      var nm = document.createElement('span');
      nm.className = 'lang-row-name';
      nm.textContent = l.ar;
      var nat = document.createElement('span');
      nat.className = 'lang-row-nat';
      nat.textContent = l.nat;
      box.appendChild(nm);
      box.appendChild(nat);
      b.appendChild(box);

      if (l.code === current) {
        var tick = document.createElement('span');
        tick.className = 'lang-row-tick';
        tick.textContent = '✓';
        b.appendChild(tick);
      }

      b.addEventListener('click', function () { choose(l.code); });
      el.sheetList.appendChild(b);
    });
    if (!shown) {
      var empty = document.createElement('p');
      empty.className = 'sheet-empty';
      empty.textContent = 'مفيش لغة بالاسم ده.';
      el.sheetList.appendChild(empty);
    }
  }

  function choose(code) {
    if (sheetTarget === 'to') {
      if (code === 'auto') code = 'en';
      if (code === state.from) state.from = state.to;
      state.to = code;
    } else {
      if (code !== 'auto' && code === state.to) {
        state.to = state.from !== 'auto' ? state.from : (code === 'ar' ? 'en' : 'ar');
      }
      state.from = code;
    }
    if (state.from !== 'auto' && state.from === state.to) state.to = state.to === 'ar' ? 'en' : 'ar';
    closeSheet();
    syncDir();
    saveDir();
  }

  /* ---------- translation engines ---------- */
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
      return { text: out, detected: typeof d[2] === 'string' ? d[2] : '' };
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
      return { text: decodeEntities(txt).trim(), detected: '' };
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
      var win = rest.slice(0, limit);
      var m = win.match(/[.!?؟\n]\s/g);
      if (m && m.length) {
        var idx = win.lastIndexOf(m[m.length - 1]);
        cut = idx + m[m.length - 1].length;
      }
      if (cut < limit * 0.4) {
        var sp = win.lastIndexOf(' ');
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
    var detected = '';
    return parts.reduce(function (chain, part) {
      return chain.then(function () {
        return fn(part, from, to).then(function (r) {
          out.push(r.text);
          if (!detected && r.detected) detected = r.detected;
        });
      });
    }, Promise.resolve()).then(function () { return { text: out.join(' '), detected: detected }; });
  }

  /* ---------- main ---------- */
  function run() {
    var text = el.input.value.trim();
    if (!text || busy) return;

    if (state.from !== 'auto' && state.from === state.to) {
      state.to = state.to === 'ar' ? 'en' : 'ar';
      syncDir(); saveDir();
    }

    stopSpeech();
    setBusy(true);
    setStatus('');

    attempt(text, 0)
      .then(function (res) { showResult(text, res); })
      .catch(function () {
        setStatus('مش قادر أوصل للترجمة دلوقتي. اتأكد من النت وجرب تاني.');
      })
      .then(function () { setBusy(false); });
  }

  function attempt(text, depth) {
    var from = state.from;
    var to = state.to;
    return translateAll(text, from, to, gtxOne, 1600)
      .catch(function () {
        var mmFrom = from === 'auto' ? guessLang(text) : from;
        return translateAll(text, mmFrom, to, mmOne, 450).then(function (r) {
          r.engine = 'محرك احتياطي';
          return r;
        });
      })
      .then(function (res) {
        if (!res.text) throw new Error('empty');
        var detected = from === 'auto' ? (res.detected || guessLang(text)) : from;
        if (from === 'auto' && depth === 0 && sameLang(detected, to)) {
          state.to = to === 'ar' ? 'en' : 'ar';
          syncDir(); saveDir();
          return attempt(text, depth + 1);
        }
        res.from = detected;
        res.to = to;
        return res;
      });
  }

  function showResult(q, res) {
    last = { q: q, r: res.text, from: res.from, to: res.to, ts: Date.now() };
    el.card.hidden = false;
    el.result.textContent = res.text;
    el.result.dir = rtlOf(res.to) ? 'rtl' : 'ltr';
    el.result.setAttribute('lang', res.to);
    el.engine.textContent = res.engine || (nameOf(res.from) + ' → ' + nameOf(res.to));
    el.fav.classList.remove('starred');
    el.fav.textContent = 'حفظ';
    resetSpeak();
    addHistory(last);
  }

  /* ---------- history ---------- */
  function addHistory(item) {
    var list = read(KEYS.hist, []);
    list = list.filter(function (x) { return !(x.q === item.q && x.from === item.from && x.to === item.to); });
    list.unshift({ q: item.q, r: item.r, from: item.from, to: item.to, ts: item.ts });
    list = list.slice(0, MAX_HIST);
    write(KEYS.hist, list);
    renderHistory();
  }

  function showItem(item) {
    el.input.value = item.q;
    updateCounter();
    state.from = item.from || 'auto';
    state.to = item.to || 'en';
    if (!BY[state.to]) state.to = 'en';
    if (!BY[state.from] && state.from !== 'auto') state.from = 'auto';
    syncDir(); saveDir();
    el.result.textContent = item.r;
    el.result.dir = rtlOf(state.to) ? 'rtl' : 'ltr';
    el.engine.textContent = nameOf(state.from) + ' → ' + nameOf(state.to);
    el.card.hidden = false;
    last = { q: item.q, r: item.r, from: state.from, to: state.to, ts: item.ts };
    el.fav.classList.toggle('starred', isFav(last));
    el.fav.textContent = isFav(last) ? 'محفوظة ✓' : 'حفظ';
    resetSpeak();
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
      tag.textContent = shortOf(item.from) + '→' + shortOf(item.to);
      b.appendChild(tag);
      b.addEventListener('click', function () { showItem(item); });
      el.histList.appendChild(b);
    });
  }

  /* ---------- favorites ---------- */
  function favKey(x) { return (x.from || '') + '|' + (x.to || '') + '|' + x.q; }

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
      box.addEventListener('click', function () { showItem(item); });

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
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(ok, fallback);
    } else { fallback(); }
  }

  /* ---------- speech (server audio, no phone voice needed) ---------- */
  function getAudio() {
    if (!audioEl) {
      audioEl = new Audio();
      audioEl.preload = 'auto';
      audioEl.setAttribute('playsinline', '');
    }
    return audioEl;
  }

  function ttsUrl(text, lang) {
    return 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob'
      + '&tl=' + encodeURIComponent(lang)
      + '&q=' + encodeURIComponent(text);
  }

  function playOne(url, rate) {
    return new Promise(function (resolve, reject) {
      var a = getAudio();
      var settled = false;
      var watch = null;

      // Loading a new source resets playbackRate to defaultPlaybackRate,
      // so the rate has to be re-applied after every load.
      function applyRate() {
        try {
          a.defaultPlaybackRate = rate;
          a.playbackRate = rate;
          a.preservesPitch = true;
        } catch (e) {}
      }

      function finish(ok, err) {
        if (settled) return;
        settled = true;
        clearTimeout(watch);
        a.removeEventListener('ended', onEnd);
        a.removeEventListener('error', onError);
        a.removeEventListener('playing', onPlaying);
        a.removeEventListener('loadedmetadata', applyRate);
        a.removeEventListener('canplay', applyRate);
        if (ok) resolve(); else reject(err || new Error('audio'));
      }
      function onEnd() { finish(true); }
      function onError() { finish(false, new Error('audio error')); }
      function onPlaying() {
        applyRate();
        clearTimeout(watch);
        var dur = isFinite(a.duration) && a.duration > 0 ? a.duration : 20;
        watch = setTimeout(function () { finish(false, new Error('audio stall')); }, (dur / rate + 8) * 1000);
      }

      watch = setTimeout(function () { finish(false, new Error('audio timeout')); }, 9000);
      a.addEventListener('ended', onEnd);
      a.addEventListener('error', onError);
      a.addEventListener('playing', onPlaying);
      a.addEventListener('loadedmetadata', applyRate);
      a.addEventListener('canplay', applyRate);

      try { a.pause(); } catch (e) {}
      a.defaultPlaybackRate = rate;
      a.src = url;
      applyRate();

      var p = a.play();
      applyRate();
      if (p && typeof p.catch === 'function') {
        p.catch(function (e) { finish(false, e); });
      }
    });
  }

  function playAll(parts, i, lang, rate, token) {
    if (token !== speakToken || i >= parts.length) return Promise.resolve(true);
    return playOne(ttsUrl(parts[i], lang), rate).then(function () {
      return playAll(parts, i + 1, lang, rate, token);
    }).catch(function () {
      if (token !== speakToken) return true;
      return i === 0 ? false : true;
    });
  }

  function deviceSpeak(txt, lang, rate) {
    if (!('speechSynthesis' in window)) return false;
    var voices = [];
    try { voices = speechSynthesis.getVoices() || []; } catch (e) { return false; }
    var want = String(lang || '').toLowerCase();
    var base = baseOf(want);
    var match = null;
    for (var i = 0; i < voices.length; i++) {
      var vl = String(voices[i].lang || '').toLowerCase();
      if (vl === want || vl.split('-')[0] === base) { match = voices[i]; break; }
    }
    if (!match) return false;
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(txt);
      u.lang = match.lang;
      u.voice = match;
      u.rate = rate;
      speechSynthesis.speak(u);
      return true;
    } catch (e) { return false; }
  }

  function resetSpeak() {
    speakNext = 'normal';
    el.speak.classList.remove('playing');
    el.speak.removeAttribute('data-playing');
    el.speak.setAttribute('data-speed', 'normal');
    el.speak.textContent = 'سماع';
  }

  function stopSpeech() {
    speakToken++;
    if (audioEl) { try { audioEl.pause(); } catch (e) {} }
    if ('speechSynthesis' in window) { try { speechSynthesis.cancel(); } catch (e) {} }
    el.speak.classList.remove('playing');
    el.speak.removeAttribute('data-playing');
  }

  function speak() {
    var txt = (el.result.textContent || '').trim();
    if (!txt) return;
    var lang = (last && last.to) || state.to;
    var mode = speakNext;
    var rate = mode === 'slow' ? SLOW_RATE : 1;

    stopSpeech();
    var token = speakToken;

    speakNext = mode === 'normal' ? 'slow' : 'normal';
    el.speak.setAttribute('data-speed', speakNext);
    el.speak.textContent = speakNext === 'slow' ? 'سماع بطيء' : 'سماع';
    el.speak.setAttribute('data-mode', mode);
    el.speak.classList.add('playing');
    el.speak.setAttribute('data-playing', '1');

    var parts = chunk(txt, TTS_LIMIT);

    playAll(parts, 0, lang, rate, token).then(function (ok) {
      if (token !== speakToken) return;
      el.speak.classList.remove('playing');
      el.speak.removeAttribute('data-playing');
      if (!ok) {
        var used = deviceSpeak(txt, lang, rate);
        if (!used) setInfo('الصوت مش راجع دلوقتي. جرب تاني بعد شوية.');
      }
    });
  }

  function useAsInput() {
    if (!last) return;
    el.input.value = last.r;
    updateCounter();
    if (BY[last.to]) { state.from = last.to; }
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
  el.input.addEventListener('input', updateCounter);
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
  el.srcLang.addEventListener('click', function () { openSheet('from'); });
  el.dstLang.addEventListener('click', function () { openSheet('to'); });
  el.sheetClose.addEventListener('click', closeSheet);
  el.sheetWrap.addEventListener('click', function (e) {
    if (e.target === el.sheetWrap) closeSheet();
  });
  el.sheetSearch.addEventListener('input', function () { renderSheet(el.sheetSearch.value); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !el.sheetWrap.hidden) closeSheet();
  });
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
    try { speechSynthesis.getVoices(); } catch (e) {}
    try {
      speechSynthesis.addEventListener('voiceschanged', function () { speechSynthesis.getVoices(); });
    } catch (e) {}
  }

  applyTheme(read(KEYS.theme, 'dark'));
  loadDir();
  syncDir();
  resetSpeak();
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

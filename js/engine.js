/* ═════════════════════════════════════════════════════════════
   engine.js — pembungkus presentasi
   Tugasnya: memuat slide, scaling, transisi, navigasi, fullscreen.
   Daftar slide ada di slides.js — file ini jarang perlu diubah.

   API untuk <script> di dalam file slide (dijalankan dalam function
   scope sendiri, jadi aman dari bentrok antar slide):
       root            elemen <section> slide ini
       onEnter(fn)     dipanggil tiap slide ini tampil
       onLeave(fn)     dipanggil setelah slide ditinggalkan (bersihkan RAF/timer)
       onStep(fn)      fn(stepSekarang, stepMaks) tiap tahap data-step berubah
   ═════════════════════════════════════════════════════════════ */
(() => {
  'use strict';

  const W = 1920, H = 1080;
  const DEFAULT_TRANSITION = 'slide';
  const IDLE_MS = 2600;

  const $ = (s, r = document) => r.querySelector(s);
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safe = (fn, ...args) => { try { fn(...args); } catch (e) { console.error('[deck]', e); } };

  const stage = $('#stage');
  const host = $('#slides');
  const loader = $('#loader');
  const loaderMsg = $('#loader-msg');
  const progress = $('#progress');
  const hint = $('#scroll-hint');
  const curEl = $('#cur');
  const totalEl = $('#total');

  const slides = [];
  let current = -1;

  /* durasi transisi dibaca dari --t di base.css supaya selalu sinkron */
  const transitionMs = () => {
    const v = getComputedStyle(stage).getPropertyValue('--t').trim() || '.9s';
    return parseFloat(v) * (v.endsWith('ms') ? 1 : 1000);
  };

  /* ── Scaling stage 1920x1080 ─────────────────────────────── */
  function fit() {
    const s = Math.min(innerWidth / W, innerHeight / H);
    stage.style.transform = `translate(-50%, -50%) scale(${s})`;
  }

  /* ── Syntax highlight untuk <pre class="code"> ───────────── */
  const KW = new Set(('abstract assert boolean break byte case catch char class const continue default do double ' +
    'else enum extends final finally float for goto if implements import instanceof int interface long native new ' +
    'package permits private protected public record return sealed short static strictfp super switch synchronized ' +
    'this throw throws transient try var void volatile while yield true false null').split(' '));

  const JAVA_RE = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*")|(@\w+)|\b(\d[\d_]*(?:\.\d+)?[LlFfDd]?)\b|\b([A-Za-z_$][\w$]*)\b/g;

  function highlightJava(src) {
    let out = '', last = 0, m;
    JAVA_RE.lastIndex = 0;
    while ((m = JAVA_RE.exec(src))) {
      const t = m[0];
      let cls = '';
      if (m[1]) cls = 'cm';
      else if (m[2]) cls = 'st';
      else if (m[3]) cls = 'an';
      else if (m[4]) cls = 'nu';
      else if (KW.has(t)) cls = 'kw';
      else if (/^[A-Z]/.test(t)) cls = 'ty';
      out += esc(src.slice(last, m.index)) + (cls ? `<span class="tk-${cls}">${esc(t)}</span>` : esc(t));
      last = m.index + t.length;
    }
    return out + esc(src.slice(last));
  }

  function highlightSh(src) {
    return src.split('\n').map(line => {
      if (/^\s*#/.test(line)) return `<span class="tk-cm">${esc(line)}</span>`;
      const m = line.match(/^(\s*\$?\s*)(\S+)(.*)$/);
      if (m && /^\s*\$/.test(line)) return `${esc(m[1])}<span class="tk-kw">${esc(m[2])}</span>${esc(m[3])}`;
      return esc(line);
    }).join('\n');
  }

  function dedent(text) {
    const lines = text.replace(/\t/g, '    ').split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    const ind = Math.min(...lines.filter(l => l.trim()).map(l => l.match(/^ */)[0].length));
    return lines.map(l => l.slice(Number.isFinite(ind) ? ind : 0)).join('\n');
  }

  function highlightAll(el) {
    el.querySelectorAll('pre.code').forEach(pre => {
      if (pre.dataset.hl) return;
      const raw = dedent(pre.textContent);
      pre.innerHTML = pre.dataset.lang === 'sh' ? highlightSh(raw) : highlightJava(raw);
      pre.dataset.hl = '1';
    });
  }

  /* ── Membangun slide dari HTML hasil fetch ───────────────── */
  function makeSlide(url, html, i) {
    const el = document.createElement('section');
    el.className = 'slide is-next';
    el.id = `slide-${i + 1}`;
    el.tabIndex = -1;
    el.dataset.src = url;

    const s = {
      url, el, i,
      transition: DEFAULT_TRANSITION,
      steps: [], maxStep: 0, step: 0,
      enterCbs: [], leaveCbs: [], stepCbs: [],
      entered: false, timer: 0, code: ''
    };

    const tpl = document.createElement('template');
    tpl.innerHTML = html;

    // <script> di dalam slide tidak dijalankan global — diambil lalu dieksekusi di function scope sendiri
    const scripts = [...tpl.content.querySelectorAll('script')];
    s.code = scripts.map(x => x.textContent).join('\n;\n');
    scripts.forEach(x => x.remove());

    el.append(tpl.content);

    const tr = el.querySelector(':scope > [data-transition]');
    if (tr) s.transition = tr.dataset.transition;

    s.steps = [...el.querySelectorAll('[data-step]')];
    s.maxStep = Math.max(0, ...s.steps.map(e => parseInt(e.dataset.step, 10) || 0));
    el.style.setProperty('--step', 0);
    el.style.setProperty('--max-step', s.maxStep);

    highlightAll(el);
    el.addEventListener('scroll', () => { if (current === i) updateHint(); }, { passive: true });
    return s;
  }

  function runScript(s) {
    if (!s.code.trim()) return;
    try {
      new Function('root', 'onEnter', 'onLeave', 'onStep', `${s.code}\n//# sourceURL=${s.url}.js`)(
        s.el,
        fn => s.enterCbs.push(fn),
        fn => s.leaveCbs.push(fn),
        fn => s.stepCbs.push(fn)
      );
    } catch (err) {
      console.error(`[deck] Error pada script ${s.url}:`, err);
    }
  }

  const errorSlide = (url, msg, i) => makeSlide(url, `
    <div class="frame">
      <p class="eyebrow">Gagal memuat slide</p>
      <h2 class="h-lg">${esc(url)}</h2>
      <p class="lead">${esc(msg)} — cek nama file di <b>js/slides.js</b>.</p>
    </div>`, i);

  /* ── Step (data-step) ────────────────────────────────────── */
  function setStep(s, n) {
    n = Math.max(0, Math.min(s.maxStep, n));
    s.step = n;
    s.steps.forEach(e => e.classList.toggle('is-shown', (parseInt(e.dataset.step, 10) || 0) <= n));
    s.el.style.setProperty('--step', n);
    s.stepCbs.forEach(fn => safe(fn, n, s.maxStep));
  }

  /* ── Pindah slide ────────────────────────────────────────── */
  function finishLeave(s, dir) {
    if (slides[current] === s) return;       // ternyata sudah kembali ke slide ini
    s.el.scrollTop = 0;
    if (dir < 0) setStep(s, 0);              // mundur → slide yang ditinggalkan dikembalikan ke awal
    if (s.entered) {
      s.entered = false;
      s.leaveCbs.forEach(fn => safe(fn));
    }
  }

  function goTo(target) {
    target = Math.max(0, Math.min(slides.length - 1, target));
    if (target === current) return;

    const from = current;
    const dir = target > from ? 1 : -1;
    const incoming = slides[target];
    const outgoing = slides[from];

    // 1. tipe transisi mengikuti slide yang MASUK; slide masuk di-snap dulu ke posisi awal tipe itu
    stage.dataset.transition = incoming.transition;
    incoming.el.classList.add('no-anim');
    void incoming.el.offsetWidth;
    incoming.el.classList.remove('no-anim');

    // 2. kondisi step slide masuk: maju → mulai dari 0, mundur → tampil lengkap
    clearTimeout(incoming.timer);
    if (dir > 0 && incoming.step !== 0) setStep(incoming, 0);
    if (dir < 0) setStep(incoming, incoming.maxStep);

    // 3. ganti status semua slide
    slides.forEach((s, i) => {
      s.el.classList.toggle('is-prev', i < target);
      s.el.classList.toggle('is-active', i === target);
      s.el.classList.toggle('is-next', i > target);
    });
    current = target;

    // 4. slide keluar dibersihkan setelah transisi selesai
    if (outgoing) {
      clearTimeout(outgoing.timer);
      outgoing.timer = setTimeout(() => finishLeave(outgoing, dir), transitionMs() + 80);
    }

    // 5. slide masuk aktif
    if (!incoming.entered) {
      incoming.entered = true;
      incoming.enterCbs.forEach(fn => safe(fn));
    }
    requestAnimationFrame(() => incoming.el.focus({ preventScroll: true }));

    updateUI();
    setTimeout(updateHint, 450);
    setTimeout(updateHint, 1400);
  }

  function next() {
    const s = slides[current];
    if (!s) return;
    if (s.step < s.maxStep) setStep(s, s.step + 1);
    else goTo(current + 1);
  }

  function prev() {
    const s = slides[current];
    if (!s) return;
    if (s.step > 0) setStep(s, s.step - 1);
    else goTo(current - 1);
  }

  /* ── UI: progress, counter, hash, hint scroll ────────────── */
  function updateUI() {
    curEl.textContent = String(current + 1).padStart(2, '0');
    progress.style.transform = `scaleX(${(current + 1) / slides.length})`;
    history.replaceState(null, '', `#${current + 1}`);
  }

  function updateHint() {
    const s = slides[current];
    if (!s) return;
    const more = s.el.scrollHeight - s.el.clientHeight - s.el.scrollTop > 12;
    hint.classList.toggle('show', more);
  }

  function scrollSlide(dir, page) {
    const el = slides[current] && slides[current].el;
    if (!el) return;
    el.scrollBy({ top: dir * (page ? el.clientHeight * 0.85 : 150), behavior: 'smooth' });
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else {
      const p = document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
      if (p && p.catch) p.catch(() => {});
    }
  }

  /* ── Input ───────────────────────────────────────────────── */
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case 'ArrowRight': e.preventDefault(); if (!e.repeat) next(); break;
      case 'ArrowLeft':  e.preventDefault(); if (!e.repeat) prev(); break;
      case 'ArrowDown':  e.preventDefault(); scrollSlide(1); break;
      case 'ArrowUp':    e.preventDefault(); scrollSlide(-1); break;
      case 'PageDown':   e.preventDefault(); scrollSlide(1, true); break;
      case 'PageUp':     e.preventDefault(); scrollSlide(-1, true); break;
      case 'Home':       e.preventDefault(); goTo(0); break;
      case 'End':        e.preventDefault(); goTo(slides.length - 1); break;
      case 'f': case 'F': e.preventDefault(); toggleFullscreen(); break;
    }
  });

  let tx = null, ty = null;
  $('#viewport').addEventListener('touchstart', e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
  $('#viewport').addEventListener('touchend', e => {
    if (tx === null) return;
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    tx = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) (dx < 0 ? next : prev)();
  }, { passive: true });

  [['#btn-prev', () => prev()], ['#btn-next', () => next()], ['#btn-fs', toggleFullscreen]].forEach(([sel, fn]) => {
    const b = $(sel);
    b.addEventListener('mousedown', e => e.preventDefault());   // jangan curi fokus dari slide
    b.addEventListener('click', fn);
  });

  let idleTimer = 0;
  function wake() {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => document.body.classList.add('idle'), IDLE_MS);
  }
  ['pointermove', 'pointerdown', 'touchstart'].forEach(ev => addEventListener(ev, wake, { passive: true }));

  addEventListener('resize', () => { fit(); updateHint(); });
  addEventListener('hashchange', () => goTo(startIndex()));

  const startIndex = () => {
    const n = parseInt(location.hash.slice(1), 10);
    return Number.isFinite(n) ? n - 1 : 0;
  };

  /* ── Boot ────────────────────────────────────────────────── */
  function fail(html) {
    loader.classList.add('error');
    loaderMsg.innerHTML = html;
  }

  async function boot() {
    fit();
    wake();

    if (location.protocol === 'file:') {
      return fail('Halaman dibuka lewat <b>file://</b> — browser memblokir fetch().<br>Jalankan server lokal di folder ini:<br><code>python -m http.server 8000</code><br>lalu buka <b>http://localhost:8000</b>');
    }
    if (typeof SLIDES === 'undefined' || !SLIDES.length) {
      return fail('Daftar slide kosong. Isi array <b>SLIDES</b> di <code>js/slides.js</code>');
    }

    totalEl.textContent = String(SLIDES.length).padStart(2, '0');

    const results = await Promise.allSettled(SLIDES.map(async url => {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    }));

    results.forEach((r, i) => {
      const s = r.status === 'fulfilled'
        ? makeSlide(SLIDES[i], r.value, i)
        : errorSlide(SLIDES[i], String(r.reason && r.reason.message || r.reason), i);
      slides.push(s);
      host.append(s.el);
    });
    slides.forEach(runScript);                 // setelah semua ada di DOM

    if (document.fonts && document.fonts.ready) {
      await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]);
    }

    goTo(startIndex());
    requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.remove('no-anim')));
    loader.classList.add('done');
  }

  window.Deck = { next, prev, goTo, toggleFullscreen, get index() { return current; }, get length() { return slides.length; } };

  boot().catch(err => { console.error(err); fail(esc(err.message || err)); });
})();

/*
 * Interactive dot field for the hero section.
 *
 * - A calm grid of dots with a slow brightness wave drifting across it.
 * - The cursor acts like a lens: nearby dots are pushed outward, grow and
 *   tint to the accent color, then spring back with a little wobble.
 * - Click/tap sends a shockwave ring that ripples through the grid.
 * - With no pointer activity, soft ripples appear now and then.
 *
 * Respects prefers-reduced-motion (draws one still frame), pauses when the
 * hero is off-screen or the tab is hidden, and follows light/dark theme.
 */
(() => {
  const wrap = document.querySelector('.hero-wrap');
  const canvas = wrap && wrap.querySelector('.hero-canvas');
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext('2d');

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const darkMode = matchMedia('(prefers-color-scheme: dark)');

  const SPACING = 26;          // grid gap in px
  const LENS_RADIUS = 150;     // cursor influence radius
  const LENS_PUSH = 11;        // max outward displacement from the cursor
  const SPRING = 0.075;        // pull back to target
  const DAMPING = 0.84;        // < 1 gives the wobble
  const IDLE_RIPPLE_MS = 4200; // soft ripple cadence when nobody interacts

  let W = 0, H = 0, dpr = 1;
  let dots = [];
  let waves = [];
  let colors = { dot: [120, 113, 108], accent: [15, 118, 110] };
  let running = false, onScreen = true, rafId = 0, lastT = 0, time = 0;
  let idleClock = 0, lastInput = -1e9;
  const mouse = { x: -1e4, y: -1e4, active: false };

  /* ---------- the photo moves like one big dot of the field ---------- */
  const photoEl = wrap.querySelector('.hero-photo');
  const PHOTO_PUSH = 18;       // max displacement of the photo in px
  const photo = {
    cx: 0, cy: 0, r: 0,          // resting center and radius (canvas coords)
    x: 0, y: 0, vx: 0, vy: 0,    // spring offset from rest
    ring: -1,                    // glow ring progress (0..1), -1 = none
  };

  const rand = (a, b) => a + Math.random() * (b - a);

  function hexToRgb(hex, fallback) {
    const m = hex.trim().replace('#', '');
    if (!/^[0-9a-f]{6}$/i.test(m)) return fallback;
    return [parseInt(m.slice(0, 2), 16), parseInt(m.slice(2, 4), 16), parseInt(m.slice(4, 6), 16)];
  }

  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    colors.dot = hexToRgb(cs.getPropertyValue('--field-dot'), colors.dot);
    colors.accent = hexToRgb(cs.getPropertyValue('--accent'), colors.accent);
  }

  /* ---------- grid ---------- */
  function buildGrid() {
    dots = [];
    const cols = Math.ceil(W / SPACING) + 1;
    const rows = Math.ceil(H / SPACING) + 1;
    const offX = (W - (cols - 1) * SPACING) / 2;
    const offY = (H - (rows - 1) * SPACING) / 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const hx = offX + c * SPACING, hy = offY + r * SPACING;
        dots.push({ hx, hy, x: hx, y: hy, vx: 0, vy: 0, heat: 0 });
      }
    }
  }

  function addWave(x, y, strength = 1) {
    waves.push({ x, y, r: 0, strength, hitPhoto: false });
  }

  function measurePhoto() {
    if (!photoEl) return;
    const prev = photoEl.style.transform;
    photoEl.style.transform = 'none';             // measure the resting position
    const pr = photoEl.getBoundingClientRect();
    const cr = canvas.getBoundingClientRect();
    photoEl.style.transform = prev;
    photo.cx = pr.left - cr.left + pr.width / 2;
    photo.cy = pr.top - cr.top + pr.height / 2;
    photo.r = pr.width / 2;
  }

  /*
   * Same rules as a dot: the cursor lens and passing waves set a target
   * offset, and the photo springs toward it with the same spring and damping.
   * Distances are measured from the photo's edge so it reacts like a dot
   * at its rim would. No tilt, scale or distortion: the image never deforms.
   */
  function stepPhoto(k, dt) {
    if (!photoEl || !photo.r) return;
    let tx = 0, ty = 0;

    if (mouse.active) {
      const dx = photo.cx - mouse.x, dy = photo.cy - mouse.y;
      const dist = Math.hypot(dx, dy) || 0.01;
      const edge = Math.max(0, dist - photo.r);
      if (edge < LENS_RADIUS) {
        const f = 1 - edge / LENS_RADIUS;
        tx += (dx / dist) * f * f * PHOTO_PUSH;
        ty += (dy / dist) * f * f * PHOTO_PUSH;
      }
    }

    for (const w of waves) {
      const dx = photo.cx - w.x, dy = photo.cy - w.y;
      const dist = Math.hypot(dx, dy) || 0.01;
      const band = (dist - photo.r - w.r) / 28;
      if (!w.hitPhoto && w.r >= dist - photo.r) { w.hitPhoto = true; photo.ring = 0; }
      if (band > 3 || band < -3) continue;
      const amp = Math.exp(-band * band) * w.strength;
      tx += (dx / dist) * amp * PHOTO_PUSH;
      ty += (dy / dist) * amp * PHOTO_PUSH;
    }

    photo.vx = (photo.vx + (tx - photo.x) * SPRING * k) * Math.pow(DAMPING, k);
    photo.vy = (photo.vy + (ty - photo.y) * SPRING * k) * Math.pow(DAMPING, k);
    photo.x += photo.vx * k;
    photo.y += photo.vy * k;
    photoEl.style.transform = `translate(${photo.x.toFixed(2)}px, ${photo.y.toFixed(2)}px)`;

    // glow ring when a wave passes, like dots lighting up
    if (photo.ring >= 0) {
      photo.ring += dt / 900;
      if (photo.ring > 1) {
        photo.ring = -1;
        photoEl.style.removeProperty('--ring');
      } else {
        const [ar, ag, ab] = colors.accent, p = photo.ring;
        photoEl.style.setProperty('--ring', `0 0 0 ${(4 + p * 26).toFixed(1)}px rgba(${ar},${ag},${ab},${(0.45 * (1 - p)).toFixed(3)})`);
      }
    }
  }

  function resetPhoto() {
    if (!photoEl) return;
    Object.assign(photo, { x: 0, y: 0, vx: 0, vy: 0, ring: -1 });
    photoEl.style.transform = '';
    photoEl.style.removeProperty('--ring');
  }

  /* ---------- simulation ---------- */
  function step(k, dt) {
    time += dt * 0.001;

    for (const w of waves) {
      w.r += 6 * k;
      w.strength *= Math.pow(0.985, k);
    }
    waves = waves.filter((w) => w.strength > 0.04 && w.r < Math.hypot(W, H));

    for (const d of dots) {
      let tx = d.hx, ty = d.hy, heat = 0;

      // cursor lens
      if (mouse.active) {
        const dx = d.hx - mouse.x, dy = d.hy - mouse.y;
        const dist = Math.hypot(dx, dy);
        if (dist < LENS_RADIUS && dist > 0.01) {
          const f = 1 - dist / LENS_RADIUS;
          const push = f * f * LENS_PUSH;
          tx += (dx / dist) * push;
          ty += (dy / dist) * push;
          heat = Math.max(heat, f);
        }
      }

      // shockwaves: a gaussian band around each ring's radius
      for (const w of waves) {
        const dx = d.hx - w.x, dy = d.hy - w.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        const band = (dist - w.r) / 28;
        if (band > 3 || band < -3) continue;
        const amp = Math.exp(-band * band) * w.strength;
        tx += (dx / dist) * amp * 16;
        ty += (dy / dist) * amp * 16;
        heat = Math.max(heat, amp);
      }

      // spring toward target, damped so it wobbles a little
      d.vx = (d.vx + (tx - d.x) * SPRING * k) * Math.pow(DAMPING, k);
      d.vy = (d.vy + (ty - d.y) * SPRING * k) * Math.pow(DAMPING, k);
      d.x += d.vx * k;
      d.y += d.vy * k;

      // heat rises fast and cools slowly (leaves a short afterglow)
      d.heat = heat > d.heat ? heat : d.heat + (heat - d.heat) * 0.06 * k;
    }

    stepPhoto(k, dt);
  }

  /* ---------- drawing ---------- */
  function draw() {
    ctx.clearRect(0, 0, W, H);
    const [dr, dg, db] = colors.dot;
    const [ar, ag, ab] = colors.accent;

    for (const d of dots) {
      // slow diagonal brightness wave so the field is alive when idle
      const ambient = 0.5 + 0.5 * Math.sin(time * 0.9 - d.hx * 0.008 - d.hy * 0.012);
      const h = Math.min(1, d.heat);
      const alpha = 0.22 + ambient * 0.18 + h * 0.6;
      const radius = 1.1 + ambient * 0.35 + h * 2.1;

      const r = Math.round(dr + (ar - dr) * h);
      const g = Math.round(dg + (ag - dg) * h);
      const b = Math.round(db + (ab - db) * h);
      ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
      ctx.beginPath();
      ctx.arc(d.x, d.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /* ---------- loop control ---------- */
  function frame(t) {
    const dt = Math.min(50, t - (lastT || t));   // clamp after tab switches
    lastT = t;
    const k = dt / 16.67;

    idleClock += dt;
    if (idleClock > IDLE_RIPPLE_MS && t - lastInput > 3000) {
      idleClock = 0;
      addWave(rand(W * 0.45, W), rand(0, H), 0.55);
    }

    step(k, dt);
    draw();
    rafId = requestAnimationFrame(frame);
  }

  function shouldRun() {
    return onScreen && !document.hidden && !reduceMotion.matches;
  }

  function update() {
    if (shouldRun() && !running) {
      running = true;
      lastT = 0;
      rafId = requestAnimationFrame(frame);
    } else if (!shouldRun() && running) {
      running = false;
      cancelAnimationFrame(rafId);
    }
    if (reduceMotion.matches) {
      waves = []; mouse.active = false;
      for (const d of dots) { d.x = d.hx; d.y = d.hy; d.vx = d.vy = 0; d.heat = 0; }
      resetPhoto();
      draw();
    }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    W = Math.max(1, rect.width);
    H = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildGrid();
    measurePhoto();
    if (!running) draw();
  }

  /* ---------- input ---------- */
  function localPoint(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  wrap.addEventListener('pointermove', (e) => {
    if (reduceMotion.matches) return;
    const p = localPoint(e);
    mouse.x = p.x; mouse.y = p.y; mouse.active = true;
    lastInput = performance.now();
  });
  wrap.addEventListener('pointerleave', () => { mouse.active = false; });
  wrap.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') mouse.active = false; });
  wrap.addEventListener('pointerdown', (e) => {
    if (reduceMotion.matches || e.target.closest('a, button')) return;
    // clicking the photo starts the wave from the photo itself
    const p = photoEl && e.target === photoEl ? { x: photo.cx, y: photo.cy } : localPoint(e);
    addWave(p.x, p.y, 1);
    lastInput = performance.now();
  });

  /* ---------- wiring ---------- */
  readColors();
  resize();
  new ResizeObserver(resize).observe(canvas);
  if (photoEl && !photoEl.complete) photoEl.addEventListener('load', measurePhoto, { once: true });
  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; update(); }).observe(wrap);
  document.addEventListener('visibilitychange', update);
  reduceMotion.addEventListener('change', update);
  darkMode.addEventListener('change', () => { readColors(); if (!running) draw(); });
  update();
})();

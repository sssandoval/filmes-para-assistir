/* =========================================================================
   Filmes para Assistir — animations.js
   - PopcornPhysics: pipocas com momentum (gravidade, rotação, quique) que
     herdam a velocidade do gesto e podem ser "chutadas" com o dedo/mouse
   - ClickMomentum: objetos clicados inclinam na direção do toque e voltam
     com mola (squash + overshoot)
   - GenieScroll: cada filme em tela cheia emerge/é sugado no scroll.
     Usa posições em cache (zero leitura de layout por frame) e só
     transform/opacity (GPU).
   ========================================================================= */
(function () {
  'use strict';

  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COARSE = window.matchMedia('(pointer: coarse)').matches;
  const HAS_GSAP = typeof gsap !== 'undefined';
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const smooth = (t) => t * t * (3 - 2 * t);

  /* -----------------------------------------------------------------------
     Rastreador de ponteiro (velocidade do gesto) — compartilhado
     ----------------------------------------------------------------------- */
  const Pointer = { x: 0, y: 0, vx: 0, vy: 0, t: 0 };
  window.addEventListener('pointermove', (e) => {
    const now = performance.now();
    const dt = Math.max(8, now - Pointer.t) / 1000;
    Pointer.vx = Pointer.vx * 0.6 + ((e.clientX - Pointer.x) / dt) * 0.4;
    Pointer.vy = Pointer.vy * 0.6 + ((e.clientY - Pointer.y) / dt) * 0.4;
    Pointer.x = e.clientX; Pointer.y = e.clientY; Pointer.t = now;
    if (window.FX_ENGINE.popcorn) window.FX_ENGINE.popcorn.sweep(Pointer);
  }, { passive: true });
  window.addEventListener('pointerdown', (e) => {
    Pointer.x = e.clientX; Pointer.y = e.clientY; Pointer.t = performance.now();
    Pointer.vx = 0; Pointer.vy = 0;
  }, { passive: true });

  function buildSprites() {
      const sprites = [];
      const S = 64;
      for (let v = 0; v < 6; v++) {
        const c = document.createElement('canvas');
        c.width = c.height = S;
        const g = c.getContext('2d');
        g.translate(S / 2, S / 2);
        g.fillStyle = '#9a6327';
        g.beginPath();
        g.ellipse(rand(-3, 3), rand(3, 7), 6, 4, rand(0, Math.PI), 0, Math.PI * 2);
        g.fill();
        const puffs = 5 + ((Math.random() * 3) | 0);
        for (let i = 0; i < puffs; i++) {
          const a = (i / puffs) * Math.PI * 2 + rand(-0.4, 0.4);
          const d = rand(6, 11);
          const r = rand(8, 13);
          const x = Math.cos(a) * d;
          const y = Math.sin(a) * d - 2;
          const grad = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
          grad.addColorStop(0, '#fffdf6');
          grad.addColorStop(0.6, '#f6ead0');
          grad.addColorStop(0.92, v % 3 === 0 ? '#e9c867' : '#dcc596');
          grad.addColorStop(1, 'rgba(170,130,70,0.9)');
          g.fillStyle = grad;
          g.beginPath();
          g.arc(x, y, r, 0, Math.PI * 2);
          g.fill();
        }
        sprites.push(c);
      }
      return sprites;
    }

  /* -----------------------------------------------------------------------
     1. POPCORN PHYSICS
     ----------------------------------------------------------------------- */
  class PopcornPhysics {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: true });
      this.particles = [];
      this.running = false;
      this.last = 0;
      this.gravity = 2200;
      this.max = COARSE ? 280 : 420;
      this.sprites = buildSprites();
      this.loop = this.loop.bind(this);
      let rt;
      window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => this.resize(), 120); });
      this.resize();
    }

    resize() {
      // em telas densas 1.5x já fica nítido e custa bem menos que 2x/3x
      this.dpr = Math.min(window.devicePixelRatio || 1, COARSE ? 1.5 : 2);
      this.w = window.innerWidth;
      this.h = window.innerHeight;
      this.canvas.width = Math.round(this.w * this.dpr);
      this.canvas.height = Math.round(this.h * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }


    /**
     * Explosão a partir de (x, y). O gesto atual (Pointer.vx/vy) é herdado
     * pelas pipocas: arrastar e soltar "arremessa" a explosão.
     */
    burst(x, y, opts = {}) {
      const count = Math.round((opts.count || 20) * 1.5 * (REDUCED ? 0.3 : 1));
      const power = opts.power || 1;
      const spread = opts.spread || 1.1;
      const inherit = opts.inherit === false ? 0 : 0.35;
      const ivx = clamp(Pointer.vx, -1800, 1800) * inherit;
      const ivy = clamp(Pointer.vy, -1800, 1800) * inherit;

      // empurra as pipocas que já estão na tela (transferência de momentum)
      this.impulse(x, y, 200, 1200 * power);
      (window.FX_ENGINE.fields || []).forEach((f) => f.explodeAtClient(x, y, power));

      for (let i = 0; i < count; i++) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * spread;
        const speed = rand(380, 900) * power;
        this.particles.push({
          k: 0,
          x, y,
          vx: Math.cos(angle) * speed + ivx,
          vy: Math.sin(angle) * speed + ivy,
          rot: rand(0, 6.28),
          vr: rand(-11, 11),
          size: rand(15, 27),
          sprite: this.sprites[(Math.random() * this.sprites.length) | 0],
          life: 0,
          maxLife: rand(2.8, 4.2),
          alpha: 1,
          rest: false,
          squash: 0,
        });
      }
      const sparks = Math.round(count * 0.4);
      for (let i = 0; i < sparks; i++) {
        const angle = rand(0, 6.28);
        const speed = rand(120, 460) * power;
        this.particles.push({
          k: 1, x, y,
          vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 160,
          size: rand(1.5, 3), color: Math.random() > 0.3 ? '#e9c867' : '#e5341f',
          life: 0, maxLife: rand(0.35, 0.7), alpha: 1,
        });
      }
      if (this.particles.length > this.max) this.particles.splice(0, this.particles.length - this.max);
      this.start();
    }

    burstFromElement(el, opts) {
      const r = el.getBoundingClientRect();
      this.burst(r.left + r.width / 2, r.top + r.height / 2, { ...opts, inherit: false });
    }

    /** Impulso radial: clicar perto de pipocas as arremessa */
    impulse(x, y, radius, strength) {
      const r2 = radius * radius;
      for (const p of this.particles) {
        if (p.k) continue;
        const dx = p.x - x, dy = p.y - y;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        const d = Math.sqrt(d2) || 1;
        const f = (1 - d / radius) * strength;
        p.vx += (dx / d) * f;
        p.vy += (dy / d) * f - f * 0.6;
        p.vr += rand(-10, 10);
        p.rest = false;
        if (p.life > p.maxLife - 1.2) p.life = p.maxLife - 1.2;
      }
      if (this.particles.length) this.start();
    }

    /** Arrastar o dedo/mouse sobre as pipocas transfere a velocidade do gesto */
    sweep(ptr) {
      if (!this.particles.length) return;
      const R = 70, R2 = R * R;
      if (Math.hypot(ptr.vx, ptr.vy) < 90) return;
      for (const p of this.particles) {
        if (p.k) continue;
        const dx = p.x - ptr.x, dy = p.y - ptr.y;
        if (dx * dx + dy * dy > R2) continue;
        p.vx += clamp(ptr.vx, -2800, 2800) * 0.7;
        p.vy += clamp(ptr.vy, -2800, 2800) * 0.7 - 260;
        p.vr += clamp(ptr.vx / 90, -18, 18);
        p.rest = false;
        if (p.life > p.maxLife - 1.2) p.life = p.maxLife - 1.2;
      }
      this.start();
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame(this.loop);
    }

    step(dt) {
      const floor = this.h;
      const ps = this.particles;
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i];
        p.life += dt;
        if (p.k) {
          p.vy += this.gravity * 0.3 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          p.vx *= 0.95; p.vy *= 0.95;
          p.alpha = 1 - p.life / p.maxLife;
        } else {
          const r = p.size * 0.5;
          if (!p.rest) {
            p.vy += this.gravity * dt;
            p.vx *= 1 - 0.6 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.rot += p.vr * dt;
            if (p.x < r) { p.x = r; p.vx = Math.abs(p.vx) * 0.55; }
            else if (p.x > this.w - r) { p.x = this.w - r; p.vx = -Math.abs(p.vx) * 0.55; }
            if (p.y > floor - r && p.vy > 0) {
              p.y = floor - r;
              p.vy = -p.vy * 0.4;
              p.vx *= 0.7;
              p.vr *= 0.5;
              p.squash = 1;
              if (Math.abs(p.vy) < 80) { p.vy = 0; p.rest = true; }
            }
          } else {
            p.vx *= 1 - 6 * dt;
            p.x += p.vx * dt;
            p.rot += (p.vx / r) * dt; // rola no chão
          }
          if (p.squash > 0) p.squash = Math.max(0, p.squash - dt * 7);
          const fade = p.maxLife - 0.6;
          p.alpha = p.life > fade ? clamp(1 - (p.life - fade) / 0.6, 0, 1) : 1;
        }
        if (p.life >= p.maxLife) {
          ps[i] = ps[ps.length - 1]; // remoção O(1)
          ps.pop();
        }
      }
    }

    draw() {
      const ctx = this.ctx;
      const dpr = this.dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, this.w, this.h);
      for (const p of this.particles) {
        ctx.globalAlpha = p.alpha;
        if (p.k) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = p.color;
          ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        } else {
          const sq = p.squash * 0.25;
          const cos = Math.cos(p.rot), sin = Math.sin(p.rot);
          const sx = (1 + sq) * dpr, sy = (1 - sq) * dpr;
          // matriz direta: mais barato que save/translate/rotate/restore
          ctx.setTransform(cos * sx, sin * sx, -sin * sy, cos * sy, p.x * dpr, p.y * dpr);
          ctx.drawImage(p.sprite, -p.size / 2, -p.size / 2, p.size, p.size);
        }
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
    }

    loop(now) {
      const dt = Math.min(0.033, (now - this.last) / 1000);
      this.last = now;
      this.step(dt);
      this.draw();
      if (this.particles.length) requestAnimationFrame(this.loop);
      else { this.running = false; this.ctx.clearRect(0, 0, this.w, this.h); }
    }
  }


  /* -----------------------------------------------------------------------
     1b. CAMPO DE PIPOCAS (fundo do login e da tela inicial)
     - Pipocas sempre na tela, flutuando em volta de uma "casa" (mola)
     - Mouse/dedo cria um RASTRO DE AR: empurra para os lados, arrasta na
       direção do movimento e gira conforme a velocidade (sem precisar clicar)
     - Toque/clique explode as pipocas em volta
     - Profundidade: as da frente e as do fundo ficam levemente desfocadas
     ----------------------------------------------------------------------- */
  function kernelSprite(S, blurPx) {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    if (blurPx && 'filter' in g) g.filter = `blur(${blurPx}px)`;
    g.translate(S / 2, S / 2);
    const R = S * 0.34;
    // sombra interna / volume
    g.fillStyle = 'rgba(110, 70, 25, 0.35)';
    g.beginPath(); g.arc(R * 0.06, R * 0.18, R * 0.78, 0, 6.283); g.fill();
    const lobes = 6 + ((Math.random() * 4) | 0);
    const order = Array.from({ length: lobes }, (_, i) => i).sort(() => Math.random() - 0.5);
    for (const i of order) {
      const a = (i / lobes) * 6.283 + rand(-0.35, 0.35);
      const d = rand(0.22, 0.58) * R;
      const r = rand(0.36, 0.6) * R;
      const x = Math.cos(a) * d, y = Math.sin(a) * d * 0.88;
      const grad = g.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.05, x, y, r * 1.05);
      grad.addColorStop(0, '#fffbf2');
      grad.addColorStop(0.42, '#f8ead0');
      grad.addColorStop(0.78, '#ebcd93');
      grad.addColorStop(1, '#b8873f');
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(x, y, r, r * rand(0.72, 0.98), a + rand(-0.5, 0.5), 0, 6.283);
      g.fill();
      // dobras da pipoca estourada
      g.strokeStyle = 'rgba(160, 112, 52, 0.28)';
      g.lineWidth = S * 0.012;
      g.beginPath(); g.arc(x, y, r * 0.62, a + 2.0, a + 3.5); g.stroke();
    }
    // casca caramelizada aparecendo
    g.fillStyle = '#9b5a1c';
    for (let k = 0; k < 2; k++) {
      g.beginPath();
      g.ellipse(rand(-0.25, 0.25) * R, rand(0.05, 0.4) * R, R * rand(0.1, 0.16), R * rand(0.06, 0.1), rand(0, 3), 0, 6.283);
      g.fill();
    }
    // brilho
    const hi = g.createRadialGradient(-R * 0.3, -R * 0.4, 0, -R * 0.3, -R * 0.4, R * 0.7);
    hi.addColorStop(0, 'rgba(255,255,255,0.55)');
    hi.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = hi;
    g.beginPath(); g.arc(-R * 0.3, -R * 0.4, R * 0.7, 0, 6.283); g.fill();
    return c;
  }
  let KERNELS = null;
  function kernels() {
    if (KERNELS) return KERNELS;
    const S = COARSE ? 160 : 200;
    KERNELS = { sharp: [], soft: [] };
    for (let i = 0; i < 7; i++) {
      KERNELS.sharp.push(kernelSprite(S, 0));
      KERNELS.soft.push(kernelSprite(S, S * 0.025));
    }
    return KERNELS;
  }

  // ponteiro global (mouse e dedo) compartilhado pelos campos
  const FieldPtr = { x: -9999, y: -9999, px: -9999, py: -9999, vx: 0, vy: 0, t: 0, down: false };
  (function trackFieldPointer() {
    const move = (cx, cy) => {
      const now = performance.now();
      const dt = Math.max(8, now - FieldPtr.t) / 1000;
      if (now - FieldPtr.t < 140 && FieldPtr.x > -9000) {
        FieldPtr.vx = FieldPtr.vx * 0.45 + ((cx - FieldPtr.x) / dt) * 0.55;
        FieldPtr.vy = FieldPtr.vy * 0.45 + ((cy - FieldPtr.y) / dt) * 0.55;
      } else { FieldPtr.vx = 0; FieldPtr.vy = 0; FieldPtr.px = cx; FieldPtr.py = cy; }
      FieldPtr.x = cx; FieldPtr.y = cy; FieldPtr.t = now;
      (window.FX_ENGINE.fields || []).forEach((f) => f.kick());
    };
    window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') move(e.clientX, e.clientY); }, { passive: true });
    window.addEventListener('touchstart', (e) => { FieldPtr.t = 0; const t = e.touches[0]; move(t.clientX, t.clientY); }, { passive: true });
    window.addEventListener('touchmove', (e) => { const t = e.touches[0]; move(t.clientX, t.clientY); }, { passive: true });
    const leave = () => { FieldPtr.x = -9999; FieldPtr.px = -9999; FieldPtr.vx = 0; FieldPtr.vy = 0; };
    window.addEventListener('touchend', () => setTimeout(leave, 80), { passive: true });
    document.addEventListener('mouseleave', leave);
  })();

  class PopcornField {
    /**
     * @param opts { count, mobileCount, min, max, alpha:[a,b], spread:'top'|'all', strength }
     */
    constructor(canvas, host, opts = {}) {
      this.canvas = canvas;
      this.host = host;
      this.o = Object.assign({ count: 120, mobileCount: 70, min: 12, max: 34, alpha: [0.2, 0.75], spread: 'top', strength: 1 }, opts);
      this.ctx = canvas.getContext('2d');
      this.k = kernels();
      this.ps = [];
      this.active = false;
      this.visible = false;
      this.running = false;
      this.t = 0;
      this.loop = this.loop.bind(this);
      this.resize();
      this.spawn();
      new ResizeObserver(() => this.resize()).observe(host);
      new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.kick(); }, { threshold: 0.01 }).observe(host);
    }

    resize() {
      const r = this.host.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, COARSE ? 1.75 : 2);
      this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
      this.canvas.width = Math.round(this.w * this.dpr);
      this.canvas.height = Math.round(this.h * this.dpr);
      if (this.ps.length && (Math.abs((this.aw || 0) - this.w) > 40 || Math.abs((this.ah || 0) - this.h) > 120)) {
        const first = !this.aw || this.aw < 50;
        this.ps.forEach((p) => this.anchor(p));
        if (first) this.ps.forEach((p) => { p.x = p.ax + rand(-30, 30); p.y = p.ay - this.h * rand(0.6, 1.2); p.vx = 0; p.vy = rand(0, 200); });
      }
      if (this.ps.length) this.draw();
    }

    anchor(p) {
      this.aw = this.w; this.ah = this.h;
      p.ax = rand(-0.03, 1.03) * this.w;
      p.ay = this.o.spread === 'top'
        ? (Math.random() < 0.72 ? Math.pow(Math.random(), 1.3) * 0.55 + 0.03 : rand(0.55, 0.98)) * this.h
        : rand(-0.03, 1.03) * this.h;
    }

    spawn() {
      const n = REDUCED ? Math.round(this.o.mobileCount * 0.4) : COARSE ? this.o.mobileCount : this.o.count;
      for (let i = 0; i < n; i++) {
        const depth = Math.random();
        const p = {
          x: 0, y: 0, vx: 0, vy: 0, rot: rand(0, 6.28), vr: rand(-0.4, 0.4),
          depth, phase: rand(0, 6.28), drift: rand(0.4, 1),
          size: this.o.min + (this.o.max - this.o.min) * Math.pow(depth, 1.6) * rand(0.85, 1.1),
          soft: depth > 0.86 || depth < 0.16,
          sprite: (i % 7),
        };
        this.anchor(p);
        p.x = p.ax; p.y = p.ay;
        this.ps.push(p);
      }
      this.ps.sort((a, b) => a.depth - b.depth);
    }

    setActive(on) { this.active = on; if (on) { this.resize(); this.kick(); } }

    kick() {
      if (this.running || !this.active || !this.visible) return;
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame(this.loop);
    }

    explodeAtClient(cx, cy, power = 1) {
      if (!this.active || !this.visible) return;
      const r = this.canvas.getBoundingClientRect();
      const x = cx - r.left, y = cy - r.top;
      if (x < -60 || y < -60 || x > this.w + 60 || y > this.h + 60) return;
      const R = (COARSE ? 240 : 320) * this.o.strength, R2 = R * R;
      for (const p of this.ps) {
        const dx = p.x - x, dy = p.y - y, d2 = dx * dx + dy * dy;
        if (d2 > R2) continue;
        const d = Math.sqrt(d2) || 1;
        const f = (1 - d / R) * 2100 * power * (0.5 + p.depth * 0.8);
        p.vx += (dx / d) * f;
        p.vy += (dy / d) * f - f * 0.3;
        p.vr += rand(-16, 16) * (1 - d / R);
      }
      this.kick();
    }

    loop(now) {
      const dt = Math.min(0.033, (now - this.last) / 1000);
      this.last = now;
      this.t += dt;
      const r = this.canvas.getBoundingClientRect();
      // segmento percorrido pelo ponteiro neste frame (coordenadas locais)
      const live = FieldPtr.x > -9000 && now - FieldPtr.t < 250;
      const ax = FieldPtr.px - r.left, ay = FieldPtr.py - r.top;
      const bx = FieldPtr.x - r.left, by = FieldPtr.y - r.top;
      const sx = bx - ax, sy = by - ay, sl2 = sx * sx + sy * sy || 1;
      const speed = Math.hypot(FieldPtr.vx, FieldPtr.vy);
      const S = this.o.strength;
      const R = (COARSE ? 100 : 130) * S + Math.min(90, speed * 0.04); // rastro mais largo quanto mais rápido
      const R2 = R * R;

      for (const p of this.ps) {
        // flutuação + mola para casa
        const k = 3.5 + p.depth * 3;
        const tx = p.ax + Math.cos(this.t * 0.5 * p.drift + p.phase) * 10 * p.drift;
        const ty = p.ay + Math.sin(this.t * 0.7 * p.drift + p.phase) * 14 * p.drift;
        p.vx += (tx - p.x) * k * dt;
        p.vy += (ty - p.y) * k * dt;

        if (live) {
          // ponto mais próximo do segmento do ponteiro
          let u = ((p.x - ax) * sx + (p.y - ay) * sy) / sl2;
          u = u < 0 ? 0 : u > 1 ? 1 : u;
          const cx = ax + sx * u, cy = ay + sy * u;
          const dx = p.x - cx, dy = p.y - cy, d2 = dx * dx + dy * dy;
          if (d2 < R2) {
            const d = Math.sqrt(d2) || 1, f = 1 - d / R, w = 0.55 + p.depth * 0.7;
            // 1) deslocamento: abre caminho para o cursor
            p.vx += (dx / d) * f * 2400 * S * w * dt;
            p.vy += (dy / d) * f * 2400 * S * w * dt;
            // 2) arrasto do ar: herda a velocidade do gesto
            p.vx += FieldPtr.vx * f * 0.11 * S * w;
            p.vy += FieldPtr.vy * f * 0.11 * S * w;
            // 3) turbulência: redemoinho perpendicular ao movimento
            const side = Math.sign(sx * dy - sy * dx) || 1;
            p.vx += -FieldPtr.vy * side * f * 0.035 * S;
            p.vy += FieldPtr.vx * side * f * 0.035 * S;
            // 4) giro proporcional à velocidade
            p.vr += side * f * Math.min(30, speed * 0.006) * w;
          }
        }
        const damp = Math.pow(0.16, dt);
        p.vx *= damp; p.vy *= damp; p.vr *= Math.pow(0.4, dt);
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.rot += (p.vr + Math.sin(this.t * 0.6 + p.phase) * 0.12) * dt;
      }
      FieldPtr.px = FieldPtr.x; FieldPtr.py = FieldPtr.y;
      FieldPtr.vx *= 0.82; FieldPtr.vy *= 0.82;
      this.draw();
      // sempre animando enquanto estiver visível (flutuação contínua)
      if (this.active && this.visible) requestAnimationFrame(this.loop);
      else this.running = false;
    }

    draw() {
      const ctx = this.ctx, dpr = this.dpr, [a0, a1] = this.o.alpha;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, this.w, this.h);
      for (const p of this.ps) {
        ctx.globalAlpha = a0 + (a1 - a0) * (p.depth < 0.16 ? p.depth * 2 : p.depth);
        const img = (p.soft ? this.k.soft : this.k.sharp)[p.sprite];
        const c = Math.cos(p.rot) * dpr, s = Math.sin(p.rot) * dpr;
        ctx.setTransform(c, s, -s, c, p.x * dpr, p.y * dpr);
        ctx.drawImage(img, -p.size / 2, -p.size / 2, p.size, p.size);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
    }
  }

  /* -----------------------------------------------------------------------
     2. CLICK MOMENTUM — o objeto afunda na direção do toque e volta com mola
     ----------------------------------------------------------------------- */
  const MOMENTUM_SEL = '.btn, .chip-btn, .bnav__item, .topnav__link, .reel__poster, .seg__btn, .ac__item, .merge-slot__stage .poster, .litem, .alt, .me-btn, .w-rec, .poster--details, .poster--result';
  class ClickMomentum {
    constructor() {
      this.el = null;
      if (!HAS_GSAP || REDUCED) return;
      document.addEventListener('pointerdown', (e) => this.down(e), { passive: true });
      ['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => this.up(), { passive: true }));
    }
    down(e) {
      const el = e.target.closest(MOMENTUM_SEL);
      if (!el || el.disabled) return;
      const r = el.getBoundingClientRect();
      const nx = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2), -1, 1);
      const ny = clamp((e.clientY - (r.top + r.height / 2)) / (r.height / 2), -1, 1);
      const big = r.width > 160;
      this.el = el; this.nx = nx; this.ny = ny;
      gsap.to(el, {
        scale: big ? 0.97 : 0.9,
        rotateY: nx * (big ? 7 : 14),
        rotateX: -ny * (big ? 7 : 14),
        x: nx * 2, y: ny * 2,
        transformPerspective: 700,
        duration: 0.14, ease: 'power2.out', overwrite: 'auto',
      });
    }
    up() {
      const el = this.el;
      if (!el) return;
      this.el = null;
      // overshoot oposto ao toque (follow-through) e assentamento elástico
      gsap.timeline()
        .to(el, { scale: 1.04, rotateY: -this.nx * 5, rotateX: this.ny * 5, x: 0, y: 0, duration: 0.16, ease: 'power2.out', overwrite: 'auto' })
        .to(el, { scale: 1, rotateY: 0, rotateX: 0, duration: 0.9, ease: 'elastic.out(1.1, 0.32)', clearProps: 'transform' });
    }
  }

  /* -----------------------------------------------------------------------
     3. GENIE SCROLL — filmes em tela cheia
     ----------------------------------------------------------------------- */
  class GenieScroll {
    constructor() {
      this.items = [];
      this.tops = [];
      this.heights = [];
      this.applied = new Set();
      this.velocity = 0;
      this.smoothV = 0;
      this.lastY = -1;
      this.vY = 0;
      this.vT = 0;
      this.active = false;
      this.index = -1;
      this.onIndex = null;
      this.scroller = null; // área de rolagem do catálogo (em vez da página inteira)
      this.enabled = !REDUCED && HAS_GSAP;
      this.tick = this.tick.bind(this);
      let rt;
      window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => this.measure(), 150); });
      if (this.enabled) gsap.ticker.add(this.tick);
    }

    /** O catálogo rola dentro de um container próprio (encaixe nativo de um filme por gesto) */
    setScroller(el) {
      this.scroller = el;
      // sem animação (movimento reduzido): ainda precisa avisar qual filme está na tela
      if (!this.enabled) el.addEventListener('scroll', () => this.updateIndex(), { passive: true });
    }
    scrollY() { return this.scroller ? this.scroller.scrollTop : window.scrollY; }
    viewH() { return this.scroller ? this.scroller.clientHeight : window.innerHeight; }

    updateIndex() {
      const y = this.scrollY();
      let best = -1, bestD = Infinity;
      for (let i = 0; i < this.items.length; i++) {
        const d = Math.abs(this.tops[i] - y);
        if (d < bestD && d < this.viewH()) { bestD = d; best = i; }
      }
      if (best !== this.index) { this.index = best; if (this.onIndex) this.onIndex(best); }
    }

    setItems(els, observeEl) {
      this.applied.forEach((i) => this.reset(this.items[i]));
      this.applied.clear();
      this.items = els;
      this.index = -1;
      if (observeEl && !this.ro && 'ResizeObserver' in window) {
        this.ro = new ResizeObserver(() => this.measure());
        this.ro.observe(observeEl);
      }
      this.measure();
      if (!this.enabled && this.onIndex) this.onIndex(0);
    }

    setActive(on) {
      this.active = on;
      if (on) this.measure();
    }

    /** Única leitura de layout — só em render/resize, nunca por frame */
    measure() {
      if (!this.items.length) return;
      const y = this.scrollY();
      const base = this.scroller ? this.scroller.getBoundingClientRect().top : 0;
      this.vh = this.viewH();
      this.tops = this.items.map((el) => el.getBoundingClientRect().top - base + y);
      this.heights = this.items.map((el) => el.offsetHeight || this.vh);
      this.lastY = -1;
    }

    reset(el) {
      const inner = el && el.firstElementChild;
      if (!inner) return;
      inner.style.transform = '';
      inner.style.opacity = '';
      inner.style.willChange = ''; // sai da GPU quando sai da tela
    }

    tick() {
      if (!this.active || !this.items.length) return;
      const y = this.scrollY();
      // velocidade medida direto da rolagem (px/s), suavizada
      const now = performance.now();
      if (this.vT) {
        const dt = Math.max(1, now - this.vT);
        this.velocity = this.velocity * 0.6 + ((y - this.vY) / dt) * 1000 * 0.4;
      }
      this.vY = y; this.vT = now;
      this.smoothV += (this.velocity - this.smoothV) * 0.14;
      if (y === this.lastY && Math.abs(this.smoothV) < 4) return; // nada mudou: zero trabalho
      this.lastY = y;

      const vh = this.vh;
      const skew = clamp(this.smoothV / 520, -3.5, 3.5);
      const stretch = clamp(Math.abs(this.smoothV) / 14000, 0, 0.05);
      let best = -1, bestD = 9;

      for (let i = 0; i < this.items.length; i++) {
        const top = this.tops[i] - y;
        const h = this.heights[i];
        if (top >= vh || top + h <= 0) {
          if (this.applied.has(i)) { this.reset(this.items[i]); this.applied.delete(i); }
          continue;
        }
        const p = top / h; // 1 = entrando por baixo · 0 = encaixado · -1 = saindo por cima
        const d = Math.abs(p);
        if (d < bestD) { bestD = d; best = i; }

        let tf, op;
        if (p > 0) {
          // EMERGINDO: nasce de um ponto na base, estreito embaixo
          const e = smooth(clamp((p - 0.04) / 0.96, 0, 1));
          tf = `perspective(1400px) rotateX(${(24 * e).toFixed(2)}deg) skewY(${(skew * (0.4 + e)).toFixed(2)}deg) scale(${(1 - 0.5 * e).toFixed(4)}, ${(1 - 0.32 * e + stretch).toFixed(4)})`;
          op = 1 - 0.55 * e;
        } else {
          // SUGADO: comprime para um ponto no topo
          const e = smooth(clamp((-p - 0.04) / 0.96, 0, 1));
          tf = `perspective(1400px) rotateX(${(-26 * e).toFixed(2)}deg) skewY(${(skew * (0.4 + e)).toFixed(2)}deg) scale(${(1 - 0.58 * e).toFixed(4)}, ${(1 - 0.4 * e + stretch).toFixed(4)})`;
          op = 1 - 0.65 * e;
        }
        const inner = this.items[i].firstElementChild;
        // só os (no máximo 2) filmes visíveis viram camada de GPU: o fundo desfocado
        // é rasterizado uma vez e a animação só move a camada
        if (!this.applied.has(i)) inner.style.willChange = 'transform, opacity';
        const origin = p > 0 ? 'b' : 't';
        if (inner.dataset.o !== origin) {
          inner.dataset.o = origin;
          inner.style.transformOrigin = p > 0 ? '50% 100%' : '50% 0%';
        }
        inner.style.transform = tf;
        inner.style.opacity = op.toFixed(3);
        this.applied.add(i);
      }
      if (best !== this.index) {
        this.index = best;
        if (this.onIndex) this.onIndex(best);
      }
    }
  }

  /* -----------------------------------------------------------------------
     4. FX HELPERS
     ----------------------------------------------------------------------- */
  const FX = {
    reduced: REDUCED,

    countUp(el, to, { duration = 1.6, suffix = '', decimals = 0 } = {}) {
      if (!el) return;
      if (!HAS_GSAP || REDUCED) { el.textContent = to.toFixed(decimals) + suffix; return; }
      const obj = { v: 0 };
      gsap.to(obj, {
        v: to, duration, ease: 'power3.out',
        onUpdate: () => { el.textContent = obj.v.toFixed(decimals).replace('.', ',') + suffix; },
      });
    },

    viewIn(view) {
      if (!HAS_GSAP || REDUCED) return;
      const items = view.querySelectorAll('[data-reveal]');
      if (items.length) {
        gsap.fromTo(items, { opacity: 0, y: 24 }, {
          opacity: 1, y: 0, duration: 0.7, stagger: 0.06, ease: 'power3.out', clearProps: 'transform',
        });
      }
    },

    slideIn(slide) {
      if (!HAS_GSAP || REDUCED) return;
      gsap.fromTo(slide.querySelectorAll('[data-anim]'), { y: 30, opacity: 0 }, {
        y: 0, opacity: 1, duration: 0.7, stagger: 0.1, ease: 'power3.out',
      });
    },

    mergeFusion(posterA, posterB, target) {
      return new Promise((resolve) => {
        if (!HAS_GSAP || REDUCED || !posterA || !posterB) { resolve(); return; }
        const tr = target.getBoundingClientRect();
        const cx = tr.left + tr.width / 2;
        const cy = Math.min(Math.max(tr.top + 120, 160), window.innerHeight / 2);
        const clone = (el) => {
          const r = el.getBoundingClientRect();
          const c = el.cloneNode(true);
          c.classList.add('fusion-clone');
          Object.assign(c.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: 0, zIndex: 80 });
          document.body.appendChild(c);
          return { c, r };
        };
        const A = clone(posterA), B = clone(posterB);
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          A.c.remove(); B.c.remove();
          resolve();
        };
        setTimeout(finish, 2600); // rAF pausado (aba em 2º plano) não trava o merge
        const to = (o, dir) => ({ x: cx - (o.r.left + o.r.width / 2) + dir * 30, y: cy - (o.r.top + o.r.height / 2) });
        gsap.timeline({ onComplete: finish })
          .to(A.c, { ...to(A, -1), rotate: -8, duration: 0.75, ease: 'power3.inOut' }, 0)
          .to(B.c, { ...to(B, 1), rotate: 8, duration: 0.75, ease: 'power3.inOut' }, 0)
          .to(A.c, { x: to(A, 0).x, rotate: 0, scale: 0.7, duration: 0.4, ease: 'power2.in' }, 0.8)
          .to(B.c, { x: to(B, 0).x, rotate: 0, scale: 0.7, duration: 0.4, ease: 'power2.in' }, 0.8)
          .add(() => {
            const P = window.FX_ENGINE.popcorn;
            if (P) P.burst(cx, cy, { count: 44, power: 1.2, spread: 2, inherit: false });
          }, 1.15)
          .to([A.c, B.c], { opacity: 0, scale: 0.2, duration: 0.25 }, 1.18);
      });
    },

    resultIn(el) {
      if (!HAS_GSAP || REDUCED) return;
      gsap.fromTo(el, { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.9, ease: 'power4.out', clearProps: 'transform' });
      const bar = el.querySelector('.compat__fill');
      if (bar) gsap.fromTo(bar, { width: '0%' }, { width: bar.dataset.value + '%', duration: 1.6, ease: 'power3.out', delay: 0.3 });
    },
  };

  window.FX_ENGINE = {
    FX,
    popcorn: null,
    genie: null,
    momentum: null,
    field: null,
    authField: null,
    fields: [],
    init() {
      const canvas = document.getElementById('popcorn-canvas');
      if (canvas) this.popcorn = new PopcornPhysics(canvas);
      const fc = document.getElementById('popcorn-field');
      if ('ResizeObserver' in window) {
        if (fc) this.field = new PopcornField(fc, fc.parentElement, { count: 110, mobileCount: 60, min: 14, max: 40, alpha: [0.14, 0.72], spread: 'top' });
        const ac = document.getElementById('popcorn-auth');
        if (ac) this.authField = new PopcornField(ac, ac.parentElement, { count: 110, mobileCount: 44, min: 40, max: COARSE ? 112 : 170, alpha: [0.45, 1], spread: 'all', strength: 1.3 });
        this.fields = [this.field, this.authField].filter(Boolean);
      }
      this.genie = new GenieScroll();
      this.momentum = new ClickMomentum();
    },
  };
})();

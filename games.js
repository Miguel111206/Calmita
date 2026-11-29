// Minijuegos tranquilos: sin puntos, sin tiempo, sin forma de perder.
(() => {
  const $ = (s) => document.querySelector(s);
  const C = window.CALMA;
  const S = C.sfx;
  const canvas = $("#lienzo");
  const g = canvas.getContext("2d");
  const botonAccion = $("#btn-juego-accion");
  const fraseEl = $("#frase-juego");

  let w = 0, h = 0, actual = null, raf = 0, ultimo = 0, fraseTimer = null;
  const rnd = (a, b) => a + Math.random() * (b - a);

  function ajustar() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (actual && actual.ajustar) actual.ajustar();
  }

  // ================= BURBUJAS =================
  const burbujas = {
    lista: [], reventadas: [], t: 0,
    iniciar() { this.lista = []; this.reventadas = []; for (let i = 0; i < 11; i++) this.nueva(true); },
    nueva(inicial) {
      const r = rnd(26, 62);
      this.lista.push({
        x: rnd(r, Math.max(r + 1, w - r)),
        y: inicial ? rnd(0, h) : h + r + rnd(0, 120),
        r, v: rnd(14, 30), fase: rnd(0, 6.28), amp: rnd(8, 18),
      });
    },
    cuadro(dt) {
      this.t += dt;
      for (const b of this.lista) { b.y -= b.v * dt; b.x += Math.sin(this.t * 0.8 + b.fase) * b.amp * dt; }
      this.lista = this.lista.filter((b) => b.y > -b.r - 10);
      while (this.lista.length < 11) this.nueva(false);

      const tinte = C.color("--circulo") || "#d6f1f0";
      for (const b of this.lista) {
        const gr = g.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.1, b.x, b.y, b.r);
        gr.addColorStop(0, "rgba(255,255,255,0.35)");
        gr.addColorStop(1, "rgba(255,255,255,0.06)");
        g.beginPath(); g.arc(b.x, b.y, b.r, 0, 6.283);
        g.fillStyle = gr; g.fill();
        g.lineWidth = 2; g.strokeStyle = "rgba(255,255,255,0.5)"; g.stroke();
        g.beginPath(); g.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.14, 0, 6.283);
        g.fillStyle = "rgba(255,255,255,0.7)"; g.fill();
      }
      this.reventadas = this.reventadas.filter((p) => (p.t += dt) < 0.7);
      for (const p of this.reventadas) {
        const k = p.t / 0.7;
        g.beginPath(); g.arc(p.x, p.y, p.r * (1 + k * 0.5), 0, 6.283);
        g.strokeStyle = `rgba(255,255,255,${0.6 * (1 - k)})`; g.lineWidth = 2; g.stroke();
        for (const q of p.gotas) {
          g.beginPath();
          g.arc(p.x + q.dx * k * 40, p.y + q.dy * k * 40, 3 * (1 - k), 0, 6.283);
          g.fillStyle = tinte; g.globalAlpha = 1 - k; g.fill(); g.globalAlpha = 1;
        }
      }
    },
    tocar(x, y) {
      for (let i = this.lista.length - 1; i >= 0; i--) {
        const b = this.lista[i];
        if (Math.hypot(b.x - x, b.y - y) < b.r + 8) {
          this.lista.splice(i, 1);
          this.reventadas.push({
            x: b.x, y: b.y, r: b.r, t: 0,
            gotas: Array.from({ length: 8 }, (_, n) => ({ dx: Math.cos(n * 0.785), dy: Math.sin(n * 0.785) })),
          });
          S.burbuja((62 - b.r) / 36);
        }
      }
    },
    abajo(x, y) { this.tocar(x, y); },
    mover(x, y, presionado) { if (presionado) this.tocar(x, y); },
  };

  // ================= ESTANQUE =================
  const estanque = {
    ondas: [], luciernagas: [], t: 0, ultimaOnda: 0, foco: null, focoT: 0, auto: 0,
    iniciar() {
      this.ondas = []; this.t = 0; this.auto = 2;
      this.luciernagas = Array.from({ length: 9 }, () => ({
        x: rnd(0, w), y: rnd(0, h), a: rnd(0, 6.28), v: rnd(14, 30), f: rnd(0, 6.28),
      }));
    },
    ondaEn(x, y, auto) { this.ondas.push({ x, y, t: 0 }); S.gota(auto ? 0.5 : 1); },
    cuadro(dt) {
      this.t += dt;
      this.auto -= dt;
      if (this.auto <= 0) { this.ondaEn(rnd(40, w - 40), rnd(120, h - 120), true); this.auto = rnd(4, 7); }

      this.ondas = this.ondas.filter((o) => (o.t += dt) < 4);
      for (const o of this.ondas) {
        const k = o.t / 4;
        for (let i = 0; i < 3; i++) {
          const rad = o.t * 80 - i * 22;
          if (rad <= 0) continue;
          g.beginPath(); g.arc(o.x, o.y, rad, 0, 6.283);
          g.strokeStyle = `rgba(255,255,255,${0.5 * (1 - k) * (1 - i * 0.25)})`;
          g.lineWidth = 2 - i * 0.4; g.stroke();
        }
      }

      this.focoT -= dt;
      for (const l of this.luciernagas) {
        l.a += rnd(-1, 1) * dt * 2.2;
        let vx = Math.cos(l.a) * l.v, vy = Math.sin(l.a) * l.v;
        if (this.foco && this.focoT > 0) {          // se acercan despacito al toque
          const dx = this.foco.x - l.x, dy = this.foco.y - l.y, d = Math.hypot(dx, dy) || 1;
          if (d > 50) { vx += (dx / d) * 28; vy += (dy / d) * 28; }
        }
        l.x += vx * dt; l.y += vy * dt;
        if (l.x < 10 || l.x > w - 10 || l.y < 10 || l.y > h - 10) {
          l.a = Math.atan2(h / 2 - l.y, w / 2 - l.x);
          l.x = Math.min(Math.max(l.x, 10), w - 10); l.y = Math.min(Math.max(l.y, 10), h - 10);
        }
        const brillo = 0.55 + 0.45 * Math.sin(this.t * 1.6 + l.f);
        const gr = g.createRadialGradient(l.x, l.y, 0, l.x, l.y, 22);
        gr.addColorStop(0, `rgba(255,244,176,${0.9 * brillo})`);
        gr.addColorStop(1, "rgba(255,244,176,0)");
        g.fillStyle = gr; g.beginPath(); g.arc(l.x, l.y, 22, 0, 6.283); g.fill();
      }
    },
    abajo(x, y) { this.ondaEn(x, y); this.foco = { x, y }; this.focoT = 4; this.ultimaOnda = performance.now(); },
    mover(x, y, presionado) {
      if (!presionado) return;
      this.foco = { x, y }; this.focoT = 4;
      if (performance.now() - this.ultimaOnda > 260) { this.ondaEn(x, y); this.ultimaOnda = performance.now(); }
    },
  };

  // ================= ARENA ZEN =================
  const ARENAS = { mar: "#e6dcc3", bosque: "#d4d9bd", noche: "#9a9cc0" };
  const arena = {
    ultimo: null, alisando: 0, limpia: false, tUlt: 0, vel: 0,
    accion: "Alisar",
    pintarFondo(alfa = 1) {
      g.globalAlpha = alfa;
      g.fillStyle = ARENAS[C.ambiente()] || ARENAS.mar;
      g.fillRect(0, 0, w, h);
      g.globalAlpha = 1;
    },
    iniciar() { this.ultimo = null; this.alisando = 0; this.pintarFondo(); },
    ajustar() { this.pintarFondo(); },
    cuadro() {
      if (this.alisando > 0) { this.pintarFondo(0.08); this.alisando--; }
    },
    surco(a, b) {
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d < 0.5) return;
      const nx = -dy / d, ny = dx / d;
      g.lineCap = "round";
      for (const k of [-1, 0, 1]) {
        const o = k * 14;
        g.beginPath(); g.moveTo(a.x + nx * o, a.y + ny * o); g.lineTo(b.x + nx * o, b.y + ny * o);
        g.strokeStyle = "rgba(60,45,20,0.20)"; g.lineWidth = 6; g.stroke();
        g.beginPath(); g.moveTo(a.x + nx * o + 2, a.y + ny * o + 2); g.lineTo(b.x + nx * o + 2, b.y + ny * o + 2);
        g.strokeStyle = "rgba(255,255,255,0.45)"; g.lineWidth = 2; g.stroke();
      }
    },
    abajo(x, y) { this.ultimo = { x, y }; this.tUlt = performance.now(); this.vel = 0; },
    mover(x, y, presionado) {
      if (!presionado || !this.ultimo) return;
      const p = { x, y }, ahora = performance.now();
      const dt = Math.max(8, ahora - this.tUlt);
      this.vel += (Math.hypot(x - this.ultimo.x, y - this.ultimo.y) / dt * 1000 - this.vel) * 0.4;  // px/s suavizado
      this.tUlt = ahora;
      this.surco(this.ultimo, p);
      this.ultimo = p;
      S.arenaMover(this.vel);
    },
    soltar() { this.ultimo = null; S.arenaDetener(); },
    alAccion() { this.alisando = 40; S.alisar(); },
  };

  // ================= ESTRELLAS =================
  const estrellas = {
    fondo: [], puntos: [], lineas: [], previo: null, t: 0, alfaGlobal: 1, cambiando: 0,
    accion: "Otro cielo",
    iniciar() {
      this.t = 0; this.previo = null; this.lineas = []; this.cambiando = 0; this.alfaGlobal = 1;
      this.fondo = Array.from({ length: 70 }, () => ({ x: rnd(0, w), y: rnd(0, h), r: rnd(0.6, 1.6), f: rnd(0, 6.28) }));
      const cols = 3, filas = 4, n = [];
      const mx = 50, mt = 110, mb = 90;
      const cw = (w - 2 * mx) / cols, ch = (h - mt - mb) / filas;
      for (let i = 0; i < cols; i++) for (let j = 0; j < filas; j++) {
        if (Math.random() < 0.3) continue;
        n.push({ x: mx + cw * (i + rnd(0.2, 0.8)), y: mt + ch * (j + rnd(0.2, 0.8)), on: false, glow: 0 });
      }
      this.puntos = n.length >= 6 ? n : n.concat(Array.from({ length: 6 - n.length }, () =>
        ({ x: rnd(mx, w - mx), y: rnd(mt, h - mb), on: false, glow: 0 })));
    },
    ajustar() { this.iniciar(); },
    cuadro(dt) {
      this.t += dt;
      if (this.cambiando > 0) {
        this.cambiando -= dt;
        this.alfaGlobal = Math.max(0, this.cambiando / 1.2);
        if (this.cambiando <= 0) this.iniciar();
      }
      g.globalAlpha = this.alfaGlobal;
      for (const s of this.fondo) {
        g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.283);
        g.fillStyle = `rgba(255,255,255,${0.35 + 0.3 * Math.sin(this.t * 1.2 + s.f)})`; g.fill();
      }
      for (const l of this.lineas) {
        l.a = Math.min(1, l.a + dt * 1.5);
        g.beginPath(); g.moveTo(l.p.x, l.p.y); g.lineTo(l.q.x, l.q.y);
        g.strokeStyle = `rgba(255,255,255,${0.55 * l.a})`; g.lineWidth = 1.6; g.stroke();
      }
      for (const p of this.puntos) {
        p.glow += ((p.on ? 1 : 0) - p.glow) * Math.min(1, dt * 4);
        const pulso = p.on ? 1 : 0.65 + 0.35 * Math.sin(this.t * 2 + p.x);
        const rad = 12 + p.glow * 16;
        const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 2);
        gr.addColorStop(0, `rgba(255,255,255,${(0.35 + 0.6 * p.glow) * pulso})`);
        gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, rad * 2, 0, 6.283); g.fill();
        g.beginPath(); g.arc(p.x, p.y, 3 + p.glow * 2, 0, 6.283);
        g.fillStyle = "#fff"; g.fill();
      }
      g.globalAlpha = 1;
    },
    abajo(x, y) {
      if (this.cambiando > 0) return;
      let mejor = null, d = 44;
      for (const p of this.puntos) {
        const dd = Math.hypot(p.x - x, p.y - y);
        if (!p.on && dd < d) { d = dd; mejor = p; }
      }
      if (!mejor) return;
      mejor.on = true;
      if (this.previo) this.lineas.push({ p: this.previo, q: mejor, a: 0 });
      this.previo = mejor;
      S.estrella(this.puntos.indexOf(mejor));
      if (this.puntos.every((p) => p.on)) { this.cambiando = 3.2; S.cielo(); }   // pausa tranquila y luego otro cielo
    },
    mover() {},
    alAccion() { if (!this.cambiando) this.cambiando = 1.2; },
  };

  const JUEGOS = { burbujas, estanque, arena, estrellas };

  // ================= Bucle y entradas =================
  function bucle(ahora) {
    const dt = Math.min(0.05, (ahora - ultimo) / 1000);
    ultimo = ahora;
    if (actual.limpia !== false) g.clearRect(0, 0, w, h);
    actual.cuadro(dt);
    raf = requestAnimationFrame(bucle);
  }

  function abrir(nombre) {
    S.detener();                      // al cambiar de juego: nada del anterior queda sonando
    C.preparar();                     // dentro del toque: crea/reanuda el audio (iOS)
    C.duck(true);                     // el ambiente baja un poco para oír el juego
    document.body.classList.add("en-juego");
    C.mostrar("pantalla-juego");
    document.body.classList.toggle("arena-activa", nombre === "arena");
    ajustar();
    actual = JUEGOS[nombre];
    if (actual.limpia === false) g.clearRect(0, 0, w, h);
    actual.iniciar();
    botonAccion.hidden = !actual.accion;
    botonAccion.textContent = actual.accion || "";
    fraseEl.textContent = C.siguienteFrase();
    fraseEl.classList.remove("oculta");
    clearInterval(fraseTimer);
    fraseTimer = setInterval(() => C.cambiarFrase(fraseEl), 25000);
    ultimo = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(bucle);
  }

  function cerrar() {
    cancelAnimationFrame(raf); clearInterval(fraseTimer);
    S.detener(); C.duck(false); C.liberar();
    document.body.classList.remove("en-juego");
    actual = null;
    document.body.classList.remove("arena-activa");
    C.mostrar("pantalla-inicio");
  }

  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let presionado = false;
  canvas.addEventListener("pointerdown", (e) => {
    if (!actual) return;
    presionado = true; canvas.setPointerCapture(e.pointerId);
    C.reanudar();
    actual.abajo(...pos(e));
  });
  canvas.addEventListener("pointermove", (e) => { if (actual) actual.mover(...pos(e), presionado); });
  const soltar = () => { presionado = false; if (actual && actual.soltar) actual.soltar(); };
  canvas.addEventListener("pointerup", soltar);
  canvas.addEventListener("pointercancel", soltar);

  document.querySelectorAll("[data-juego]").forEach((b) =>
    b.addEventListener("click", () => abrir(b.dataset.juego)));
  $("#btn-juego-volver").addEventListener("click", cerrar);
  botonAccion.addEventListener("click", () => actual && actual.alAccion && actual.alAccion());
  window.addEventListener("resize", () => { if (actual) ajustar(); });
  document.addEventListener("visibilitychange", () => {
    if (!actual) return;
    if (document.hidden) { cancelAnimationFrame(raf); if (actual.soltar) actual.soltar(); }
    else { ultimo = performance.now(); raf = requestAnimationFrame(bucle); }
  });

  arena.limpia = false;
})();

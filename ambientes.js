// Sonido ambiente de Calma: todo sintetizado con Web Audio (sin archivos de audio).
// Perfiles: mar, bosque, noche (del ambiente) y blanco, rosa, marron, lluvia (ruidos).
// Los eventos aleatorios se programan por anticipación sobre ctx.currentTime (ventanas ~10 s).
(() => {
  const rnd = (a, b) => a + Math.random() * (b - a);
  const entero = (a, b) => Math.floor(rnd(a, b + 1));

  // Ajuste de sonoridad por perfil (medida A-ponderada, ver verificar-sonido.js)
  const NIVEL = { mar: 0.75, bosque: 0.35, noche: 0.88, blanco: 0.073, rosa: 0.081, marron: 0.30, lluvia: 0.132 };
  const ADELANTO = 10;      // s programados por anticipado
  const REVISION = 2500;    // ms entre revisiones del planificador
  const ENTRADA = 2;        // s, fundido de entrada
  const CRUCE = 1.5;        // s, crossfade entre perfiles
  const SALIDA = 0.35;      // s, fundido al apagar

  // ---------- Buffers de ruido (una sola vez por frecuencia de muestreo) ----------
  const buffers = {};
  function bufferRuido(ctx, tipo) {
    const sr = ctx.sampleRate, clave = tipo + sr;
    if (buffers[clave]) return buffers[clave];
    const N = Math.round(sr * 8), F = Math.round(sr * 0.5);
    const crudo = new Float32Array(N + F);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, m = 0;
    for (let i = 0; i < crudo.length; i++) {
      const w = Math.random() * 2 - 1;
      if (tipo === "blanco") crudo[i] = w;
      else if (tipo === "rosa") {            // Paul Kellet: -3 dB/octava
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
        crudo[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
      } else { m = (m + 0.0025 * w) / 1.0025; crudo[i] = m; }   // marrón: -6 dB/octava
    }
    // Bucle sin clic: la cola se mezcla (potencia constante) con el inicio
    const d = new Float32Array(N);
    for (let i = 0; i < N; i++) d[i] = crudo[i];
    for (let i = 0; i < F; i++) {
      const a = Math.sin((Math.PI / 2) * (i / F)), c = Math.cos((Math.PI / 2) * (i / F));
      d[i] = crudo[i] * a + crudo[N + i] * c;
    }
    let s = 0; for (let i = 0; i < N; i++) s += d[i] * d[i];
    const k = 0.15 / Math.sqrt(s / N);        // RMS común 0.15
    const buf = ctx.createBuffer(1, N, sr), o = buf.getChannelData(0);
    for (let i = 0; i < N; i++) o[i] = Math.max(-1, Math.min(1, d[i] * k));
    return (buffers[clave] = buf);
  }

  // ---------- Registro de nodos de un perfil (para no dejar nada suelto) ----------
  function nuevoRegistro(ctx) {
    const nodos = new Set(), timers = new Set();
    const R = {
      nodos,
      reg(n) { nodos.add(n); return n; },
      gain(v = 0) { const g = R.reg(ctx.createGain()); g.gain.value = v; return g; },
      filtro(tipo, f, q = 0.7) {
        const n = R.reg(ctx.createBiquadFilter()); n.type = tipo; n.frequency.value = f; n.Q.value = q; return n;
      },
      osc(f) { const o = R.reg(ctx.createOscillator()); o.type = "sine"; o.frequency.value = f; o.start(); return o; },
      ruido(tipo) {
        const s = R.reg(ctx.createBufferSource());
        s.buffer = bufferRuido(ctx, tipo); s.loop = true;
        s.start(0, Math.random() * s.buffer.duration);
        return s;
      },
      pan(v) {
        if (!ctx.createStereoPanner) return null;
        const p = R.reg(ctx.createStereoPanner()); p.pan.value = v; return p;
      },
      // Nodos de un solo evento: se sueltan solos al terminar la fuente
      efimero(fuente, otros) {
        const todos = [fuente, ...otros];
        todos.forEach((n) => nodos.add(n));
        fuente.onended = () => todos.forEach((n) => { try { n.disconnect(); } catch (_) {} nodos.delete(n); });
      },
      parar() {
        timers.forEach(clearTimeout); timers.clear();
        nodos.forEach((n) => {
          try { if (n.stop) n.stop(); } catch (_) {}
          try { n.disconnect(); } catch (_) {}
        });
        nodos.clear();
      },
    };
    return R;
  }

  const cadena = (...ns) => { for (let i = 0; i < ns.length - 1; i++) if (ns[i] && ns[i + 1]) ns[i].connect(ns[i + 1]); };
  // Siguiente instante válido de un planificador (nunca en el pasado)
  const desde = (ctx, t) => Math.max(t, ctx.currentTime + 0.05);

  // Ráfagas lentas e irregulares de volumen (0.05–0.2 Hz → cambios cada 5–20 s)
  function rafagas(ctx, param, lo, hi, fmin, fmax) {
    param.value = (lo + hi) / 2;
    let prox = 0;
    return (hasta) => {
      prox = desde(ctx, prox);
      while (prox < hasta) {
        const periodo = 1 / rnd(fmin, fmax);
        param.setTargetAtTime(rnd(lo, hi), prox, periodo / 3);
        prox += periodo;
      }
    };
  }

  // ---------- Grillos: voces de seno con pulsos de 3 en 3 ----------
  function grillos(ctx, R, out, o) {
    const voces = [];
    for (let i = 0; i < o.n; i++) {
      const f0 = o.f[0] + (o.f[1] - o.f[0]) * (o.n > 1 ? i / (o.n - 1) : 0.5) + rnd(-50, 50);
      const osc = R.osc(f0), env = R.gain(0), pan = R.pan(rnd(-0.85, 0.85));
      cadena(osc, env, pan || out); if (pan) pan.connect(out);
      voces.push({ osc, env, f0, vol: o.vol * rnd(0.6, 1), prox: rnd(0, o.rafaga ? 10 : 1.4), resto: o.rafaga ? entero(...o.rafaga) : 0 });
    }
    const chirp = (v, t) => {
      v.osc.frequency.setValueAtTime(v.f0 * (1 + rnd(-0.012, 0.012)), t);   // leve deriva
      for (let k = 0; k < 3; k++) {
        const on = rnd(0.025, 0.035), off = rnd(0.025, 0.035), ts = t + k * (on + off);
        v.env.gain.setValueAtTime(0, ts);
        v.env.gain.linearRampToValueAtTime(v.vol, ts + 0.005);
        v.env.gain.setValueAtTime(v.vol, ts + on - 0.005);
        v.env.gain.linearRampToValueAtTime(0, ts + on);
      }
    };
    return (hasta) => {
      voces.forEach((v) => {
        v.prox = desde(ctx, v.prox);
        while (v.prox < hasta) {
          const t = v.prox;
          chirp(v, t);
          if (o.rafaga && --v.resto <= 0) { v.prox = t + rnd(...o.pausa); v.resto = entero(...o.rafaga); }
          else v.prox = t + rnd(...o.iv);
        }
      });
    };
  }

  // ---------- Perfiles ----------
  const PERFILES = {
    // Olas irregulares: crece 3–4 s, se retira 4–6 s; espuma con retraso
    mar(ctx, R, out) {
      const marron = R.ruido("marron"), pb = R.filtro("lowpass", 500, 0.5), ola = R.gain(0.1);
      cadena(marron, pb, ola, out);
      const blanco = R.ruido("blanco"), pa = R.filtro("highpass", 2500, 0.7), espuma = R.gain(0);
      cadena(blanco, pa, espuma, out);
      let prox = 0;
      const curva = (T, r, f) => {
        const n = 96, c = new Float32Array(n);
        for (let k = 0; k < n; k++) {
          const u = (k / (n - 1)) * T;
          c[k] = f(u < r ? Math.pow(Math.sin((Math.PI / 2) * (u / r)), 2) : Math.pow(Math.cos((Math.PI / 2) * ((u - r) / (T - r))), 2));
        }
        return c;
      };
      return (hasta) => {
        prox = desde(ctx, prox);
        while (prox < hasta) {
          const r = rnd(3, 4), T = Math.max(r + 4, Math.min(11, r + rnd(4, 6.5))), pico = rnd(0.55, 1);
          ola.gain.setValueCurveAtTime(curva(T, r, (s) => 0.1 + (pico - 0.1) * s), prox, T);
          pb.frequency.setValueCurveAtTime(curva(T, r, (s) => 500 + 400 * s * pico), prox, T);
          // la espuma sigue la cresta con un pequeño retraso (sin solaparse con la siguiente)
          espuma.gain.setValueCurveAtTime(curva(T - 0.95, r, (s) => 0.07 * pico * s * s), prox + rnd(0.4, 0.9), T - 0.95);
          prox += T + 0.02;
        }
      };
    },

    bosque(ctx, R, out) {
      const rosa = R.ruido("rosa"), bp = R.filtro("bandpass", 1900, 0.45), viento = R.gain(0);
      cadena(rosa, bp, viento, out);
      const vientoRaf = rafagas(ctx, viento.gain, 0.12, 0.55, 0.05, 0.2);
      const crick = grillos(ctx, R, out, { n: 5, f: [3800, 5200], vol: 0.035, iv: [0.5, 1.4] });
      // pajarito lejano muy suave, cada 15–30 s
      let proxPajaro = rnd(8, 20);
      const pajaro = (t) => {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sine";
        const f = rnd(2100, 2700);
        o.frequency.setValueAtTime(f, t);
        o.frequency.linearRampToValueAtTime(f * 1.25, t + 0.12);
        o.frequency.setValueAtTime(f * 1.05, t + 0.2);
        o.frequency.linearRampToValueAtTime(f * 1.3, t + 0.34);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.012, t + 0.05);
        g.gain.linearRampToValueAtTime(0, t + 0.14);
        g.gain.setValueAtTime(0, t + 0.2);
        g.gain.linearRampToValueAtTime(0.01, t + 0.25);
        g.gain.linearRampToValueAtTime(0, t + 0.4);
        cadena(o, g, out); o.start(t); o.stop(t + 0.45);
        R.efimero(o, [g]);
      };
      return (hasta) => {
        vientoRaf(hasta); crick(hasta);
        proxPajaro = desde(ctx, proxPajaro);
        while (proxPajaro < hasta) { pajaro(proxPajaro); proxPajaro += rnd(15, 30); }
      };
    },

    // Quieta, grave y espaciosa: mucho silencio entre eventos
    noche(ctx, R, out) {
      const aire = R.ruido("marron"), pb = R.filtro("lowpass", 160, 0.5), gAire = R.gain(0.6);
      cadena(aire, pb, gAire, out);
      const rosa = R.ruido("rosa"), bp = R.filtro("bandpass", 700, 0.6), brisa = R.gain(0);
      cadena(rosa, bp, brisa, out);
      const brisaRaf = rafagas(ctx, brisa.gain, 0.03, 0.14, 0.02, 0.06);
      const crick = grillos(ctx, R, out, { n: 2, f: [3200, 3800], vol: 0.012, iv: [1.2, 2.2], rafaga: [2, 4], pausa: [8, 20] });

      // ranas suaves
      const rana = R.osc(900), ranaEnv = R.gain(0), ranaPan = R.pan(rnd(-0.6, 0.6));
      cadena(rana, ranaEnv, ranaPan || out); if (ranaPan) ranaPan.connect(out);
      let proxRana = rnd(3, 9);
      const tren = (t) => {
        const n = entero(4, 8), rate = rnd(8, 12), dur = 0.6 / rate, vol = 0.03;
        rana.frequency.setValueAtTime(rnd(700, 1100), t);
        for (let k = 0; k < n; k++) {
          const ts = t + k / rate;
          ranaEnv.gain.setValueAtTime(0, ts);
          ranaEnv.gain.linearRampToValueAtTime(vol, ts + 0.015);
          ranaEnv.gain.linearRampToValueAtTime(0, ts + dur);
        }
        return n / rate;
      };

      // búho: dos notas graves, ataque lento, vibrato leve y eco corto
      const bus = R.gain(1), eco = R.reg(ctx.createDelay(1)), fb = R.gain(0.3), ecoLp = R.filtro("lowpass", 1400, 0.5), ecoOut = R.gain(0.4);
      eco.delayTime.value = 0.32;
      cadena(bus, out);
      cadena(bus, eco, ecoLp, ecoOut, out);
      cadena(ecoLp, fb, eco);
      let proxBuho = rnd(10, 25);
      const nota = (t, f, dur) => {
        const o = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
        o.type = "sine"; o.frequency.value = f;
        lfo.frequency.value = rnd(4.5, 5.5); lg.gain.value = 2.5;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.045, t + dur * 0.4);
        g.gain.linearRampToValueAtTime(0, t + dur);
        cadena(lfo, lg); lg.connect(o.frequency);
        cadena(o, g, bus);
        o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
        R.efimero(o, [g, lfo, lg]);
      };
      const buho = (t) => { nota(t, 330, 0.8); nota(t + 1.05, 290, 1.1); };

      return (hasta) => {
        brisaRaf(hasta); crick(hasta);
        proxRana = desde(ctx, proxRana);
        while (proxRana < hasta) proxRana += tren(proxRana) + rnd(6, 15);
        proxBuho = desde(ctx, proxBuho);
        while (proxBuho < hasta) { buho(proxBuho); proxBuho += rnd(25, 50); }
      };
    },

    blanco(ctx, R, out) {
      cadena(R.ruido("blanco"), R.filtro("lowpass", 8000, 0.5), out);
      return () => {};
    },
    rosa(ctx, R, out) { cadena(R.ruido("rosa"), out); return () => {}; },
    marron(ctx, R, out) { cadena(R.ruido("marron"), out); return () => {}; },

    // Lluvia suave: lecho de ruido + gotitas (micro-ráfagas de 2–6 kHz)
    lluvia(ctx, R, out) {
      const lecho = R.gain(0.7);
      cadena(R.ruido("rosa"), R.filtro("highpass", 1000, 0.6), R.filtro("lowpass", 7000, 0.6), lecho, out);
      const lechoRaf = rafagas(ctx, lecho.gain, 0.5, 0.9, 0.06, 0.15);
      const gotas = R.gain(0);
      cadena(R.ruido("blanco"), R.filtro("bandpass", 3500, 0.87), gotas, out);
      let prox = 0, inten = 0.6;
      return (hasta) => {
        lechoRaf(hasta);
        prox = desde(ctx, prox);
        while (prox < hasta) {
          // intensidad y densidad (30–60 gotas/s) varían despacio
          inten = Math.max(0.35, Math.min(1, inten + rnd(-0.03, 0.03)));
          const dens = 30 + 30 * inten;
          const fin = Math.min(hasta, prox + 1);
          let t = prox;
          while (t < fin) {
            const d = rnd(0.004, 0.009), a = rnd(0.25, 1) * inten;
            gotas.gain.setValueAtTime(0, t);
            gotas.gain.linearRampToValueAtTime(a, t + 0.002);
            gotas.gain.linearRampToValueAtTime(0, t + 0.002 + d);
            t += Math.max(0.014, -Math.log(1 - Math.random()) / dens);
          }
          prox = t;
        }
      };
    },
  };

  // Construye un perfil sobre cualquier contexto (también OfflineAudioContext)
  function construir(tipo, ctx, destino) {
    const R = nuevoRegistro(ctx);
    const fade = R.gain(1), nivel = R.gain(NIVEL[tipo]);
    cadena(nivel, fade, destino);
    const programar = PERFILES[tipo](ctx, R, nivel);
    return { tipo, fade, programar, parar: R.parar, nodos: R.nodos };
  }

  // ---------- Cadena maestra: volumen del ambiente → compresor/limitador → -6 dB ----------
  let ctxActual = null, mix = null, duckG = null, factor = 1;
  function maestro(ctx) {
    if (ctxActual === ctx && mix) return mix;
    ctxActual = ctx;
    mix = ctx.createGain();
    duckG = ctx.createGain(); duckG.gain.value = factor;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.knee.value = 12; comp.ratio.value = 10;
    comp.attack.value = 0.01; comp.release.value = 0.3;
    const tope = ctx.createGain(); tope.gain.value = 0.5;     // pico máximo ≤ -6 dBFS
    cadena(mix, duckG, comp, tope, ctx.destination);
    return mix;
  }

  const vivos = new Set();   // { h, timer, retiro }
  let actual = null, tipoActual = null;

  function lanzar(tipo, ctx, seg) {
    const h = construir(tipo, ctx, maestro(ctx));
    const t = ctx.currentTime;
    h.fade.gain.setValueAtTime(0, t);
    h.fade.gain.linearRampToValueAtTime(1, t + seg);
    h.programar(t + ADELANTO);
    const v = { h, ctx, retiro: null, timer: setInterval(() => h.programar(ctx.currentTime + ADELANTO), REVISION) };
    vivos.add(v);
    return v;
  }
  function destruir(v) {
    clearInterval(v.timer); clearTimeout(v.retiro);
    v.h.parar();
    try { v.h.fade.disconnect(); } catch (_) {}
    vivos.delete(v);
  }
  function retirar(v, seg) {
    clearInterval(v.timer);
    const t = v.ctx.currentTime;
    v.h.fade.gain.cancelScheduledValues(t);
    v.h.fade.gain.setValueAtTime(v.h.fade.gain.value, t);
    v.h.fade.gain.linearRampToValueAtTime(0, t + seg);
    clearTimeout(v.retiro);
    v.retiro = setTimeout(() => destruir(v), seg * 1000 + 150);
  }

  const contexto = () => (window.CALMA && window.CALMA.contexto && window.CALMA.contexto()) || null;

  const ambienteSonoro = {
    start(tipo) {
      const ctx = contexto();
      if (!ctx || !PERFILES[tipo]) return;
      if (actual && tipoActual === tipo) return;
      const previo = actual;
      actual = lanzar(tipo, ctx, previo ? CRUCE : ENTRADA);
      tipoActual = tipo;
      if (previo) retirar(previo, CRUCE);
    },
    cambiar(tipo) { this.start(tipo); },
    stop() {
      vivos.forEach((v) => retirar(v, SALIDA));
      actual = null; tipoActual = null;
    },
    // Factor 0–1 del volumen general (se baja en los juegos, 0 en el estanque)
    setDuck(f, tc = 0.4) {
      factor = f;
      if (duckG && ctxActual) duckG.gain.setTargetAtTime(f, ctxActual.currentTime, tc);
    },
    tipos: Object.keys(PERFILES),
    // Para pruebas
    _construir: construir, _maestro: maestro,
    _vivos: () => [...vivos].reduce((n, v) => n + v.h.nodos.size, 0) + vivos.size,
  };

  window.CALMA = Object.assign(window.CALMA || {}, { ambienteSonoro });
})();

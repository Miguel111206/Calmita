// Sonidos de los minijuegos: todo sintetizado con Web Audio, suave y de volumen bajo.
// Usa el mismo AudioContext que app.js (C.contexto()).
(() => {
  const C = window.CALMA;
  const MAX_VOCES = 8;                       // polifonía máxima
  const rnd = (a, b) => a + Math.random() * (b - a);

  let ctx = null, cadena = null, ruido = null;
  const voces = [];                          // sonidos vivos; se limpian solos al terminar
  let arenaVoz = null, arenaTimer = 0;

  // ---- Cadena común: voces -> master -> compresor/limitador -> salida (+ reverb suave) ----
  function preparar() {
    if (!C.sfxActivo()) return null;
    const c = C.contexto();
    if (!c || c.state !== "running") return null;
    if (c !== ctx) {                         // contexto nuevo: construir la cadena una sola vez
      ctx = c; ruido = null;
      const master = ctx.createGain(); master.gain.value = 0.8;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20; comp.knee.value = 12; comp.ratio.value = 12;
      comp.attack.value = 0.003; comp.release.value = 0.25;
      master.connect(comp).connect(ctx.destination);

      const rev = ctx.createConvolver();
      const largo = Math.round(ctx.sampleRate * 1.8);
      const ir = ctx.createBuffer(2, largo, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < largo; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / largo, 3);
      }
      rev.buffer = ir;
      const revGan = ctx.createGain(); revGan.gain.value = 0.55;
      rev.connect(revGan).connect(master);
      // eco muy corto y suave (delay con poca realimentación)
      const eco = ctx.createGain();
      const del = ctx.createDelay(0.5); del.delayTime.value = 0.09;
      const fb = ctx.createGain(); fb.gain.value = 0.28;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2200;
      const ecoGan = ctx.createGain(); ecoGan.gain.value = 0.35;
      eco.connect(del).connect(lp); lp.connect(fb).connect(del);
      lp.connect(ecoGan).connect(master);
      cadena = { master, rev, eco };
    }
    return ctx;
  }

  function bufferRuido() {
    if (!ruido) {
      ruido = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = ruido.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return ruido;
  }

  // Registra una voz: fuentes (osciladores/ruido) + nodos a desconectar al terminar.
  function registrar(fuentes, nodos, salida) {
    const v = { fuentes, nodos, salida, vivas: fuentes.length, muerta: false };
    const fin = () => {
      if (--v.vivas > 0) return;
      v.muerta = true;
      nodos.forEach((n) => { try { n.disconnect(); } catch (_) {} });
      const i = voces.indexOf(v); if (i >= 0) voces.splice(i, 1);
    };
    fuentes.forEach((f) => { f.onended = fin; });
    voces.push(v);
    while (voces.length > MAX_VOCES) callar(voces[0], 0.03);   // la más antigua cede su lugar
    return v;
  }

  function callar(v, fade = 0.04) {
    if (v.muerta) return;
    const t = ctx.currentTime;
    try {
      v.salida.gain.cancelScheduledValues(t);
      v.salida.gain.setValueAtTime(v.salida.gain.value, t);
      v.salida.gain.linearRampToValueAtTime(0, t + fade);
    } catch (_) {}
    v.fuentes.forEach((f) => { try { f.stop(t + fade + 0.01); } catch (_) {} });
    const i = voces.indexOf(v); if (i >= 0) voces.splice(i, 1);
  }

  // Envolvente simple: ataque lineal corto y caída exponencial
  function env(g, t, pico, ataque, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(pico, t + ataque);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  function enviarAEco(desde, cantidad) {
    const s = ctx.createGain(); s.gain.value = cantidad;
    desde.connect(s).connect(cadena.eco);
    return s;
  }

  function enviarARev(desde, cantidad) {
    const s = ctx.createGain(); s.gain.value = cantidad;
    desde.connect(s).connect(cadena.rev);
    return s;
  }

  // ---- Burbujas: ráfaga corta de ruido filtrado + seno con subida rápida de tono ----
  let tBurbuja = 0;
  function burbuja(k = Math.random()) {          // k 0..1: más alto = tono más agudo
    if (!preparar()) return;
    const t = ctx.currentTime;
    if (t - tBurbuja < 0.03) return; tBurbuja = t;
    const f0 = (300 + k * 200) * rnd(0.94, 1.06);

    const out = ctx.createGain(); out.gain.value = 1; out.connect(cadena.master);

    const o = ctx.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.9, t + 0.07);
    const go = ctx.createGain(); env(go, t, 0.10, 0.006, 0.13);
    o.connect(go).connect(out);

    const r = ctx.createBufferSource(); r.buffer = bufferRuido();
    const fl = ctx.createBiquadFilter(); fl.type = "bandpass"; fl.frequency.value = f0 * 2.5; fl.Q.value = 0.8;
    const gr = ctx.createGain(); env(gr, t, 0.05, 0.003, 0.05);
    r.connect(fl).connect(gr).connect(out);

    o.start(t); o.stop(t + 0.15);
    r.start(t, rnd(0, 0.5)); r.stop(t + 0.07);
    registrar([o, r], [o, go, r, fl, gr, out], out);
  }

  // ---- Estanque: agua (gota con burbujas + salpicadura, chapoteo y ambiente propio) ----
  // Burbuja de agua: seno con barrido ascendente y caída rápida.
  function burbujaAgua(out, nodos, fuentes, t, f0, f1, subida, pico, caida) {
    const o = ctx.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + subida);
    const go = ctx.createGain(); env(go, t, pico, 0.003, caida);
    o.connect(go).connect(out);
    o.start(t); o.stop(t + caida + 0.05);
    fuentes.push(o); nodos.push(o, go, enviarARev(go, 0.25));
    nodos.push(enviarAEco(go, 0.5));
  }

  // Ráfaga de ruido con pasa-banda que baja de frecuencia.
  function rafagaRuido(out, nodos, fuentes, t, fa, fb, dur, pico) {
    const r = ctx.createBufferSource(); r.buffer = bufferRuido();
    const fl = ctx.createBiquadFilter(); fl.type = "bandpass"; fl.Q.value = 0.9;
    fl.frequency.setValueAtTime(fa, t);
    fl.frequency.exponentialRampToValueAtTime(fb, t + dur);
    const gr = ctx.createGain(); env(gr, t, pico, 0.02, dur);
    r.connect(fl).connect(gr).connect(out);
    r.start(t, rnd(0, 0.5)); r.stop(t + dur + 0.03);
    fuentes.push(r); nodos.push(r, fl, gr, enviarAEco(gr, 0.4));
  }

  let tGota = 0;
  function gota(intensidad = 1) {
    if (!preparar()) return;
    const t = ctx.currentTime;
    if (t - tGota < 0.12) return; tGota = t;          // mismo tope que las ondas: no satura
    const vol = intensidad * rnd(0.75, 1.1);
    const out = ctx.createGain(); out.gain.value = 1; out.connect(cadena.master);
    const nodos = [out], fuentes = [];

    // burbuja principal
    burbujaAgua(out, nodos, fuentes, t, rnd(350, 600), rnd(900, 1500), rnd(0.03, 0.07), 0.09 * vol, rnd(0.12, 0.2));
    // 1 o 2 burbujas secundarias, más agudas y pequeñas
    const n = Math.random() < 0.5 ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const f0 = rnd(700, 1200);
      burbujaAgua(out, nodos, fuentes, t + rnd(0.04, 0.18), f0, f0 * rnd(1.4, 1.9), rnd(0.02, 0.04), 0.035 * vol, rnd(0.07, 0.12));
    }
    // salpicadura muy suave
    rafagaRuido(out, nodos, fuentes, t, rnd(2200, 2800), rnd(500, 700), rnd(0.15, 0.25), 0.03 * vol);

    registrar(fuentes, nodos, out);
  }

  // Chapoteo al arrastrar: ruido suave cuyo volumen sube un poco con la velocidad (tope bajo).
  let tChap = 0;
  function chapoteo(vel = 0) {                        // vel en px/s
    if (!preparar()) return;
    const t = ctx.currentTime;
    if (t - tChap < 0.12) return; tChap = t;
    const k = Math.min(1, vel / 1200);
    const vol = (0.012 + k * 0.03) * rnd(0.8, 1.15);  // tope ~0.045
    const out = ctx.createGain(); out.gain.value = 1; out.connect(cadena.master);
    const nodos = [out], fuentes = [];
    rafagaRuido(out, nodos, fuentes, t, rnd(1200, 1800) + k * 600, rnd(450, 650), rnd(0.18, 0.3), vol);
    const f0 = rnd(300, 480);
    burbujaAgua(out, nodos, fuentes, t + rnd(0, 0.05), f0, f0 * rnd(1.8, 2.5), 0.05, vol * 0.8, rnd(0.1, 0.16));
    registrar(fuentes, nodos, out);
  }

  // Ambiente del estanque: agua quieta (ruido marrón + pasa-bajos con oscilaciones lentas e irregulares).
  let amb = null, ambDeseado = false, brown = null;
  function bufferMarron() {
    if (!brown || brown.sampleRate !== ctx.sampleRate) {
      const largo = ctx.sampleRate * 6;
      brown = ctx.createBuffer(1, largo, ctx.sampleRate);
      const d = brown.getChannelData(0);
      let u = 0;
      for (let i = 0; i < largo; i++) { u = (u + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = u * 3.5; }
      const fade = 2000;                                // empalme suave del bucle
      for (let i = 0; i < fade; i++) { const a = i / fade; d[largo - fade + i] = d[largo - fade + i] * (1 - a) + d[i] * a; }
    }
    return brown;
  }

  function ambienteEstanque(on) {
    ambDeseado = !!on;
    if (!on) { pararAmb(1.4); C.silenciarAmbiente(false); return; }
    arrancarAmb();
  }

  function arrancarAmb() {
    if (amb || !ambDeseado || !preparar()) return;
    const t = ctx.currentTime;
    const out = ctx.createGain(); out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(1, t + 1.8);
    out.connect(cadena.master);

    const r = ctx.createBufferSource(); r.buffer = bufferMarron(); r.loop = true;
    r.loopStart = 0; r.loopEnd = r.buffer.duration;
    const fl = ctx.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.value = 650; fl.Q.value = 0.6;
    const gan = ctx.createGain(); gan.gain.value = 0.16;
    r.connect(fl).connect(gan).connect(out);

    // dos osciladores lentos de ritmo distinto => variación poco regular
    const lfos = [], nodos = [out, r, fl, gan];
    const lfo = (hz, prof, destino) => {
      const o = ctx.createOscillator(); o.frequency.value = hz;
      const p = ctx.createGain(); p.gain.value = prof;
      o.connect(p).connect(destino); o.start(t);
      lfos.push(o); nodos.push(o, p);
    };
    lfo(rnd(0.1, 0.17), 0.05, gan.gain);  lfo(rnd(0.27, 0.4), 0.03, gan.gain);
    lfo(rnd(0.12, 0.2), 170, fl.frequency); lfo(rnd(0.3, 0.4), 90, fl.frequency);

    r.start(t, rnd(0, 3));
    amb = { out, fuentes: [r, ...lfos], nodos };
    C.silenciarAmbiente(true);                           // sustituye al ambiente general
  }

  function pararAmb(fade = 0.05) {
    const a = amb; amb = null;
    if (!a || !ctx) return;
    const t = ctx.currentTime;
    try {
      a.out.gain.cancelScheduledValues(t);
      a.out.gain.setValueAtTime(a.out.gain.value, t);
      a.out.gain.linearRampToValueAtTime(0, t + fade);
    } catch (_) {}
    let vivas = a.fuentes.length;
    a.fuentes.forEach((f) => {
      f.onended = () => { if (--vivas === 0) a.nodos.forEach((n) => { try { n.disconnect(); } catch (_) {} }); };
      try { f.stop(t + fade + 0.02); } catch (_) {}
    });
    C.silenciarAmbiente(false);
  }

  // ---- Arena: ruido filtrado continuo según la velocidad del dedo ----
  function arenaMover(vel) {                        // vel en px/s
    if (!preparar()) return;
    const t = ctx.currentTime;
    if (!arenaVoz || arenaVoz.muerta) {
      const out = ctx.createGain(); out.gain.value = 0.0001; out.connect(cadena.master);
      const r = ctx.createBufferSource(); r.buffer = bufferRuido(); r.loop = true;
      const alto = ctx.createBiquadFilter(); alto.type = "highpass"; alto.frequency.value = 700;
      const banda = ctx.createBiquadFilter(); banda.type = "bandpass"; banda.frequency.value = 2200; banda.Q.value = 0.6;
      r.connect(alto).connect(banda).connect(out);
      r.start(t);
      arenaVoz = registrar([r], [r, alto, banda, out], out);
      arenaVoz.banda = banda;
    }
    const k = Math.min(1, vel / 1400);
    arenaVoz.salida.gain.setTargetAtTime(0.0001 + k * 0.09, t, 0.04);
    arenaVoz.banda.frequency.setTargetAtTime(1600 + k * 1800, t, 0.05);
    clearTimeout(arenaTimer);
    arenaTimer = setTimeout(arenaDetener, 110);      // si el dedo se queda quieto, se desvanece
  }

  function arenaDetener() {
    clearTimeout(arenaTimer);
    const v = arenaVoz; arenaVoz = null;
    if (!v || v.muerta || !ctx) return;
    callar(v, 0.12);
  }

  // ---- "Alisar": shhh suave de barrido ----
  function alisar() {
    if (!preparar()) return;
    const t = ctx.currentTime, d = 0.9;
    const out = ctx.createGain(); out.gain.value = 1; out.connect(cadena.master);
    const r = ctx.createBufferSource(); r.buffer = bufferRuido(); r.loop = true;
    const banda = ctx.createBiquadFilter(); banda.type = "bandpass"; banda.Q.value = 0.7;
    banda.frequency.setValueAtTime(1200, t);
    banda.frequency.exponentialRampToValueAtTime(3200, t + d * 0.5);
    banda.frequency.exponentialRampToValueAtTime(1500, t + d);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.07, t + d * 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + d);
    r.connect(banda).connect(g).connect(out);
    r.start(t); r.stop(t + d + 0.05);
    registrar([r], [r, banda, g, out], out);
  }

  // ---- Estrellas: campanita en escala pentatónica ----
  const PENTA = [0, 2, 4, 7, 9];                    // do re mi sol la
  const BASE = 261.63;                              // do4
  const notaPenta = (i) => BASE * Math.pow(2, (PENTA[i % 5] + 12 * (Math.floor(i / 5) % 3)) / 12);

  function campana(f, t, pico, dur) {
    const out = ctx.createGain(); out.gain.value = 1; out.connect(cadena.master);
    const fuentes = [], nodos = [out];
    [[1, 1], [2, 0.28], [3, 0.1]].forEach(([m, a]) => {   // armónicos suaves
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = f * m;
      const g = ctx.createGain(); env(g, t, pico * a, 0.006, dur / (1 + (m - 1) * 0.6));
      o.connect(g).connect(out);
      o.start(t); o.stop(t + dur + 0.05);
      fuentes.push(o); nodos.push(o, g);
      if (m === 1) nodos.push(enviarARev(g, 0.5));
    });
    registrar(fuentes, nodos, out);
  }

  function estrella(indice = 0) {
    if (!preparar()) return;
    campana(notaPenta(indice + 5), ctx.currentTime, 0.09, 1.5);   // una octava arriba de do4
  }

  function cielo() {                                 // acorde suave y breve (do mi sol re)
    if (!preparar()) return;
    const t = ctx.currentTime + 0.45;
    [0, 2, 3, 1].forEach((n, i) => campana(notaPenta(n + 5), t + i * 0.07, 0.06, 1.8));
  }

  // ---- Limpieza ----
  function detener() {
    clearTimeout(arenaTimer); arenaVoz = null;
    if (!ctx) return;
    pararAmb(0.05);                                  // el ambiente del estanque se reanuda si sigue deseado
    voces.slice().forEach((v) => callar(v, 0.05));
  }

  C.alCambiarSfx((on) => { if (!on) detener(); else arrancarAmb(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) detener(); else if (ambDeseado) arrancarAmb();
  });

  C.sfx = { burbuja, gota, chapoteo, ambienteEstanque, _estado: () => ({ amb: !!amb, voces: voces.length }), arenaMover, arenaDetener, alisar, estrella, cielo, detener };
})();

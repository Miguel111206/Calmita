(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  // ---------- Almacenamiento seguro ----------
  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const leer = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };

  // ---------- Frases ----------
  // Bolsa barajada por contexto: no se repite ninguna hasta haber mostrado todas.
  const BANCO = window.FRASES_BANCO || {};
  const JUEGOS_FRASES = ["burbujas", "estanque", "arena", "estrellas"];
  const bolsas = {};   // contexto -> { resto: [], ultima: "" }

  function frasesDe(ctx) {
    if (JUEGOS_FRASES.includes(ctx))
      return (BANCO.juegos_general || []).concat(BANCO["juegos_" + ctx] || []);
    return BANCO[ctx] || [];
  }

  function barajar(a) {                      // Fisher-Yates
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function siguienteFrase(ctx) {
    const todas = frasesDe(ctx);
    if (!todas.length) return "";
    const b = bolsas[ctx] || (bolsas[ctx] = { resto: [], ultima: "" });
    if (!b.resto.length) {
      b.resto = barajar(todas.slice());
      // al rellenar, la primera no puede ser la última que se mostró
      if (b.resto.length > 1 && b.resto[0] === b.ultima) {
        const k = 1 + Math.floor(Math.random() * (b.resto.length - 1));
        [b.resto[0], b.resto[k]] = [b.resto[k], b.resto[0]];
      }
    }
    b.ultima = b.resto.shift();
    return b.ultima;
  }

  const sinMovimiento = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const FADE_MS = 1800, PAUSA_MS = 600;     // desvanecido lento y una pausa en blanco

  // Cambia la frase de un elemento con fundido suave (o directo si se piden menos movimientos)
  function cambiarFrase(el, ctx) {
    clearTimeout(el._t);
    if (sinMovimiento()) { el.textContent = siguienteFrase(ctx); el.classList.remove("oculta"); return; }
    el.classList.add("oculta");
    el._t = setTimeout(() => {
      el.textContent = siguienteFrase(ctx);
      el.classList.remove("oculta");
    }, FADE_MS + PAUSA_MS);
  }

  // Muestra una frase ya, sin fundido de salida (al entrar a una pantalla)
  function ponerFrase(el, ctx) {
    clearTimeout(el._t);
    el.textContent = siguienteFrase(ctx);
    el.classList.remove("oculta");
  }

  // Inicio: frase nueva al volver y rotación cada ~20 s mientras se ve la pantalla
  const fraseInicio = $("#frase-inicio");
  ponerFrase(fraseInicio, "inicio");
  setInterval(() => {
    if (!document.hidden && $("#pantalla-inicio").classList.contains("activa"))
      cambiarFrase(fraseInicio, "inicio");
  }, 20000);

  // ---------- Ambiente ----------
  function setAmbiente(nombre, { persistir = true } = {}) {
    document.body.dataset.ambiente = nombre;
    $$(".ambientes .chip").forEach((c) =>
      c.setAttribute("aria-checked", String(c.dataset.ambiente === nombre)));
    const colores = { mar: "#0f3b4a", bosque: "#14301f", noche: "#0b1030" };
    $('meta[name="theme-color"]').setAttribute("content", colores[nombre]);
    if (persistir) guardar("ambiente", nombre);
    if (sonidoActivo) iniciarSonido(nombre);
  }

  // ---------- Sonido (generado, sin archivos) ----------
  let ctx = null, nodos = [], sonidoActivo = false;
  let ambienteGan = null, ducking = false;   // volumen general del ambiente (se baja en los juegos)
  const DUCK = 0.35;
  // Sonido de los juegos: encendido por defecto, se puede apagar desde cada juego
  let sfxActivo = leer("sfx") !== "0";
  const escuchas = [];

  // Debe llamarse dentro de un gesto del usuario (iOS Safari)
  function asegurarCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      ambienteGan = ctx.createGain();
      ambienteGan.gain.value = ducking ? DUCK : 1;
      ambienteGan.connect(ctx.destination);
    }
    if (ctx.state !== "running") { try { ctx.resume(); } catch (_) {} }
    return ctx;
  }

  let ambienteCallado = false;               // el juego pone su propio ambiente y calla el general
  function aplicarAmbienteGan(tc = 0.4) {
    if (ctx && ambienteGan)
      ambienteGan.gain.setTargetAtTime(ambienteCallado ? 0 : ducking ? DUCK : 1, ctx.currentTime, tc);
  }
  function duck(si) { ducking = !!si; aplicarAmbienteGan(); }
  function silenciarAmbiente(si) { ambienteCallado = !!si; aplicarAmbienteGan(0.6); }

  // En iPhone el interruptor de silencio puede callar Web Audio; reproducir un <audio>
  // silencioso en bucle (generado aquí, sin archivo) lo mantiene sonando.
  let silencio = null;
  function llaveSilencio(on) {
    try {
      if (navigator.audioSession) navigator.audioSession.type = "playback";
      if (on) {
        if (!silencio) {
          const n = 8000, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
          const t = (o, x) => [...x].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
          t(0, "RIFF"); v.setUint32(4, 36 + n, true); t(8, "WAVEfmt ");
          v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
          v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
          v.setUint16(32, 1, true); v.setUint16(34, 8, true);
          t(36, "data"); v.setUint32(40, n, true); b.fill(128, 44);   // 8 bits: 128 = silencio
          silencio = new Audio(URL.createObjectURL(new Blob([b], { type: "audio/wav" })));
          silencio.loop = true; silencio.setAttribute("playsinline", "");
        }
        const pr = silencio.play(); if (pr && pr.catch) pr.catch(() => {});
      } else if (silencio) silencio.pause();
    } catch (_) {}
  }

  function pintarSfx() {
    const b = $("#btn-sonido-juego");
    b.setAttribute("aria-pressed", String(sfxActivo));
    b.textContent = sfxActivo ? "Sonido: encendido" : "Sonido: apagado";
  }
  function alternarSfx() {
    sfxActivo = !sfxActivo;
    guardar("sfx", sfxActivo ? "1" : "0");
    pintarSfx();
    if (sfxActivo) asegurarCtx();
    escuchas.forEach((f) => f(sfxActivo));
  }

  function bufferRuido(ctx) {
    const largo = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, largo, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let ultimo = 0;
    for (let i = 0; i < largo; i++) {           // ruido marrón: suave y grave
      const b = Math.random() * 2 - 1;
      ultimo = (ultimo + 0.02 * b) / 1.02;
      d[i] = ultimo * 3.5;
    }
    return buf;
  }

  function detenerNodos() {
    nodos.forEach((n) => { try { n.stop ? n.stop() : n.disconnect(); } catch (_) {} });
    nodos = [];
  }

  function iniciarSonido(ambiente) {
    if (!asegurarCtx()) return;
    detenerNodos();

    const perfiles = {
      mar:    { tipo: "lowpass",  freq: 600,  q: 0.7, vol: 0.5,  lfo: 0.1 },
      bosque: { tipo: "bandpass", freq: 900,  q: 0.4, vol: 0.28, lfo: 0.05 },
      noche:  { tipo: "lowpass",  freq: 220,  q: 0.5, vol: 0.45, lfo: 0.03 },
    };
    const p = perfiles[ambiente] || perfiles.mar;

    const fuente = ctx.createBufferSource();
    fuente.buffer = bufferRuido(ctx);
    fuente.loop = true;

    const filtro = ctx.createBiquadFilter();
    filtro.type = p.tipo; filtro.frequency.value = p.freq; filtro.Q.value = p.q;

    const ganancia = ctx.createGain();
    ganancia.gain.value = 0;
    ganancia.gain.linearRampToValueAtTime(p.vol, ctx.currentTime + 2);

    // oscilación lenta, como olas o brisa
    const lfo = ctx.createOscillator();
    const lfoGanancia = ctx.createGain();
    lfo.frequency.value = p.lfo;
    lfoGanancia.gain.value = p.vol * 0.45;
    lfo.connect(lfoGanancia).connect(ganancia.gain);

    fuente.connect(filtro).connect(ganancia).connect(ambienteGan);
    fuente.start(); lfo.start();
    nodos = [fuente, lfo, ganancia];
  }

  function alternarSonido() {
    sonidoActivo = !sonidoActivo;
    const btn = $("#btn-sonido");
    btn.setAttribute("aria-pressed", String(sonidoActivo));
    btn.textContent = sonidoActivo ? "Sonido: encendido" : "Sonido: apagado";
    llaveSilencio(sonidoActivo);
    if (sonidoActivo) iniciarSonido(document.body.dataset.ambiente);
    else detenerNodos();
  }

  // ---------- Pantallas ----------
  function mostrar(id) {
    $$(".pantalla").forEach((p) => p.classList.toggle("activa", p.id === id));
  }

  // Sonidito suave para los juegos (solo si el sonido está encendido)
  let ultimoPop = 0;
  function pop(freq = 520, dur = 0.22, vol = 0.06) {
    if (!sonidoActivo || !ctx) return;
    const ahora = ctx.currentTime;
    if (ahora - ultimoPop < 0.04) return;
    ultimoPop = ahora;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(freq, ahora);
    g.gain.setValueAtTime(0, ahora);
    g.gain.linearRampToValueAtTime(vol, ahora + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ahora + dur);
    o.connect(g).connect(ctx.destination);
    o.start(ahora); o.stop(ahora + dur + 0.05);
  }

  // Lo que necesitan los juegos
  window.CALMA = {
    mostrar, pop, cambiarFrase, ponerFrase, siguienteFrase, duck, silenciarAmbiente,
    frasesInicio: () => ponerFrase(fraseInicio, "inicio"),
    contexto: () => ctx,
    sfxActivo: () => sfxActivo,
    // Al abrir un juego (dentro del toque): crea/reanuda el audio compartido
    preparar: () => { llaveSilencio(true); return asegurarCtx(); },
    liberar: () => { if (!sonidoActivo) llaveSilencio(false); },
    reanudar: () => { if (sfxActivo || sonidoActivo) asegurarCtx(); },
    alCambiarSfx: (f) => escuchas.push(f),
    ambiente: () => document.body.dataset.ambiente,
    color: (v) => getComputedStyle(document.body).getPropertyValue(v).trim(),
  };

  // ---------- Respiración 4-6 ----------
  const resp = $(".respiracion");
  const fase = $("#fase");
  let temporizador = null, fraseTimer = null, respirando = false;

  function ciclo() {
    if (!respirando) return;
    fase.textContent = "Inhala";
    resp.classList.remove("fuera"); resp.classList.add("dentro");
    temporizador = setTimeout(() => {
      if (!respirando) return;
      fase.textContent = "Exhala";
      resp.classList.remove("dentro"); resp.classList.add("fuera");
      temporizador = setTimeout(ciclo, 6000);
    }, 4000);
  }

  function empezarRespiracion() {
    mostrar("pantalla-respirar");
    respirando = true;
    const f = $("#frase-respirar");
    ponerFrase(f, "respirar");
    clearTimeout(temporizador);
    setTimeout(ciclo, 600);
    clearInterval(fraseTimer);
    fraseTimer = setInterval(() => cambiarFrase(f, "respirar"), 15000);
  }

  function pararRespiracion() {
    respirando = false;
    clearTimeout(temporizador); clearInterval(fraseTimer);
    resp.classList.remove("dentro", "fuera");
    ponerFrase(fraseInicio, "inicio");
    mostrar("pantalla-inicio");
  }

  // ---------- Aviso ----------
  const hoja = $("#hoja");
  const estado = $("#hoja-estado");
  const ESPERA_MS = 2 * 60 * 1000;

  const botonesAviso = $$("#hoja-opciones .btn");
  const enMemoria = {};          // respaldo si localStorage no está disponible
  let enviando = false;

  const ultimoEnvio = (tipo) => Math.max(Number(leer("aviso_" + tipo) || 0), enMemoria[tipo] || 0);
  const reciente = (tipo) => Date.now() - ultimoEnvio(tipo) < ESPERA_MS;
  const marcarEnviados = () =>
    botonesAviso.forEach((b) => b.classList.toggle("enviado", reciente(b.dataset.tipo)));

  function abrirHoja() {
    estado.textContent = "";
    botonesAviso.forEach((b) => (b.disabled = enviando));
    marcarEnviados();
    hoja.hidden = false;
  }
  const cerrarHoja = () => { hoja.hidden = true; };

  async function enviarAviso(tipo) {
    if (enviando) return;
    if (reciente(tipo)) {                 // misma opción: ya le llegó
      estado.textContent = "Ya le llegó tu aviso. No tienes que hacer nada más.";
      return;
    }
    enviando = true;                      // bloqueo solo mientras la petición está en curso
    botonesAviso.forEach((b) => (b.disabled = true));
    estado.textContent = "Enviando…";
    try {
      const r = await fetch("/api/avisar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo }),
      });
      if (!r.ok) throw new Error("fallo");
      enMemoria[tipo] = Date.now();
      guardar("aviso_" + tipo, String(enMemoria[tipo]));
      marcarEnviados();
      setTimeout(marcarEnviados, ESPERA_MS + 500);
      estado.textContent = "Listo. Le llegó el aviso. No tienes que hacer nada más.";
    } catch (_) {
      estado.textContent = "No se pudo enviar ahora. Revisa tu conexión e inténtalo de nuevo.";
    } finally {
      enviando = false;
      botonesAviso.forEach((b) => (b.disabled = false));
    }
  }

  // ---------- Eventos ----------
  $("#btn-respirar").addEventListener("click", empezarRespiracion);
  $("#btn-volver").addEventListener("click", pararRespiracion);
  $("#btn-avisar").addEventListener("click", abrirHoja);
  $("#hoja-cerrar").addEventListener("click", cerrarHoja);
  hoja.addEventListener("click", (e) => { if (e.target === hoja) cerrarHoja(); });
  $("#btn-sonido").addEventListener("click", alternarSonido);
  $("#btn-sonido-juego").addEventListener("click", alternarSfx);
  pintarSfx();
  $$(".ambientes .chip").forEach((c) =>
    c.addEventListener("click", () => setAmbiente(c.dataset.ambiente)));
  botonesAviso.forEach((b) =>
    b.addEventListener("click", () => enviarAviso(b.dataset.tipo)));

  document.addEventListener("visibilitychange", () => {
    if (ctx) { if (document.hidden) ctx.suspend(); else ctx.resume(); }
    if (silencio) { if (document.hidden) silencio.pause(); else if (sonidoActivo || document.body.classList.contains("en-juego")) silencio.play().catch(() => {}); }
  });

  // ---------- Inicio ----------
  const guardado = leer("ambiente");
  if (["mar", "bosque", "noche"].includes(guardado)) setAmbiente(guardado, { persistir: false });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();

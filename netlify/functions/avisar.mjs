// Envía un correo a Miguel cuando se toca un botón de aviso.
// Variables de entorno (Netlify → Site settings → Environment variables):
//   RESEND_API_KEY  → API key de Resend
//   AVISO_TO        → correo que recibe el aviso (con onboarding@resend.dev
//                     debe ser el mismo correo con el que creaste la cuenta de Resend)
//   AVISO_FROM      → (opcional) remitente; por defecto onboarding@resend.dev
//   SITE_ORIGIN     → (opcional) https://tu-sitio.netlify.app, para aceptar solo ese origen

const MENSAJES = {
  mal: {
    asunto: "Aviso: está mal y no quiere hablar",
    cuerpo: "Hellen tocó: «Estoy mal, pero no quiero hablar».\n\nNo necesita explicar nada. Si puedes, escríbele algo breve y tranquilo, sin pedirle respuesta.",
  },
  compania: {
    asunto: "Aviso: necesita compañía",
    cuerpo: "Hellen tocó: «Necesito compañía».\n\nSi puedes, escríbele o llámala.",
  },
  mejor: {
    asunto: "Aviso: ya está mejor",
    cuerpo: "Hellen tocó: «Ya estoy mejor».",
  },
};

const json = (status, data) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

export default async (req) => {
  if (req.method !== "POST") return json(405, { ok: false });

  const origenPermitido = process.env.SITE_ORIGIN;
  if (origenPermitido && req.headers.get("origin") !== origenPermitido) {
    return json(403, { ok: false });
  }

  let tipo;
  try { ({ tipo } = await req.json()); } catch { return json(400, { ok: false }); }
  const msg = MENSAJES[tipo];
  if (!msg) return json(400, { ok: false });

  const { RESEND_API_KEY, AVISO_TO } = process.env;
  if (!RESEND_API_KEY || !AVISO_TO) return json(500, { ok: false });

  const hora = new Intl.DateTimeFormat("es-CO", {
    dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota",
  }).format(new Date());

  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.AVISO_FROM || "Calma <onboarding@resend.dev>",
      to: [AVISO_TO],
      subject: msg.asunto,
      text: `${msg.cuerpo}\n\nHora: ${hora}`,
    }),
  });

  return r.ok ? json(200, { ok: true }) : json(502, { ok: false });
};

export const config = { path: "/api/avisar" };

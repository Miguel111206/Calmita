# Un momento de calma

Web app (PWA) con respiración guiada 4-6, ambientes (mar, bosque, noche), sonido suave opcional, frases cortas y un botón para avisar por correo.

## Poner en marcha

1. **Resend**: crea una cuenta en resend.com → API Keys → crea una key. Sin dominio propio, Resend solo permite enviar a **el mismo correo con el que creaste la cuenta**; sirve perfecto porque el aviso te llega a ti.
2. **Sube el proyecto** a un repo de GitHub y conéctalo a Netlify (el arrastrar-y-soltar no despliega las funciones). Alternativa: `npx netlify-cli deploy --prod`.
3. En Netlify → Site configuration → Environment variables:
   - `RESEND_API_KEY` = tu API key
   - `AVISO_TO` = tu correo (el de la cuenta de Resend)
   - `SITE_ORIGIN` = `https://TU-SITIO.netlify.app` (opcional, recomendado)
4. Haz un nuevo deploy y prueba el botón desde tu celular.

## En el iPhone

Abrir el link en **Safari** → Compartir → **Añadir a pantalla de inicio**. Funciona sin internet (menos el aviso).

## Notas

- Las claves nunca van en el código de la página, solo en variables de entorno.
- Si cambias archivos, sube la versión en `CACHE` dentro de `sw.js` (`calma-v2`, etc.) para que el celular los actualice.

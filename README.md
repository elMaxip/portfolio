# portfolio

Sitio de Máximo Soto. Astro + React, estático. Son dos páginas con el mismo diseño:

- `/`: portafolio profesional, para reclutadores y equipos (`src/pages/index.astro`).
- `/servicios/`: página para conseguir clientes, con precios y WhatsApp (`src/pages/servicios.astro`).

```
pnpm install
pnpm dev         # http://localhost:4321
pnpm build       # revisa tipos y genera dist/
pnpm preview     # abre lo generado
pnpm movil       # lo abre en la red local, puerto 4400
pnpm publicable  # genera el sitio y dice qué falta antes de publicar
```

Para probar en el teléfono: `pnpm movil`, misma red wifi y abrir la dirección "Network" que aparece.
Con `/?fps` al final se ven los cuadros por segundo.

- `src/content`: textos, proyectos, pasos y servicios de la página para clientes, en YAML.
- `src/content/profesional`: textos, proyectos (con tecnologías y el detalle de cada captura) y el Stack del portafolio profesional.
- Los componentes de `src/components` sirven a las dos páginas: sin props usan los textos de la página para clientes.
- `src/styles`: colores, tipografías y las dos letras (`type-minimal.css` y `type-retro.css`).
- `src/engine`: los planetas y las animaciones de texto. No depende de Astro ni de React.
- `src/islands`: lo interactivo (proyectos, Stack, formulario de contacto y Apariencia), en React.
- El formulario de contacto envía con EmailJS; sus claves públicas están en `src/content/profesional/site.yaml`.
  Si el panel de EmailJS limita los dominios, hay que agregar el del sitio.
- TypeScript queda en 6 porque `astro check` todavía no acepta la 7.
- `<html>` lleva la apariencia: `data-tipo` (mini o retro) y `data-planetas` (suave o ascii).

## Visitas

Cada visita a la dirección pública se guarda en Supabase (proyecto `portfolio-visitas`) y llega un correo con lo que
hizo la persona y si parece persona, dudoso o bot. No se guarda la IP ni nada de lo que se escribe.

- `src/scripts/visita.ts`: una visita por pestaña y página (una recarga sigue la misma). Solo con dirección pública
  (canonical), así que en el computador y en las vistas previas no cuenta. Mientras la página está a la vista acumula
  tiempo, scroll, secciones, proyectos y capturas vistas, botones y enlaces pulsados, y señales de interacción
  (mouse, toques, teclas, eventos generados por código, webdriver). Lo manda al entrar, al ocultar la pestaña y cada
  minuto.
- `src/scripts/clarity.ts`: carga Microsoft Clarity (grabaciones y mapas de calor) con las mismas condiciones.
  La grabación lleva la etiqueta `visita` con los 8 primeros caracteres del id que sale en el correo.
- `supabase/functions/visita`: descarta los rastreadores declarados y guarda o actualiza la visita. Con
  `{"tipo": "cerrar"}` cierra las visitas sin novedades hace 5 minutos, las clasifica y manda un correo por cada una
  con Resend (máximo 30 al día).
- `supabase/migrations`: la tabla `visitas` y la tarea de pg_cron que llama a la función cada 5 minutos. Sin
  políticas de RLS: la clave pública no puede leerla ni escribirla.
- Para no contar tus visitas: entra una vez con `?no-contar` en cada navegador (`?contar` lo deshace).
- Enlaces marcados: `?ref=cv` hace que el origen diga "cv" en vez del sitio anterior.

Ver las visitas: en el panel de Supabase, Table Editor → `visitas`, o en el SQL Editor:

```sql
select creada at time zone 'America/Santiago' as hora, pagina, origen, dispositivo, veredicto,
  resumen->'visible' as segundos
from visitas order by creada desc limit 50;
```

Cambios: `supabase db push` (tabla) y `supabase functions deploy visita` (función). La contraseña de la base está en
`.env.local`, que no se sube. Los secretos de la función (`RESEND_API_KEY`, `AVISO_CORREO`) se cambian con
`supabase secrets set`.

## Publicar

`pnpm publicable` revisa los tipos, genera el sitio y termina con error si queda algo marcado `PENDIENTE`.

El sitio está en Cloudflare Pages (https://mxii.pages.dev), que lo genera en cada push a `main`. Al generar la rama de
producción, `astro.config.mjs` usa esa dirección, y con ella se activan los buscadores, el sitemap, la vista previa
al compartir y el registro de visitas. Las vistas previas de otras ramas quedan fuera de los buscadores y no cuentan
visitas. Si cambia el dominio, actualizar `CLOUDFLARE_URL` en `astro.config.mjs`. En Vercel la dirección se toma
sola; en otro hosting, definir `SITE_URL` y subir la carpeta `dist`.

Después de publicar: pegar la dirección en un chat de WhatsApp para ver la vista previa
(`public/compartir.jpg`, 1200 × 630) y agregar el sitio en Google Search Console.

Las capturas de Lumina se tomaron con datos de demostración, sin marcas ni personas reales. Las de Vigilante
también: publicaciones, vendedores y precios inventados, con fotos libres de Wikimedia Commons.

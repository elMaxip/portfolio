// @ts-check
import react from "@astrojs/react";
import { defineConfig } from "astro/config";

// La dirección pública activa los buscadores, el sitemap, la vista previa al compartir y el registro de visitas.
// En Cloudflare Pages se usa al generar la rama de producción; en Vercel se toma sola; en otro hosting, definir SITE_URL.
// Sin ella (en el computador o en vistas previas), la página pide no aparecer en buscadores.
const CLOUDFLARE_URL = "https://mxii.pages.dev";
const CLOUDFLARE_BRANCH = "main";

const { SITE_URL, CF_PAGES, CF_PAGES_BRANCH, VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL } = /** @type {any} */ (
  globalThis
).process.env;
const cloudflare = CF_PAGES === "1" && CF_PAGES_BRANCH === CLOUDFLARE_BRANCH ? CLOUDFLARE_URL : undefined;
const vercel = VERCEL_ENV === "production" ? `https://${VERCEL_PROJECT_PRODUCTION_URL}` : undefined;

export default defineConfig({
  site: SITE_URL || cloudflare || vercel || undefined,
  output: "static",
  integrations: [react()],
});

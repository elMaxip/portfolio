// Cuenta una visita por pestaña y página (supabase/functions/visita). Solo en la dirección pública:
// sin canonical (computador, vistas previas, 404) no se cuenta nada, y tampoco en la dirección de cada
// despliegue de Cloudflare (6c56d54a.mxii.pages.dev), que tiene canonical pero no es el dominio de la página.
// Para no contar tus propias visitas, entra una vez con ?no-contar en la dirección (?contar lo deshace).
const FUNCION = "https://uleszjjhcjdzlnhtxzqu.supabase.co/functions/v1/visita";

try {
  const params = new URLSearchParams(location.search);
  if (params.has("no-contar")) localStorage.setItem("visitas:ignorar", "1");
  if (params.has("contar")) localStorage.removeItem("visitas:ignorar");

  const clave = `visita:${location.pathname}`;
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  const publica = canonical && new URL(canonical.href).host === location.host;
  if (publica && !localStorage.getItem("visitas:ignorar") && !sessionStorage.getItem(clave)) {
    sessionStorage.setItem(clave, "1");
    // fetch y no sendBeacon: Brave bloquea los beacons. El cuerpo va como text/plain, sin preflight.
    fetch(FUNCION, {
      method: "POST",
      keepalive: true,
      body: JSON.stringify({
        pagina: location.pathname,
        host: location.hostname,
        desde: document.referrer,
        // Enlaces marcados, p. ej. el del CV: ?ref=cv
        ref: params.get("ref") ?? params.get("utm_source") ?? "",
      }),
    }).catch(() => {});
  }
} catch {
  // Sin almacenamiento (modo privado estricto) no se cuenta: no es importante
}

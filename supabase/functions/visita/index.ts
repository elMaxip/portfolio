// Registra una visita al portafolio y avisa por correo.
// La llama el navegador (src/scripts/visita.ts): no guarda la IP ni nada que identifique a alguien.
import { createClient } from "npm:@supabase/supabase-js@2";

/** Correos como máximo en 24 horas, por si alguien abusa de la función. Las visitas se siguen guardando. */
const LIMITE_AVISOS = 30;

const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|headless|lighthouse|pingdom|curl|wget|python|go-http/i;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};
const responder = (status: number) => new Response(null, { status, headers: cors });

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function dispositivo(ua: string) {
  if (/ipad|tablet/i.test(ua)) return "tablet";
  if (/mobi|android|iphone/i.test(ua)) return "celular";
  return "computador";
}
function navegador(ua: string) {
  if (/edg\//i.test(ua)) return "Edge";
  if (/opr\//i.test(ua)) return "Opera";
  if (/firefox|fxios/i.test(ua)) return "Firefox";
  if (/chrome|crios/i.test(ua)) return "Chrome";
  if (/safari/i.test(ua)) return "Safari";
  return null;
}
function sistema(ua: string) {
  if (/windows/i.test(ua)) return "Windows";
  if (/android/i.test(ua)) return "Android";
  if (/iphone|ipad|ios/i.test(ua)) return "iOS";
  if (/mac os/i.test(ua)) return "macOS";
  if (/linux/i.test(ua)) return "Linux";
  return null;
}
/** "https://www.linkedin.com/feed/" → "linkedin.com". Las visitas internas del sitio cuentan como directas. */
function origen(ref: string, desde: string, host: string) {
  if (ref) return ref;
  try {
    const h = new URL(desde).hostname.replace(/^www\./, "");
    return h && h !== host ? h : "directo";
  } catch {
    return "directo";
  }
}
const escapar = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return responder(204);
  if (req.method !== "POST") return responder(405);

  const ua = req.headers.get("user-agent") ?? "";
  if (!ua || BOTS.test(ua)) return responder(204);

  // Llega como text/plain (así no hay preflight): el cuerpo es JSON igual
  const crudo = await req.text();
  if (crudo.length > 2000) return responder(413);
  let datos: Record<string, unknown>;
  try {
    datos = JSON.parse(crudo);
  } catch {
    return responder(400);
  }
  const pagina = texto(datos.pagina, 200);
  if (!pagina.startsWith("/")) return responder(400);
  const host = texto(datos.host, 100).replace(/^www\./, "");

  const visita = {
    pagina,
    origen: origen(texto(datos.ref, 60), texto(datos.desde, 500), host),
    dispositivo: dispositivo(ua),
    navegador: navegador(ua),
    sistema: sistema(ua),
    idioma: texto(req.headers.get("accept-language")?.split(",")[0], 20) || null,
  };

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const desde24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db
    .from("visitas")
    .select("id", { count: "exact", head: true })
    .eq("avisada", true)
    .gte("creada", desde24h);

  const clave = Deno.env.get("RESEND_API_KEY");
  const para = Deno.env.get("AVISO_CORREO");
  let avisada = false;
  if (clave && para && (count ?? 0) < LIMITE_AVISOS) {
    const hora = new Date().toLocaleString("es-CL", {
      timeZone: "America/Santiago",
      dateStyle: "full",
      timeStyle: "short",
    });
    const filas: [string, string | null][] = [
      ["Cuándo", hora],
      ["Página", visita.pagina],
      ["Llegó desde", visita.origen],
      ["Dispositivo", [visita.dispositivo, visita.sistema, visita.navegador].filter(Boolean).join(" · ")],
      ["Idioma", visita.idioma],
    ];
    const html =
      "<p>Alguien entró a tu portafolio.</p><table>" +
      filas
        .filter(([, v]) => v)
        .map(([k, v]) => `<tr><td style="padding:2px 12px 2px 0;color:#666">${k}</td><td>${escapar(v!)}</td></tr>`)
        .join("") +
      "</table>";
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "Portafolio <onboarding@resend.dev>",
        to: [para],
        subject: `Visita al portafolio desde ${visita.origen} (${visita.dispositivo})`,
        html,
      }),
    });
    avisada = r.ok;
    if (!r.ok) console.error("Resend", r.status, await r.text());
  }

  const { error } = await db.from("visitas").insert({ ...visita, avisada });
  if (error) {
    console.error(error);
    return responder(500);
  }
  return responder(204);
});

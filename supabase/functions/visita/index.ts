// Registra las visitas al portafolio y manda un correo por cada una, con lo que hizo la persona.
// La llama el navegador (src/scripts/visita.ts): no guarda la IP ni nada que identifique a alguien.
//
// - El navegador manda la visita al entrar y la actualiza (mismo id) al ocultar la pestaña y cada minuto.
// - Cada 5 minutos pg_cron llama con {"tipo": "cerrar"} (ver supabase/migrations): las visitas sin novedades hace
//   5 minutos se cierran, se clasifican (persona, dudoso, bot) y se manda el correo con todo.
import { createClient } from "npm:@supabase/supabase-js@2";

/** Correos como máximo en 24 horas, por si alguien abusa de la función. Las visitas se siguen guardando. */
const LIMITE_AVISOS = 30;
/** Para el enlace del correo al panel de Clarity (src/scripts/clarity.ts) */
const CLARITY = "zmfvditjd3";

const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|headless|lighthouse|pingdom|curl|wget|python|go-http/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};
const responder = (status: number) => new Response(null, { status, headers: cors });

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const numero = (v: unknown, max = 1e6) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0;
const objeto = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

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

// --- Lo que manda el navegador ---

interface Resumen {
  visible: number;
  activo: number;
  scroll: number;
  secciones: [string, number][];
  proyectos: [string, { s: number; vistas: string[] }][];
  acciones: { t: number; texto: string; n: number }[];
  gestos: Record<"mouse" | "toques" | "teclas" | "rueda" | "scroll" | "clics" | "sinteticos", number> & {
    primero: number | null;
  };
  entorno: {
    webdriver: boolean;
    pantalla: string;
    ventana: string;
    sinVentana: boolean;
    tactil: number;
    zona: string;
    idiomas: number;
    nucleos: number;
    recargas: number;
  };
}

/** Se guarda solo lo esperado, con tamaños acotados: el cuerpo lo puede escribir cualquiera. */
function limpiarResumen(v: unknown): Resumen {
  const r = objeto(v);
  const g = objeto(r.gestos);
  const e = objeto(r.entorno);
  return {
    visible: numero(r.visible),
    activo: numero(r.activo),
    scroll: numero(r.scroll, 100),
    secciones: Object.entries(objeto(r.secciones))
      .slice(0, 12)
      .map(([k, s]) => [k.slice(0, 30), numero(s)]),
    proyectos: Object.entries(objeto(r.proyectos))
      .slice(0, 12)
      .map(([k, p]) => {
        const vistas = objeto(p).vistas;
        return [
          k.slice(0, 50),
          {
            s: numero(objeto(p).s),
            vistas: Array.isArray(vistas) ? vistas.slice(0, 12).map((x) => texto(x, 50)).filter(Boolean) : [],
          },
        ];
      }),
    acciones: (Array.isArray(r.acciones) ? r.acciones : []).slice(0, 60).map((a) => ({
      t: numero(objeto(a).t),
      texto: texto(objeto(a).texto, 120),
      n: numero(objeto(a).n, 999) || 1,
    })),
    gestos: {
      mouse: numero(g.mouse),
      toques: numero(g.toques),
      teclas: numero(g.teclas),
      rueda: numero(g.rueda),
      scroll: numero(g.scroll),
      clics: numero(g.clics),
      sinteticos: numero(g.sinteticos),
      primero: typeof g.primero === "number" ? numero(g.primero) : null,
    },
    entorno: {
      webdriver: e.webdriver === true,
      pantalla: texto(e.pantalla, 20),
      ventana: texto(e.ventana, 20),
      sinVentana: e.sinVentana === true,
      tactil: numero(e.tactil, 100),
      zona: texto(e.zona, 50),
      idiomas: numero(e.idiomas, 100),
      nucleos: numero(e.nucleos, 1000),
      recargas: numero(e.recargas, 1000),
    },
  };
}

// --- Persona o bot ---

interface Visita {
  id: number;
  sesion: string | null;
  creada: string;
  actualizada: string;
  pagina: string;
  origen: string;
  dispositivo: string;
  navegador: string | null;
  sistema: string | null;
  idioma: string | null;
  ua: string | null;
  resumen: Resumen | null;
}

const duracion = (s: number) => {
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
};
const reloj = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const veces = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * Estimación, no certeza: un bot bien hecho puede imitar a una persona. Las señales de bot pesan más que las de
 * persona; sin ninguna interacción no se puede saber.
 */
function clasificar(v: Visita): { veredicto: string; detalle: string; razones: string[] } {
  const ua = v.ua ?? "";
  if (BOTS.test(ua)) {
    return { veredicto: "Rastreador", detalle: "El navegador se presenta como robot.", razones: [escapar(ua)] };
  }
  const r = v.resumen;
  if (!v.sesion || !r) {
    return {
      veredicto: "Sin detalle",
      detalle: "Llegó desde una versión anterior del sitio, que no registra la actividad.",
      razones: [],
    };
  }
  const g = r.gestos;
  const humanos = g.mouse + g.toques + g.teclas + g.rueda + g.clics;

  const bot: string[] = [];
  if (r.entorno.webdriver) bot.push("El navegador avisa que lo controla un programa (webdriver).");
  if (/headless/i.test(ua)) bot.push("Es un Chrome sin ventana (headless).");
  if (r.entorno.sinVentana) bot.push("La ventana del navegador mide 0 × 0.");
  if (/mobi|android|iphone|ipad/i.test(ua) && r.entorno.tactil === 0) {
    bot.push("Dice ser un celular, pero no tiene pantalla táctil.");
  }
  if (g.sinteticos > 0 && humanos === 0) {
    bot.push(`Hubo ${veces(g.sinteticos, "evento generado", "eventos generados")} por código y ninguno de una persona.`);
  }
  if (bot.length) return { veredicto: "Bot", detalle: "Un programa controlaba el navegador.", razones: bot };

  const razones = [`Estuvo ${duracion(r.visible)} con la página a la vista.`];
  if (g.mouse) razones.push(`Movió el mouse (${veces(g.mouse, "vez", "veces")}).`);
  if (g.toques) razones.push(`Tocó la pantalla ${veces(g.toques, "vez", "veces")}.`);
  if (g.rueda) razones.push("Usó la rueda del mouse o el panel táctil.");
  if (g.teclas) razones.push(`Pulsó ${veces(g.teclas, "tecla", "teclas")}.`);
  if (g.clics) razones.push(`Hizo ${veces(g.clics, "clic", "clics")}.`);
  if (r.scroll) razones.push(`Bajó hasta el ${r.scroll} % de la página.`);
  if (g.primero !== null) razones.push(`Su primera interacción fue a los ${g.primero} s.`);

  if (humanos && r.visible >= 10) {
    return { veredicto: "Persona real", detalle: "Se movió por la página como lo hace una persona.", razones };
  }
  if (humanos) {
    return { veredicto: "Probable persona", detalle: "Interactuó, pero se fue enseguida.", razones };
  }
  if (r.visible < 5) {
    return {
      veredicto: "Dudoso",
      detalle: "Entró y salió sin mover el mouse ni tocar la pantalla: un bot, o alguien que cerró de inmediato.",
      razones,
    };
  }
  return {
    veredicto: "Dudoso",
    detalle: "No hubo ninguna interacción: alguien leyendo sin tocar nada, o un bot que solo carga la página.",
    razones,
  };
}

// --- Correo ---

function correo(v: Visita, c: ReturnType<typeof clasificar>) {
  const r = v.resumen;
  const hora = new Date(v.creada).toLocaleString("es-CL", {
    timeZone: "America/Santiago",
    dateStyle: "full",
    timeStyle: "short",
  });
  const ultima = Math.round((Date.parse(v.actualizada) - Date.parse(v.creada)) / 1000);
  const filas: [string, string | null | undefined][] = [
    ["Cuándo", hora],
    ["Página", v.pagina],
    ["Llegó desde", v.origen],
    ["Dispositivo", [v.dispositivo, v.sistema, v.navegador].filter(Boolean).join(" · ")],
    ["Idioma", v.idioma],
    ["Pantalla", r && [r.entorno.pantalla, r.entorno.ventana && `ventana ${r.entorno.ventana}`].filter(Boolean).join(" · ")],
    ["Zona horaria", r?.entorno.zona],
    [
      "Tiempo",
      r &&
        `${duracion(r.visible)} a la vista (${duracion(r.activo)} activo) · última señal a los ${duracion(Math.max(ultima, 0))}`,
    ],
    ["Recargó", r?.entorno.recargas ? veces(r.entorno.recargas, "vez", "veces") : null],
  ];
  const gris = "color:#666";
  const tabla = (pares: [string, string | null | undefined][]) =>
    "<table>" +
    pares
      .filter(([, x]) => x)
      .map(([k, x]) => `<tr><td style="padding:2px 12px 2px 0;${gris};vertical-align:top">${k}</td><td>${escapar(x!)}</td></tr>`)
      .join("") +
    "</table>";
  const color = { "Persona real": "#1a7f37", "Probable persona": "#1a7f37", Bot: "#cf222e", Rastreador: "#cf222e" }[
    c.veredicto
  ] ?? "#9a6700";

  let html = `<h2 style="margin:0 0 4px;color:${color}">${c.veredicto}</h2><p style="margin:0 0 8px">${c.detalle}</p>`;
  if (c.razones.length) html += `<ul style="margin:0 0 16px;padding-left:20px">${c.razones.map((x) => `<li>${x}</li>`).join("")}</ul>`;
  html += tabla(filas);

  if (r) {
    const titulo = (t: string) => `<h3 style="margin:20px 0 6px;font-size:15px">${t}</h3>`;
    html += titulo("Secciones que vio");
    html += r.secciones.length
      ? tabla(r.secciones.map(([k, s]) => [k, duracion(s)]))
      : `<p style="${gris}">Ninguna estuvo a la vista al menos un segundo.</p>`;
    html += titulo("Proyectos");
    html += r.proyectos.length
      ? tabla(r.proyectos.map(([k, p]) => [k, duracion(p.s) + (p.vistas.length ? ` · vio: ${p.vistas.join(", ")}` : "")]))
      : `<p style="${gris}">No llegó a ver ninguno.</p>`;
    html += titulo("Lo que hizo");
    html += r.acciones.length
      ? tabla(r.acciones.map((a) => [reloj(a.t), a.texto + (a.n > 1 ? ` (×${a.n})` : "")]))
      : `<p style="${gris}">No pulsó ningún botón ni enlace.</p>`;
  }
  if (v.sesion) {
    html +=
      `<p style="margin-top:20px;${gris}">En <a href="https://clarity.microsoft.com/projects/view/${CLARITY}/dashboard">Clarity</a>, ` +
      `la grabación tiene la etiqueta <b>visita = ${v.sesion.slice(0, 8)}</b> (si no tenía bloqueador).</p>`;
  }

  const tiempo = r ? ` · ${duracion(r.visible)}` : "";
  return { subject: `${c.veredicto}: visita desde ${v.origen} (${v.dispositivo}${tiempo})`, html };
}

/** Cierra las visitas terminadas y manda sus correos. */
async function cerrar() {
  const { data, error } = await db.rpc("cerrar_visitas");
  if (error) throw error;
  const visitas = (data ?? []) as Visita[];
  if (!visitas.length) return;

  const desde24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await db
    .from("visitas")
    .select("id", { count: "exact", head: true })
    .eq("avisada", true)
    .gte("cerrada_en", desde24h);
  let cupo = LIMITE_AVISOS - (count ?? 0);

  const clave = Deno.env.get("RESEND_API_KEY");
  const para = Deno.env.get("AVISO_CORREO");
  for (const v of visitas) {
    const c = clasificar(v);
    let avisada = false;
    if (clave && para && cupo > 0) {
      const { subject, html } = correo(v, c);
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: "Portafolio <onboarding@resend.dev>", to: [para], subject, html }),
      });
      avisada = r.ok;
      if (r.ok) cupo--;
      else console.error("Resend", r.status, await r.text());
      // Resend acepta 2 correos por segundo
      await new Promise((listo) => setTimeout(listo, 600));
    }
    const { error } = await db.from("visitas").update({ veredicto: c.veredicto, avisada }).eq("id", v.id);
    if (error) console.error(error);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return responder(204);
  if (req.method !== "POST") return responder(405);

  // Llega como text/plain (así no hay preflight): el cuerpo es JSON igual
  const crudo = await req.text();
  if (crudo.length > 20000) return responder(413);
  let datos: Record<string, unknown>;
  try {
    datos = objeto(JSON.parse(crudo));
  } catch {
    return responder(400);
  }

  if (datos.tipo === "cerrar") {
    try {
      await cerrar();
      return responder(204);
    } catch (e) {
      console.error(e);
      return responder(500);
    }
  }

  const ua = req.headers.get("user-agent") ?? "";
  if (!ua || BOTS.test(ua)) return responder(204);

  const pagina = texto(datos.pagina, 200);
  if (!pagina.startsWith("/")) return responder(400);
  const host = texto(datos.host, 100).replace(/^www\./, "");
  const sesion = typeof datos.id === "string" && UUID.test(datos.id) ? datos.id : null;
  const resumen = sesion ? limpiarResumen(datos.resumen) : null;
  const ahora = new Date().toISOString();

  // Una actualización de una visita que ya existe: solo cambia lo que hizo
  if (sesion) {
    const { data: hecha, error } = await db
      .from("visitas")
      .update({ resumen, actualizada: ahora })
      .eq("sesion", sesion)
      .select("id");
    if (error) console.error(error);
    if (hecha?.length) return responder(204);
  }

  const { error } = await db.from("visitas").insert({
    sesion,
    pagina,
    origen: origen(texto(datos.ref, 60), texto(datos.desde, 500), host),
    dispositivo: dispositivo(ua),
    navegador: navegador(ua),
    sistema: sistema(ua),
    idioma: texto(req.headers.get("accept-language")?.split(",")[0], 20) || null,
    ua: ua.slice(0, 300),
    resumen,
    actualizada: ahora,
  });
  // Dos envíos casi juntos de la misma visita nueva: el segundo choca con el primero y solo actualiza
  if (error?.code === "23505" && sesion) {
    await db.from("visitas").update({ resumen, actualizada: ahora }).eq("sesion", sesion);
  } else if (error) {
    console.error(error);
    return responder(500);
  }
  return responder(204);
});

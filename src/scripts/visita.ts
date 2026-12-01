// Registra cada visita y lo que hizo la persona (supabase/functions/visita). Solo en la dirección pública:
// sin canonical (computador, vistas previas, 404) no se cuenta nada, y tampoco en la dirección de cada
// despliegue de Cloudflare (6c56d54a.mxii.pages.dev), que tiene canonical pero no es el dominio de la página.
// Para no contar tus propias visitas, entra una vez con ?no-contar en la dirección (?contar lo deshace).
//
// Al entrar se manda la visita; mientras la página está a la vista se acumula tiempo, secciones, proyectos,
// acciones y señales de interacción, y se manda de nuevo al ocultar la pestaña y cada minuto. El correo sale
// desde Supabase cuando la visita lleva unos minutos sin novedades. No se guarda nada de lo que se escribe.
import { iniciarClarity, marcarClarity } from "./clarity";

const FUNCION = "https://uleszjjhcjdzlnhtxzqu.supabase.co/functions/v1/visita";
/** Mientras la página está a la vista, se manda lo acumulado cada minuto, hasta media hora. */
const LATIDO_MS = 60_000;
const LATIDOS_HASTA_MS = 30 * 60_000;
/** Una recarga dentro de este plazo sigue siendo la misma visita. */
const MISMA_VISITA_MS = 30 * 60_000;
const MAX_ACCIONES = 60;

/** Secciones de las dos páginas, en orden. Las que no están en la página se ignoran. */
const SECCIONES: [string, string][] = [
  ["Portada", ".portada"],
  ["Sobre mí", "#sobre-mi"],
  ["Proyectos", "#proyectos"],
  ["Stack", "#stack"],
  ["Así trabajo", "#proceso"],
  ["Precios", "#precios"],
  ["Contacto", "#contacto"],
];

interface Estado {
  id: string;
  /** Date.now() al entrar */
  inicio: number;
  /** Segundos con la pestaña a la vista, y de esos, con alguna interacción en los 30 s anteriores */
  visible: number;
  activo: number;
  /** Hasta dónde bajó, en % de la página */
  scroll: number;
  /** Segundos a la vista de cada sección y de cada proyecto (con las capturas que miró) */
  secciones: Record<string, number>;
  proyectos: Record<string, { s: number; vistas: string[] }>;
  /** t: segundos desde que entró; n: veces seguidas */
  acciones: { t: number; texto: string; n?: number }[];
  gestos: {
    mouse: number;
    toques: number;
    teclas: number;
    rueda: number;
    scroll: number;
    clics: number;
    /** Eventos creados por código (isTrusted false): una persona no los produce */
    sinteticos: number;
    /** Segundos hasta la primera interacción */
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

function nuevoEstado(): Estado {
  return {
    id: crypto.randomUUID(),
    inicio: Date.now(),
    visible: 0,
    activo: 0,
    scroll: 0,
    secciones: {},
    proyectos: {},
    acciones: [],
    gestos: { mouse: 0, toques: 0, teclas: 0, rueda: 0, scroll: 0, clics: 0, sinteticos: 0, primero: null },
    entorno: {
      webdriver: navigator.webdriver === true,
      pantalla: `${screen.width}×${screen.height}`,
      ventana: `${innerWidth}×${innerHeight}`,
      sinVentana: outerWidth === 0 && outerHeight === 0,
      tactil: navigator.maxTouchPoints ?? 0,
      zona: Intl.DateTimeFormat().resolvedOptions().timeZone ?? "",
      idiomas: navigator.languages?.length ?? 0,
      nucleos: navigator.hardwareConcurrency ?? 0,
      recargas: 0,
    },
  };
}

/** De dónde llegó, para la etiqueta de Clarity (el correo lo calcula Supabase igual). */
function origen(ref: string) {
  if (ref) return ref;
  try {
    const h = new URL(document.referrer).hostname.replace(/^www\./, "");
    return h && h !== location.hostname.replace(/^www\./, "") ? h : "directo";
  } catch {
    return "directo";
  }
}

const recortar = (s: string | null | undefined, max = 50) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
};

/** Nombre del proyecto a partir de su id (el título de su ventana, sin el "> "). */
const nombreProyecto = (id: string) =>
  recortar(document.getElementById(`proyecto-${id}`)?.textContent?.replace(/^[>\s]+/, "")) || id;

/** Qué hizo, en palabras, y el evento para Clarity si es una acción importante. */
function describir(el: HTMLElement): { texto: string; evento?: string } | null {
  const proyecto = el.closest<HTMLElement>("[data-proyecto]")?.dataset.proyecto;
  const en = proyecto ? ` (${nombreProyecto(proyecto)})` : "";
  const etiqueta = recortar(el.getAttribute("aria-label") || el.textContent);

  if (el instanceof HTMLAnchorElement) {
    const href = el.getAttribute("href") ?? "";
    if (el.hasAttribute("download") || /\.pdf($|[?#])/i.test(href)) return { texto: "Descargó el CV", evento: "cv" };
    if (href.startsWith("mailto:")) return { texto: "Pulsó el correo directo", evento: "correo" };
    if (href.startsWith("#")) return { texto: `Fue a "${etiqueta}"${en}` };
    const url = new URL(el.href);
    if (url.host === location.host) return { texto: `Abrió ${url.pathname}` };
    const sitio = url.hostname.replace(/^www\./, "");
    const evento = /wa\.me|whatsapp/.test(sitio) ? "whatsapp" : sitio.split(".").at(-2) ?? sitio;
    const ruta = url.pathname.length > 1 ? recortar(url.pathname, 40) : "";
    return { texto: `Abrió ${sitio}${ruta}${en}`, evento: proyecto ? `${evento}-${proyecto}` : evento };
  }
  const planeta = el.dataset.planeta;
  if (planeta) return { texto: `Eligió el proyecto ${nombreProyecto(planeta)}`, evento: `proyecto-${planeta}` };
  if (el.classList.contains("ampliar")) return { texto: `Amplió la captura "${etiqueta.replace(/^Ampliar: /, "")}"${en}` };
  return etiqueta ? { texto: `Pulsó "${etiqueta}"${en}` } : null;
}

try {
  const params = new URLSearchParams(location.search);
  if (params.has("no-contar")) localStorage.setItem("visitas:ignorar", "1");
  if (params.has("contar")) localStorage.removeItem("visitas:ignorar");

  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  const publica = canonical && new URL(canonical.href).host === location.host;
  if (publica && !localStorage.getItem("visitas:ignorar")) iniciar(params);
} catch {
  // Sin almacenamiento (modo privado estricto) no se cuenta: no es importante
}

function iniciar(params: URLSearchParams) {
  const clave = `visita:${location.pathname}`;
  const ref = params.get("ref") ?? params.get("utm_source") ?? "";

  // Una recarga sigue la misma visita, con lo que ya llevaba
  let estado: Estado;
  try {
    const guardado = JSON.parse(sessionStorage.getItem(clave) ?? "null") as Estado | null;
    if (!guardado?.id || Date.now() - guardado.inicio > MISMA_VISITA_MS) throw 0;
    estado = guardado;
    estado.entorno.recargas++;
  } catch {
    estado = nuevoEstado();
  }

  iniciarClarity({ visita: estado.id.slice(0, 8), origen: origen(ref), pagina: location.pathname });

  const segundos = () => Math.round((Date.now() - estado.inicio) / 1000);

  let ultimoEnvio = 0;
  function enviar() {
    if (Date.now() - ultimoEnvio < 1000) return;
    ultimoEnvio = Date.now();
    try {
      sessionStorage.setItem(clave, JSON.stringify(estado));
    } catch {
      // Sin espacio: una recarga empezará una visita nueva
    }
    // fetch y no sendBeacon: Brave bloquea los beacons. El cuerpo va como text/plain, sin preflight.
    fetch(FUNCION, {
      method: "POST",
      keepalive: true,
      body: JSON.stringify({
        v: 2,
        id: estado.id,
        pagina: location.pathname,
        host: location.hostname,
        desde: document.referrer,
        // Enlaces marcados, p. ej. el del CV: ?ref=cv
        ref,
        resumen: estado,
      }),
    }).catch(() => {});
  }

  function accion(texto: string, evento?: string) {
    const ultima = estado.acciones.at(-1);
    if (ultima?.texto === texto) ultima.n = (ultima.n ?? 1) + 1;
    else if (estado.acciones.length < MAX_ACCIONES) estado.acciones.push({ t: segundos(), texto });
    if (evento) marcarClarity(evento);
  }

  // Interacción: solo cuentan los eventos que vienen de una persona (isTrusted)
  let ultimoGesto = -Infinity;
  const ultimos: Record<string, number> = {};
  function gesto(e: Event, tipo: Exclude<keyof Estado["gestos"], "sinteticos" | "primero">, cada = 0) {
    const g = estado.gestos;
    if (!e.isTrusted) return void g.sinteticos++;
    const ahora = performance.now();
    if (tipo !== "scroll") {
      ultimoGesto = ahora;
      g.primero ??= segundos();
    }
    if (cada && ahora - (ultimos[tipo] ?? -Infinity) < cada) return;
    ultimos[tipo] = ahora;
    g[tipo]++;
  }
  const opciones = { capture: true, passive: true };
  addEventListener("mousemove", (e) => gesto(e, "mouse", 100), opciones);
  addEventListener("wheel", (e) => gesto(e, "rueda", 100), opciones);
  addEventListener("scroll", (e) => gesto(e, "scroll", 200), opciones);
  addEventListener("touchstart", (e) => gesto(e, "toques"), opciones);
  addEventListener("keydown", (e) => gesto(e, "teclas"), opciones);
  addEventListener(
    "click",
    (e) => {
      gesto(e, "clics");
      if (!e.isTrusted) return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("a[href], button, [role=button]");
      // El envío del formulario se anota con el evento submit
      if (!el || (el instanceof HTMLButtonElement && el.type === "submit")) return;
      const d = describir(el);
      if (d) accion(d.texto, d.evento);
    },
    opciones,
  );
  addEventListener("submit", (e) => e.isTrusted && accion("Envió el formulario de contacto", "formulario"), opciones);

  // Cada segundo a la vista: tiempo, hasta dónde bajó, qué secciones y qué proyecto tiene en pantalla
  const aLaVista = (el: Element | null) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const visto = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return visto > 0 && visto >= Math.min(innerHeight * 0.4, r.height * 0.6);
  };
  setInterval(() => {
    if (document.hidden) return;
    estado.visible++;
    if (performance.now() - ultimoGesto < 30_000) estado.activo++;
    const doc = document.documentElement;
    estado.scroll = Math.max(estado.scroll, Math.min(100, Math.round((100 * (scrollY + innerHeight)) / doc.scrollHeight)));
    for (const [nombre, selector] of SECCIONES) {
      if (aLaVista(document.querySelector(selector))) estado.secciones[nombre] = (estado.secciones[nombre] ?? 0) + 1;
    }
    const proyecto = document.querySelector<HTMLElement>("article[data-proyecto][data-activo]");
    if (proyecto && aLaVista(proyecto)) {
      const p = (estado.proyectos[nombreProyecto(proyecto.dataset.proyecto!)] ??= { s: 0, vistas: [] });
      p.s++;
      const vista = recortar(proyecto.querySelector('.capturas-botones [aria-pressed="true"]')?.textContent, 40);
      if (vista && !p.vistas.includes(vista) && p.vistas.length < 12) p.vistas.push(vista);
    }
  }, 1000);

  addEventListener("visibilitychange", () => document.hidden && enviar());
  addEventListener("pagehide", enviar);
  const latido = setInterval(() => {
    if (Date.now() - estado.inicio > LATIDOS_HASTA_MS) clearInterval(latido);
    else if (!document.hidden) enviar();
  }, LATIDO_MS);

  enviar();
}

// Microsoft Clarity: graba cómo se mueve la persona por la página (panel en clarity.microsoft.com).
// Se carga desde visita.ts, con las mismas condiciones: solo en la dirección pública y sin ?no-contar.
const PROYECTO = "zmfvditjd3";

type Clarity = ((...args: unknown[]) => void) & { q?: IArguments[] };
const w = window as typeof window & { clarity?: Clarity };

/** Carga Clarity y le pone etiquetas a la sesión, para filtrarla en el panel (p. ej. visita = el id del correo). */
export function iniciarClarity(etiquetas: Record<string, string>) {
  if (!w.clarity) {
    // Igual que el fragmento oficial: las llamadas esperan en una cola hasta que llega el script
    const cola: Clarity = function () {
      // eslint-disable-next-line prefer-rest-params
      (cola.q ??= []).push(arguments);
    };
    w.clarity = cola;
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.clarity.ms/tag/${PROYECTO}`;
    document.head.append(script);
  }
  for (const [clave, valor] of Object.entries(etiquetas)) w.clarity!("set", clave, valor);
}

/** Evento con nombre (cv, github, proyecto-vigilante…): en Clarity se filtran las grabaciones por él. */
export const marcarClarity = (evento: string) => w.clarity?.("event", evento);

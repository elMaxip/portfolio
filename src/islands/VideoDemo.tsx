import { type CSSProperties, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

export interface Video {
  src: string;
  poster: string;
  label: string;
  description: string;
  /** Segundos; para la línea de tiempo antes de descargar el video. */
  duration: number;
  chapters: { at: number; label: string }[];
}

interface Props {
  video: Video;
  name: string;
  /** El video está a la vista: si deja de estarlo, se pausa. */
  active: boolean;
  /** Se llegó con un enlace directo a la demo (#demo-<proyecto>): se reproduce sola. */
  autoplay?: boolean;
}

/** 83.4 → "01:23" */
const clock = (s: number) => {
  const t = Math.max(0, Math.floor(Number.isFinite(s) ? s : 0));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

/**
 * Reproductor de la demo con controles propios, al estilo de la terminal. Sin JavaScript queda el
 * video con los controles del navegador.
 *
 * Cloudflare Pages no responde a pedidos por rangos: entrega el archivo entero cada vez, y así el
 * navegador no puede saltar a una parte que aún no bajó (vuelve al segundo 0). Por eso, al darle
 * play, el video se descarga completo (son pocos MB) y se reproduce desde memoria.
 */
export default function VideoDemo({ video, name, active, autoplay = false }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [blob, setBlob] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState(0);
  const [full, setFull] = useState(false);
  /** El enlace directo quiso reproducir y el navegador no dejó sin un clic. */
  const [blocked, setBlocked] = useState(false);
  /** Adónde ir y si reproducir, apenas esté descargado. */
  const pending = useRef<{ at: number; play: boolean } | null>(null);
  const loading = useRef(false);
  /** La reproducción la pidió el enlace directo, no la persona. */
  const auto = useRef(false);
  const total = video.duration;

  // Con JavaScript se cambian los controles del navegador por los propios
  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (!active) {
      el.current?.pause();
      if (pending.current) pending.current.play = false;
    }
  }, [active]);

  useEffect(() => {
    if (!autoplay || !active) return;
    auto.current = true;
    go(0, true);
    // Solo al llegar con el enlace: go no cambia lo que importa aquí
  }, [autoplay, active]);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => () => void (blob && URL.revokeObjectURL(blob)), [blob]);

  // Con escalas como 125 % la pantalla caía en medio píxel físico y su borde derecho se veía
  // transparente: se ajustan el ancho y la posición para que cada borde caiga en un píxel entero
  useLayoutEffect(() => {
    const el = box.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const snap = () => {
      el.style.width = el.style.left = "";
      const dpr = devicePixelRatio;
      const { width } = el.getBoundingClientRect();
      if (!width || document.fullscreenElement === el) return;
      // La orilla izquierda en un píxel entero y la derecha a medio píxel: justo en el entero, Chrome
      // a veces reparte el borde entre dos píxeles. El ancho va sin los 2px del borde
      el.style.width = `${(Math.round(width * dpr) - 0.5) / dpr - 2}px`;
      const { left } = el.getBoundingClientRect();
      el.style.left = `${Math.round(left * dpr) / dpr - left}px`;
    };
    snap();
    const watch = new ResizeObserver(snap);
    watch.observe(parent);
    addEventListener("resize", snap);
    return () => {
      watch.disconnect();
      removeEventListener("resize", snap);
    };
  }, []);

  const download = async () => {
    if (loading.current) return;
    loading.current = true;
    setFailed(false);
    setProgress(0);
    try {
      const res = await fetch(video.src);
      if (!res.ok || !res.body) throw new Error(String(res.status));
      const size = Number(res.headers.get("content-length")) || 0;
      const reader = res.body.getReader();
      const parts: Uint8Array[] = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        if (size) setProgress(Math.min(99, Math.round((got / size) * 100)));
      }
      setBlob(URL.createObjectURL(new Blob(parts as BlobPart[], { type: "video/mp4" })));
    } catch {
      loading.current = false;
      setFailed(true);
    } finally {
      setProgress(null);
    }
  };

  /** Ya descargado: el video cambió de origen, así que se retoma lo pedido. */
  const onLoaded = () => {
    const v = el.current;
    const p = pending.current;
    if (!v || !blob || !p) return;
    pending.current = null;
    v.currentTime = p.at;
    if (p.play) void start(v);
  };

  /**
   * Sin un clic previo, el navegador casi nunca deja reproducir con sonido. La demo es narrada, así que
   * el enlace directo no sigue en silencio: espera con el botón de reproducir a la vista.
   */
  const start = (v: HTMLVideoElement) =>
    v.play().catch(() => {
      setPlaying(false);
      if (auto.current) setBlocked(true);
    });

  const go = (at: number, play: boolean) => {
    const to = Math.min(Math.max(at, 0), total);
    setTime(to);
    const v = el.current;
    if (!blob || !v) {
      pending.current = { at: to, play: play || (pending.current?.play ?? false) };
      void download();
      return;
    }
    v.currentTime = to;
    if (play && v.paused) void v.play().catch(() => setPlaying(false));
  };

  const toggle = () => {
    const v = el.current;
    if (!blob || !v) {
      if (pending.current?.play) pending.current.play = false;
      else go(time, true);
      return;
    }
    if (v.paused || v.ended) void v.play().catch(() => setPlaying(false));
    else v.pause();
  };

  const fullscreen = () => {
    const v = el.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (box.current?.requestFullscreen) void box.current.requestFullscreen().catch(() => {});
    // Safari del iPhone solo deja el video a pantalla completa, con sus propios controles
    else v?.webkitEnterFullscreen?.();
  };

  /** Doble clic sobre el video: entra o sale de pantalla completa (solo con mouse; en celular, el botón). */
  const onDoubleClick = () => {
    if (matchMedia("(pointer: fine)").matches) fullscreen();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = (e.target as HTMLElement).tagName;
    if (e.key === "k" || (e.key === " " && tag !== "BUTTON")) toggle();
    else if (e.key === "m") setMuted((m) => !m);
    else if (e.key === "f") fullscreen();
    else if (tag !== "INPUT" && e.key === "ArrowLeft") go(time - 5, playing);
    else if (tag !== "INPUT" && e.key === "ArrowRight") go(time + 5, playing);
    else return;
    e.preventDefault();
  };

  let chapter = -1;
  video.chapters.forEach((c, i) => {
    if (c.at <= time + 0.05) chapter = i;
  });
  const started = playing || time > 0 || progress !== null || blob !== null;

  return (
    <div className="demo">
      <div
        className="demo-pantalla"
        ref={box}
        role="group"
        aria-label={`Video: demo de ${name}`}
        data-pantalla-completa={full || undefined}
        onKeyDown={onKey}
      >
        <div className="demo-cuadro" onDoubleClick={onDoubleClick}>
          <video
            ref={el}
            src={blob ?? video.src}
            poster={video.poster}
            // El original no se toca: lo que se reproduce es la copia descargada
            preload={blob ? "auto" : "none"}
            playsInline
            controls={!ready}
            muted={muted}
            width={1080}
            height={1920}
            onClick={toggle}
            onLoadedMetadata={onLoaded}
            onPlay={() => {
              setPlaying(true);
              setBlocked(false);
              auto.current = false;
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
          >
            <a href={video.src}>Descargar la demo de {name}</a>
          </video>
          {ready && (!started || blocked) && (
            <button className="demo-inicio" type="button" onClick={toggle}>
              <span className="demo-orbita" aria-hidden="true">
                <span className="demo-triangulo" />
              </span>
              <span className="demo-inicio-texto">
                <span aria-hidden="true">&gt; </span>reproducir
                <span className="demo-cursor" aria-hidden="true">
                  _
                </span>
              </span>
            </button>
          )}
          {(progress !== null || failed) && (
            <p className="demo-cargando" role="status">
              {failed ? (
                <button type="button" onClick={() => void download()}>
                  error: reintentar
                </button>
              ) : (
                <>
                  cargando {String(progress).padStart(2, "0")}%
                  <span className="demo-barra-carga" style={{ "--carga": `${progress}%` } as CSSProperties} aria-hidden="true" />
                </>
              )}
            </p>
          )}
        </div>
        <div className="demo-controles solo-js">
          <div className="demo-linea" style={{ "--avance": `${(time / total) * 100}%` } as CSSProperties}>
            {video.chapters.slice(1).map((c) => (
              <span key={c.at} className="demo-marca" style={{ left: `${(c.at / total) * 100}%` }} aria-hidden="true" />
            ))}
            <input
              type="range"
              min={0}
              max={total}
              step={0.1}
              value={Math.min(time, total)}
              aria-label="Posición"
              aria-valuetext={`${clock(time)} de ${clock(total)}${chapter >= 0 ? `, ${video.chapters[chapter].label}` : ""}`}
              onChange={(e) => go(Number(e.currentTarget.value), playing)}
            />
          </div>
          <div className="demo-botones">
            <button className="tecla" type="button" aria-label={playing ? "Pausar" : "Reproducir"} onClick={toggle}>
              <span className={playing ? "demo-icono-pausa" : "demo-icono-play"} aria-hidden="true" />
            </button>
            <p className="demo-tiempo">
              <span>{clock(time)}</span> / {clock(total)}
            </p>
            <button
              className="tecla"
              type="button"
              aria-label="Silenciar"
              aria-pressed={muted}
              onClick={() => setMuted((m) => !m)}
            >
              <span className="demo-icono-volumen" data-silencio={muted || undefined} aria-hidden="true" />
            </button>
            <button
              className="tecla"
              type="button"
              aria-label={full ? "Salir de pantalla completa" : "Pantalla completa"}
              onClick={fullscreen}
            >
              <span className={full ? "demo-icono-reducir" : "demo-icono-ampliar"} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      {video.chapters.length > 0 && (
        <ol className="demo-capitulos solo-js" aria-label="Partes de la demo">
          {video.chapters.map((c, i) => (
            <li key={c.at}>
              <button type="button" aria-current={i === chapter ? "step" : undefined} onClick={() => go(c.at, true)}>
                <span className="demo-capitulo-hora">{clock(c.at)}</span>
                <span>{c.label}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

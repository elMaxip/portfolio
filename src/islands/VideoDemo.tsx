import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from "react";

export interface Video {
  src: string;
  poster: string;
  title: string;
  description: string;
  chapters: { at: number; label: string }[];
}

interface Props {
  video: Video;
  /** Para el nombre accesible y el id. */
  project: { id: string; name: string };
  /** La ventana del proyecto está a la vista: si deja de estarlo, el video se pausa. */
  active: boolean;
}

/** 83.4 → "01:23" */
const clock = (s: number) => {
  const t = Math.max(0, Math.floor(Number.isFinite(s) ? s : 0));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

/**
 * Reproductor de la demo con controles propios, al estilo de la terminal. Sin JavaScript queda el
 * video con los controles del navegador. El video no se descarga hasta que se reproduce.
 */
export default function VideoDemo({ video, project, active }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [full, setFull] = useState(false);

  // Con JavaScript se cambian los controles del navegador por los propios
  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (!active) el.current?.pause();
  }, [active]);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggle = () => {
    const v = el.current;
    if (!v) return;
    if (v.paused || v.ended) void v.play().catch(() => setPlaying(false));
    else v.pause();
  };

  const seek = (to: number) => {
    const v = el.current;
    if (!v) return;
    v.currentTime = Math.min(Math.max(to, 0), length || v.duration || to);
    setTime(v.currentTime);
  };

  const goTo = (at: number) => {
    seek(at);
    if (el.current?.paused) toggle();
  };

  const fullscreen = () => {
    const v = el.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (box.current?.requestFullscreen) void box.current.requestFullscreen().catch(() => {});
    // Safari del iPhone solo deja el video a pantalla completa, con sus propios controles
    else v?.webkitEnterFullscreen?.();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const onSlider = (e.target as HTMLElement).tagName === "INPUT";
    if (e.key === " " || e.key === "k") {
      if (e.key === " " && (e.target as HTMLElement).tagName === "BUTTON") return;
      toggle();
    } else if (e.key === "m") setMuted((m) => !m);
    else if (e.key === "f") fullscreen();
    else if (!onSlider && e.key === "ArrowLeft") seek(time - 5);
    else if (!onSlider && e.key === "ArrowRight") seek(time + 5);
    else return;
    e.preventDefault();
  };

  const total = length || 1;
  let chapter = -1;
  video.chapters.forEach((c, i) => {
    if (c.at <= time + 0.05) chapter = i;
  });
  const titleId = `demo-${project.id}`;

  return (
    <section className="demo" aria-labelledby={titleId}>
      <h4 className="t-punto" id={titleId}>
        {video.title}
      </h4>
      <div className="demo-cuerpo">
        <div
          className="demo-pantalla"
          ref={box}
          role="group"
          aria-label={`Video: demo de ${project.name}`}
          data-pantalla-completa={full || undefined}
          onKeyDown={onKey}
        >
          <div className="demo-cuadro">
            <video
              ref={el}
              src={video.src}
              poster={video.poster}
              // Solo los datos del inicio (la duración) y solo al abrir el proyecto: el resto, al reproducir
              preload={ready && active ? "metadata" : "none"}
              playsInline
              controls={!ready}
              muted={muted}
              width={1080}
              height={1920}
              onClick={toggle}
              onPlay={() => {
                setStarted(true);
                setPlaying(true);
              }}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onWaiting={() => setWaiting(true)}
              onPlaying={() => setWaiting(false)}
              onCanPlay={() => setWaiting(false)}
              onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
              onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
            >
              <a href={video.src}>Descargar la demo de {project.name}</a>
            </video>
            {ready && !started && (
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
            {waiting && playing && (
              <p className="demo-cargando" role="status">
                cargando<span className="demo-cursor" aria-hidden="true">_</span>
              </p>
            )}
          </div>
          <div className="demo-controles solo-js">
            <div className="demo-linea" style={{ "--avance": `${(time / total) * 100}%` } as CSSProperties}>
              {length > 0 && video.chapters.slice(1).map((c) => (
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
                onChange={(e) => seek(Number(e.currentTarget.value))}
              />
            </div>
            <div className="demo-botones">
              <button className="tecla" type="button" aria-label={playing ? "Pausar" : "Reproducir"} onClick={toggle}>
                <span className={playing ? "demo-icono-pausa" : "demo-icono-play"} aria-hidden="true" />
              </button>
              <p className="demo-tiempo">
                <span>{clock(time)}</span> / {length ? clock(length) : "--:--"}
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
        <div className="demo-lado">
          <p>{video.description}</p>
          {video.chapters.length > 0 && (
            <ol className="demo-capitulos solo-js" aria-label="Partes de la demo">
              {video.chapters.map((c, i) => (
                <li key={c.at}>
                  <button type="button" aria-current={i === chapter ? "step" : undefined} onClick={() => goTo(c.at)}>
                    <span className="demo-capitulo-hora">{clock(c.at)}</span>
                    <span>{c.label}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}

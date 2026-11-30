import { type MouseEvent, type TouchEvent, useEffect, useRef, useState } from "react";
import Lightbox from "./Lightbox";
import ProjectFigure from "./ProjectFigure";
import ShotNav from "./ShotNav";
import VideoDemo, { type Video } from "./VideoDemo";

export interface Screenshot {
  label: string;
  alt: string;
  /** Tamaño completo: se descarga solo al ampliar. */
  full: string;
  src: string;
  srcSet: string;
  width: number;
  height: number;
  /** Lo que muestra la captura, contado más en detalle (portafolio profesional). */
  description?: string;
}

export interface Project {
  id: string;
  name: string;
  summary: string;
  problem: string;
  solution: string;
  note?: string;
  links: { label: string; href: string }[];
  /** Con qué está hecho (portafolio profesional). */
  technologies?: string[];
  /** Capturas de celular, verticales. */
  phone?: boolean;
  background: string;
  screenshots: Screenshot[];
  /** Demo grabada (portafolio profesional). */
  video?: Video;
}

interface Props {
  projects: Project[];
}

const SIZES = "(min-width: 1060px) calc(100vw - 540px), calc(100vw - 76px)";

/** Su contenido lo escribe el motor, quizá antes de que React llegue: React no lo toca. */
const OWNED_BY_ENGINE = { suppressHydrationWarning: true, dangerouslySetInnerHTML: { __html: "" } };

/** Pestañas de la ventana: el video primero, si hay, y luego las capturas. */
const labelsOf = (p: Project) => [...(p.video ? [p.video.label] : []), ...p.screenshots.map((s) => s.label)];

/** Un instante para que se note que el planeta respondió al clic antes de bajar. */
const TRAVEL_MS = 150;

/**
 * Selección de planeta, ventana y capturas. El movimiento es del motor (engine/orbit.ts):
 * lee data-planeta y data-elegido, y escribe el estilo de los botones. Por eso aquí
 * los botones no llevan `style`.
 *
 * Se generan todas las ventanas: sin JavaScript se ven las tres, con sus capturas a la vista.
 */
export default function Projects({ projects }: Props) {
  const [selected, setSelected] = useState(projects[0].id);
  const [shots, setShots] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState("");
  /** Proyecto cuya demo se abrió con un enlace directo (#demo-<proyecto>, p. ej. desde el CV). */
  const [linked, setLinked] = useState<string | null>(null);

  /** Captura ampliada. `preview` es la imagen ya cargada. */
  const [zoomed, setZoomed] = useState<{ id: string; preview: string } | null>(null);

  const show = (id: string, index: number) => setShots((all) => ({ ...all, [id]: index }));

  // Deslizar la captura de lado pasa a otra
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0];
    const onControls = (e.target as HTMLElement).closest(".demo-controles, .demo-capitulos");
    swipe.current = e.touches.length === 1 && !onControls ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e: TouchEvent, project: Project) => {
    const from = swipe.current;
    swipe.current = null;
    if (!from || e.touches.length) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - from.x;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(t.clientY - from.y) * 1.5) return;
    const count = labelsOf(project).length;
    show(project.id, ((shots[project.id] ?? 0) + (dx < 0 ? 1 : -1) + count) % count);
  };

  const closeZoom = () => {
    const id = zoomed?.id;
    setZoomed(null);
    // El foco vuelve a la captura que quedó a la vista
    requestAnimationFrame(() => {
      panel.current
        ?.querySelector<HTMLElement>(`[data-proyecto="${id}"] [data-activa] .ampliar`)
        ?.focus({ preventScroll: true });
    });
  };
  const zoomedProject = projects.find((p) => p.id === zoomed?.id);

  const panel = useRef<HTMLDivElement>(null);
  const cancel = useRef(() => {});
  useEffect(() => () => cancel.current(), []);

  /** Baja a la ventana, salvo que ya se vea o que la persona se mueva antes. */
  const goToPanel = () => {
    cancel.current();
    const root = document.documentElement;
    const still = root.hasAttribute("data-paused") || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(
      () => {
        cancel.current();
        const box = panel.current?.getBoundingClientRect();
        if (!box || (box.top >= 0 && box.top < innerHeight * 0.3)) return;
        panel.current?.scrollIntoView({ block: "start" });
      },
      still ? 0 : TRAVEL_MS,
    );
    const stop = () => cancel.current();
    const moves = ["wheel", "touchmove", "keydown"] as const;
    for (const m of moves) addEventListener(m, stop, { passive: true });
    cancel.current = () => {
      clearTimeout(timer);
      for (const m of moves) removeEventListener(m, stop);
    };
  };

  // Enlace directo a una demo: elige el proyecto, muestra el video, baja hasta él y lo reproduce
  useEffect(() => {
    const id = /^#demo-(.+)$/.exec(location.hash)?.[1];
    const project = projects.find((p) => p.id === id && p.video);
    if (!project) return;
    setSelected(project.id);
    setNotice(`Mostrando la demo de ${project.name}`);
    show(project.id, 0);
    setLinked(project.id);
  }, []);

  // Ya con el proyecto a la vista: el video al centro de la pantalla
  useEffect(() => {
    if (!linked) return;
    panel.current
      ?.querySelector(`[data-proyecto="${linked}"] .demo-pantalla`)
      ?.scrollIntoView({ block: "center", behavior: "instant" });
  }, [linked]);

  /** Pasa al proyecto siguiente desde el pie de la ventana: el planeta se elige como con un clic. */
  const goNext = (next: Project) => {
    document.querySelector<HTMLButtonElement>(`[data-planeta="${next.id}"]`)?.click();
    // El enlace ya sube al inicio de la ventana; el foco va al título del nuevo proyecto
    requestAnimationFrame(() => document.getElementById(`proyecto-${next.id}`)?.focus({ preventScroll: true }));
  };

  const choose = (project: Project, e: MouseEvent) => {
    setSelected(project.id);
    setNotice(`Mostrando ${project.name}`);
    // Con teclado (detail 0) no se baja: el foco quedaría fuera de la pantalla
    if (e.detail > 0) goToPanel();
  };

  return (
    <>
      <div
        className="orbita solo-js"
        role="group"
        aria-label="Elegir proyecto"
        data-elegido={selected}
        data-cantidad={projects.length}
      >
        {/* Trazos detrás de los planetas: engine/orbitplate.ts */}
        <svg className="lamina" data-trazos="" aria-hidden="true" {...OWNED_BY_ENGINE} />
        <canvas data-escena="sistema" aria-hidden="true" />
        {projects.map((project) => (
          <button
            key={project.id}
            className="planeta"
            type="button"
            data-planeta={project.id}
            aria-pressed={project.id === selected}
            aria-controls="panel-proyecto"
            onClick={(e) => choose(project, e)}
          >
            <span className="rotulo" data-rotulo>
              <span className="rotulo-nombre t-planeta" translate="no">
                {project.name}
              </span>{" "}
              <span className="rotulo-resumen t-resumen" data-resumen>
                {project.summary}
              </span>
            </span>
          </button>
        ))}
      </div>

      <p className="oculto" role="status">
        {notice}
      </p>

      <div className="proyectos-lista" id="panel-proyecto" ref={panel}>
        {projects.map((project, n) => {
          const next = projects[(n + 1) % projects.length];
          // Con video, es la primera vista y la que se ve al llegar; las capturas van después
          const offset = project.video ? 1 : 0;
          const view = shots[project.id] ?? 0;
          const shot = view - offset;
          const labels = labelsOf(project);
          return (
            <article
              className="proyecto"
              key={project.id}
              aria-labelledby={`proyecto-${project.id}`}
              data-activo={project.id === selected || undefined}
              data-zona=""
              data-proyecto={project.id}
            >
              <div className="proyecto-barra">
                <div className="proyecto-titulo">
                  <h3 className="t-ventana" id={`proyecto-${project.id}`} translate="no" tabIndex={-1}>
                    <span aria-hidden="true">&gt; </span>
                    {project.name}
                  </h3>
                  <span className="proyecto-cuenta solo-js" data-lugar="barra">
                    {n + 1} de {projects.length}
                  </span>
                </div>
                <a className="nav solo-js" href="#proyectos">
                  Otros planetas <span aria-hidden="true">&nbsp;↑</span>
                </a>
              </div>
              <div className="proyecto-cuerpo">
                <div className="proyecto-visual">
                  <div
                    className="capturas"
                    data-mira=""
                    data-telefono={project.phone || undefined}
                    style={{ background: project.background }}
                    onTouchStart={onTouchStart}
                    onTouchEnd={(e) => onTouchEnd(e, project)}
                  >
                    {project.video && (
                      <figure className="captura captura-video" data-activa={view === 0 || undefined}>
                        <VideoDemo
                          video={project.video}
                          name={project.name}
                          active={project.id === selected && view === 0}
                          autoplay={project.id === linked}
                        />
                        <figcaption>{project.video.label}</figcaption>
                      </figure>
                    )}
                    {project.screenshots.map((s, i) => (
                      <figure className="captura" key={s.label} data-activa={i === shot || undefined}>
                        <img
                          src={s.src}
                          srcSet={s.srcSet}
                          sizes={SIZES}
                          width={s.width}
                          height={s.height}
                          alt={s.alt}
                          loading="lazy"
                          decoding="async"
                        />
                        <button
                          className="ampliar solo-js"
                          type="button"
                          aria-label={`Ampliar: ${s.label}`}
                          aria-haspopup="dialog"
                          onClick={(e) =>
                            setZoomed({ id: project.id, preview: e.currentTarget.parentElement?.querySelector("img")?.currentSrc ?? s.src })
                          }
                        >
                          <span aria-hidden="true">+</span>
                        </button>
                        <figcaption>{s.label}</figcaption>
                      </figure>
                    ))}
                    <span className="mira" aria-hidden="true" {...OWNED_BY_ENGINE} />
                  </div>
                  <div className="capturas-botones solo-js" role="group" aria-label={`Capturas de ${project.name}`}>
                    {labels.map((label, i) => (
                      <button
                        key={label}
                        className="tecla"
                        type="button"
                        aria-pressed={i === view}
                        data-video={(offset && i === 0) || undefined}
                        onClick={() => show(project.id, i)}
                      >
                        {offset > 0 && i === 0 && <span className="tecla-play" aria-hidden="true" />}
                        {label}
                      </button>
                    ))}
                  </div>
                  <ShotNav
                    className="solo-js"
                    labels={labels}
                    index={view}
                    onChange={(i) => show(project.id, i)}
                    name={project.name}
                  />
                  {project.video && (
                    <p className="nota-captura" data-activa={view === 0 || undefined}>
                      <span className="sin-js">{project.video.label}: </span>
                      {project.video.description}
                    </p>
                  )}
                  {project.screenshots.map(
                    (s, i) =>
                      s.description && (
                        <p className="nota-captura" key={s.label} data-activa={i === shot || undefined}>
                          <span className="sin-js">{s.label}: </span>
                          {s.description}
                        </p>
                      ),
                  )}
                </div>
                <div className="proyecto-textos">
                  <p className="sin-js t-resumen">{project.summary}</p>
                  <div className="hito">
                    <h4 className="t-punto">El problema</h4>
                    <p>{project.problem}</p>
                  </div>
                  <div className="hito">
                    <h4 className="t-punto">Lo que construí</h4>
                    <p>{project.solution}</p>
                  </div>
                  {project.technologies && (
                    <div>
                      <h4 className="t-punto">Hecho con</h4>
                      <ul className="tecnicas" aria-label={`Tecnologías de ${project.name}`}>
                        {/* La barra va pegada a la palabra anterior: ninguna línea empieza con "/" */}
                        {project.technologies.map((t, i, all) => (
                          <li key={t}>
                            {t}
                            {i < all.length - 1 && (
                              <span className="tecnicas-barra" aria-hidden="true">
                                /
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {project.note && <p className="nota">{project.note}</p>}
                  {project.links.length === 1 && (
                    <a className="nav sub" href={project.links[0].href}>
                      {project.links[0].label}
                    </a>
                  )}
                  {project.links.length > 1 && (
                    <div className="proyecto-enlaces">
                      {project.links.map((l) => (
                        <a className="nav sub" href={l.href} key={l.href}>
                          {l.label}
                        </a>
                      ))}
                    </div>
                  )}
                  <ProjectFigure id={project.id} />
                </div>
              </div>
              <div className="proyecto-pie solo-js">
                {/* En celular el contador baja aquí, para no apretar la barra */}
                <span className="proyecto-cuenta" data-lugar="pie" aria-hidden="true">
                  {n + 1} de {projects.length}
                </span>
                <a className="nav" href="#panel-proyecto" onClick={() => goNext(next)}>
                  <span>Siguiente proyecto: {next.name}</span>
                  <span aria-hidden="true">&nbsp;→</span>
                </a>
              </div>
            </article>
          );
        })}
      </div>

      {zoomed && zoomedProject && (
        <Lightbox
          project={zoomedProject}
          index={Math.max(0, (shots[zoomedProject.id] ?? 0) - (zoomedProject.video ? 1 : 0))}
          preview={zoomed.preview}
          onChange={(i) => show(zoomedProject.id, i + (zoomedProject.video ? 1 : 0))}
          onClose={closeZoom}
        />
      )}
    </>
  );
}

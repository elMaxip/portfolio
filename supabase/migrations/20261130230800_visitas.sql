-- Visitas al portafolio. Solo la función "visita" escribe y lee (con la clave de servicio):
-- RLS activo y sin políticas, así la clave pública del navegador no puede ver ni tocar la tabla.
create table public.visitas (
  id bigint generated always as identity primary key,
  creada timestamptz not null default now(),
  pagina text not null,
  -- De dónde llegó: el sitio anterior (linkedin.com), ?ref= del enlace o "directo"
  origen text not null,
  dispositivo text not null,
  navegador text,
  sistema text,
  idioma text,
  -- Si se mandó el correo de aviso
  avisada boolean not null default false
);

create index visitas_creada_idx on public.visitas (creada desc);

alter table public.visitas enable row level security;
revoke all on public.visitas from anon, authenticated;

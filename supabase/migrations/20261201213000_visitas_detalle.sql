-- Visitas con detalle: el navegador manda lo que hizo la persona mientras está en la página (resumen) y el correo
-- sale cuando la visita lleva unos minutos sin novedades, con todo junto y una estimación de si es persona o bot.
alter table public.visitas
  -- Id que genera el navegador: con él llegan las actualizaciones de la misma visita
  add column sesion uuid unique,
  add column ua text,
  -- Tiempo, secciones, proyectos, acciones y señales de interacción (src/scripts/visita.ts)
  add column resumen jsonb,
  -- "Persona real", "Bot", "Dudoso"…: lo calcula la función al cerrar la visita
  add column veredicto text,
  add column actualizada timestamptz not null default now(),
  -- Cerrada: ya se procesó (y se mandó el correo, si "avisada"). Las visitas anteriores quedan cerradas.
  add column cerrada boolean not null default true,
  add column cerrada_en timestamptz;
alter table public.visitas alter column cerrada set default false;

create index visitas_abiertas_idx on public.visitas (actualizada) where not cerrada;

-- Toma las visitas sin novedades hace un rato y las marca cerradas, de una vez: aunque la función corra dos veces
-- a la vez, cada visita se procesa una sola vez.
create function public.cerrar_visitas(inactiva interval default interval '5 minutes')
returns setof public.visitas
language sql
set search_path = ''
as $$
  update public.visitas
  set cerrada = true, cerrada_en = now()
  where id in (
    select id from public.visitas
    where not cerrada and actualizada < now() - inactiva
    order by id
    limit 50
    for update skip locked
  )
  returning *;
$$;
revoke all on function public.cerrar_visitas(interval) from public, anon, authenticated;

-- Cada 5 minutos se le pide a la función que cierre las visitas terminadas y mande los correos.
-- Sin clave: la función solo cierra lo que ya terminó, así que llamarla de más no cambia nada.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.schedule(
  'cerrar-visitas',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://uleszjjhcjdzlnhtxzqu.supabase.co/functions/v1/visita',
    body := '{"tipo": "cerrar"}'::jsonb,
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
  $$
);

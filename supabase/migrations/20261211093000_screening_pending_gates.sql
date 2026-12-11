alter table public.screening_rounds
  alter column gates set default '{"compliance":"待检查","delivery":"待检查","market":"待检查"}'::jsonb;

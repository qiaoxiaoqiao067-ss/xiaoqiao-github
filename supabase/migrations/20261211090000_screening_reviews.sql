create table if not exists public.screening_rounds (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  stage text not null default '样片闸',
  episode_range text not null default '',
  video_url text not null default '',
  deadline timestamptz,
  status text not null default 'open' check (status in ('open','closed')),
  gates jsonb not null default '{"compliance":"通过","delivery":"通过","market":"通过"}',
  gate_reasons jsonb not null default '{}',
  alternate_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.screening_audience_pool (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  label text not null,
  eligible boolean not null default true,
  conflict boolean not null default false,
  last_drawn_at timestamptz,
  created_at timestamptz not null default now(),
  unique(owner_id,label)
);

create table if not exists public.screening_invitations (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.screening_rounds(id) on delete cascade,
  role text not null check (role in ('expert','audience')),
  seat integer not null check (seat between 1 and 6),
  label text not null,
  audience_id uuid references public.screening_audience_pool(id),
  token text not null unique,
  invite_code text not null,
  attempts integer not null default 0,
  revoked_at timestamptz,
  draft jsonb,
  answers jsonb,
  submitted_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists screening_active_seat on public.screening_invitations(round_id,role,seat) where revoked_at is null;
create index if not exists screening_round_owner on public.screening_rounds(owner_id,created_at desc);
create index if not exists screening_invitation_round on public.screening_invitations(round_id);

alter table public.screening_rounds enable row level security;
alter table public.screening_audience_pool enable row level security;
alter table public.screening_invitations enable row level security;
revoke all on public.screening_rounds, public.screening_audience_pool, public.screening_invitations from anon, authenticated;
grant all on public.screening_rounds, public.screening_audience_pool, public.screening_invitations to service_role;

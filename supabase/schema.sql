-- AppSupervisor schema for Supabase.
-- Paste this whole file into: Supabase dashboard -> SQL Editor -> New query -> Run.
-- reconstructed from api/_lib/db.py usage (tables: settings, projects, chat_history, tool_logs, access_users).
-- The app only talks to these tables server-side with the service_role key
-- (which bypasses RLS), so RLS is enabled with no anon/authenticated policies.

create table if not exists public.settings (
  key text primary key,
  value text,
  updated_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  github_repo text,
  vercel_project text,
  live_url text,
  uptime_monitor_id text,
  last_score integer,
  last_status text,
  last_audit jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_history (
  id bigint generated always as identity primary key,
  role text not null,
  content text not null,
  source text not null default 'web',
  project_id uuid references public.projects (id) on delete set null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.tool_logs (
  id bigint generated always as identity primary key,
  tool text not null,
  args jsonb,
  result_summary text,
  ok boolean,
  project_id uuid references public.projects (id) on delete set null,
  created_at timestamptz not null default now()
);

-- People the owner has allowed to log in with an email access code (code stored only as an HMAC hash).
create table if not exists public.access_users (
  email text primary key,
  code_hash text,
  code_expires_at timestamptz,
  attempts integer not null default 0,
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);

create index if not exists chat_history_project_idx on public.chat_history (project_id);
create index if not exists tool_logs_project_idx on public.tool_logs (project_id);

alter table public.settings enable row level security;
alter table public.projects enable row level security;
alter table public.chat_history enable row level security;
alter table public.tool_logs enable row level security;
alter table public.access_users enable row level security;

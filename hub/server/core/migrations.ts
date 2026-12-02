// Database migrations, applied in order at start-up; schema.ts describes the result for queries.
// The log of events, the audit and the chat messages only grow: a trigger refuses UPDATE, DELETE
// and TRUNCATE.
export const MIGRATIONS: { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: 'initial',
    sql: `
create table people (
  id serial primary key,
  name text not null unique,
  role text not null check (role in ('team', 'client')),
  github_login text unique,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table sessions (
  id text primary key,
  person_id integer not null references people(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  user_agent text,
  via text not null
);
create table api_tokens (
  id serial primary key,
  person_id integer not null references people(id),
  label text not null,
  token_sha256 text not null unique,
  prefix text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create table intents (
  id text primary key,
  data jsonb not null,
  version integer not null,
  updated_at timestamptz not null
);
create table intent_versions (
  intent_id text not null,
  version integer not null,
  data jsonb not null,
  saved_by text,
  via text not null,
  at timestamptz not null,
  primary key (intent_id, version)
);
create table queue (
  id integer primary key check (id = 1),
  ordered jsonb not null,
  unordered jsonb not null,
  updated_at timestamptz not null
);
create table harness_versions (
  version serial primary key,
  text text not null,
  saved_by text,
  via text not null,
  at timestamptz not null
);
create table events (
  seq bigserial primary key,
  id text not null unique,
  at timestamptz not null,
  type text not null,
  by text not null,
  data jsonb not null
);
create index events_type on events (type);
create table audit (
  seq bigserial primary key,
  at timestamptz not null default now(),
  person text,
  role text,
  via text not null,
  action text not null,
  args jsonb,
  ok boolean not null,
  result text,
  duration_ms integer
);
create table github_deliveries (
  id text primary key,
  event text not null,
  repo text,
  received_at timestamptz not null default now(),
  payload jsonb not null
);
create table github_links (
  id serial primary key,
  intent_id text not null,
  repo text not null,
  kind text not null check (kind in ('pr', 'commit', 'check')),
  ref text not null,
  sha text,
  title text,
  url text,
  state text,
  author text,
  at timestamptz not null,
  unique (kind, repo, ref, intent_id)
);
create index github_links_intent on github_links (intent_id);
create index github_links_sha on github_links (sha);

create function aigile_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'a tabela % só aceita inclusão: o histórico do hub não se altera nem se apaga', tg_table_name;
end $$;
create trigger events_append_only before update or delete on events for each row execute function aigile_append_only();
create trigger events_no_truncate before truncate on events for each statement execute function aigile_append_only();
create trigger audit_append_only before update or delete on audit for each row execute function aigile_append_only();
create trigger audit_no_truncate before truncate on audit for each statement execute function aigile_append_only();
create trigger intent_versions_append_only before update or delete on intent_versions for each row execute function aigile_append_only();
create trigger harness_versions_append_only before update or delete on harness_versions for each row execute function aigile_append_only();
`,
  },
  {
    version: 2,
    name: 'agent_conversations',
    sql: `
create table agent_conversations (
  id text primary key,
  person text not null,
  provider text not null,
  model text not null,
  title text not null,
  provider_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index agent_conversations_person on agent_conversations (person, updated_at desc);
create table agent_messages (
  seq bigserial primary key,
  conversation_id text not null references agent_conversations(id),
  role text not null check (role in ('user', 'assistant')),
  parts jsonb not null,
  error text,
  stopped boolean not null default false,
  at timestamptz not null default now()
);
create index agent_messages_conversation on agent_messages (conversation_id, seq);
create trigger agent_messages_append_only before update or delete on agent_messages for each row execute function aigile_append_only();
create trigger agent_messages_no_truncate before truncate on agent_messages for each statement execute function aigile_append_only();
`,
  },
  {
    version: 3,
    name: 'people_function',
    sql: `alter table people add column function text;`,
  },
  {
    version: 4,
    name: 'accounts_projects',
    // People become accounts of the hub (e-mail and password, Google, GitHub), and everything the
    // team records belongs to a project. A hub that already had data keeps it as project 1.
    sql: `
create table projects (
  id serial primary key,
  slug text not null unique,
  name text not null,
  repositories jsonb not null default '[]'::jsonb,
  webhook_secret text not null,
  created_by text,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
insert into projects (slug, name, webhook_secret)
select 'principal', 'Hub Aigile', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
where exists (select 1 from people) or exists (select 1 from intents) or exists (select 1 from events)
   or exists (select 1 from audit) or exists (select 1 from github_links) or exists (select 1 from agent_conversations)
   or exists (select 1 from harness_versions) or exists (select 1 from queue);

alter table people add column email text;
alter table people add column password_hash text;
alter table people add column google_sub text unique;
alter table people add column is_admin boolean not null default false;
create unique index people_email on people (lower(email));

create table memberships (
  project_id integer not null references projects(id),
  person_id integer not null references people(id),
  role text not null check (role in ('team', 'client')),
  function text,
  manager boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (project_id, person_id)
);
insert into memberships (project_id, person_id, role, function, active) select 1, id, role, function, active from people;
alter table people drop column role;
alter table people drop column function;

create table invites (
  id serial primary key,
  token_sha256 text not null unique,
  kind text not null check (kind in ('invite', 'reset')),
  project_id integer references projects(id),
  person_id integer references people(id),
  email text,
  role text check (role in ('team', 'client')),
  function text,
  manager boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by integer references people(id)
);
create index invites_project on invites (project_id);

alter table api_tokens add column project_id integer not null default 1 references projects(id);
alter table api_tokens alter column project_id drop default;

alter table intents add column project_id integer not null default 1 references projects(id);
alter table intents alter column project_id drop default;
alter table intents drop constraint intents_pkey;
alter table intents add primary key (project_id, id);

alter table intent_versions add column project_id integer not null default 1 references projects(id);
alter table intent_versions alter column project_id drop default;
alter table intent_versions drop constraint intent_versions_pkey;
alter table intent_versions add primary key (project_id, intent_id, version);

alter table queue add column project_id integer not null default 1 references projects(id);
alter table queue alter column project_id drop default;
alter table queue drop column id;
alter table queue add primary key (project_id);

alter table harness_versions add column project_id integer not null default 1 references projects(id);
alter table harness_versions alter column project_id drop default;
create index harness_versions_project on harness_versions (project_id, version);

alter table events add column project_id integer not null default 1 references projects(id);
alter table events alter column project_id drop default;
alter table github_links add column project_id integer not null default 1 references projects(id);
alter table github_links alter column project_id drop default;
do $$
declare c record;
begin
  for c in select conrelid::regclass as tbl, conname from pg_constraint
           where contype = 'u' and conrelid in ('events'::regclass, 'github_links'::regclass) loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;
alter table events add constraint events_project_id_key unique (project_id, id);
create index events_project on events (project_id, seq);
alter table github_links add constraint github_links_project_key unique (project_id, kind, repo, ref, intent_id);

alter table audit add column project_id integer default 1;
alter table audit alter column project_id drop default;
create index audit_project on audit (project_id, seq);

alter table agent_conversations add column project_id integer not null default 1 references projects(id);
alter table agent_conversations alter column project_id drop default;
`,
  },
  {
    version: 5,
    name: 'account_keys',
    // Each account's own key for a model provider, sealed with the server's AIGILE_SECRET_KEY
    // (server/core/secrets.ts). Only the sealed text and a hint of the last characters are kept.
    sql: `
create table account_keys (
  person_id integer not null references people(id),
  provider text not null,
  sealed text not null,
  hint text not null,
  updated_at timestamptz not null default now(),
  primary key (person_id, provider)
);
`,
  },
  {
    version: 6,
    name: 'project_secrets',
    // Each project's own integrations (GitHub token, Anthropic key), set by whoever administers the
    // project and sealed like account_keys, bound to the project and to the integration's name.
    sql: `
create table project_secrets (
  project_id integer not null references projects(id),
  name text not null,
  sealed text not null,
  hint text not null,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (project_id, name)
);
`,
  },
];

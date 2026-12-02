// The hub of this server, opened once at start-up from the environment. Nothing here is required:
// with no variable at all the hub starts on an embedded database and asks, on the first visit, for
// the account of whoever will administer it. Projects and people are registered in the interface.
//   DATABASE_URL           Postgres; without it, embedded Postgres (PGlite) in AIGILE_PGLITE_DIR
//   AIGILE_PGLITE_DIR      PGlite folder (default .data/pglite)
//   AIGILE_PUBLIC_URL      the address people use (https://hub.example.com): OAuth callbacks, MCP config
//   AIGILE_HUB_NAME        the name on the sign-in page (default Hub Aigile)
//   AIGILE_SIGNUP          invite (default): an account needs an invitation; open: anyone creates one
//   AIGILE_PROJECT_CREATION admin (default): only whoever administers the hub creates projects;
//                          anyone: every signed-in account creates its own (up to AIGILE_PROJECTS_PER_ACCOUNT, default 5)
//   AIGILE_ALLOWED_DOMAINS e-mail domains whose Google accounts may sign up without an invitation
//   AIGILE_SETUP_TOKEN     when set, creating the first (administrator) account asks for it
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET             Google OAuth client, for "Entrar com Google"
//   NUXT_GITHUB_CLIENT_ID, NUXT_GITHUB_CLIENT_SECRET   GitHub OAuth app, for "Entrar com GitHub"
//   GITHUB_TOKEN           read access to the repositories, for projects that did not set their own
//   GITHUB_WEBHOOK_SECRET  secret of the hub-wide webhook address (each project also has its own)
//   AIGILE_ALLOWED_ORIGINS browser origins allowed besides the hub's own
//   AIGILE_PLAYBOOKS       playbooks folder (default ../kit/hub/playbooks)
//   AIGILE_HARNESS_TEMPLATE first harness of a new project (default ../kit/hub/data/harness.md)
//   AIGILE_CONFIG          optional hub.config.json: when the file exists, the hub's first project
//                          follows it (name, repositories, people) at every start
//   AIGILE_SEED            a hub in files to import into the first project while it is empty (for
//                          the demo: ../kit/hub/demo/seed); its people are added when nobody is there
//   AIGILE_NOW             the hub's clock starts at this instant and runs from there (demo, tests)
//   AIGILE_DEV_LOGIN=1     sign in by choosing a name, only from this machine (development)
//   AIGILE_DEMO_LOGIN=1    sign in by choosing a name from anywhere: only for a public demo hub with
//                          seeded, throwaway data (it does not turn on the local Claude Code agent)
//   AIGILE_SECRET_KEY      master key (32+ characters) that seals the keys people and projects store
//   AIGILE_S3_ENDPOINT, AIGILE_S3_BUCKET, AIGILE_S3_ACCESS_KEY, AIGILE_S3_SECRET_KEY, AIGILE_S3_REGION
//                          where attached files go (MinIO in docker-compose.yml, or any S3 service);
//                          without them, a folder (AIGILE_FILES_DIR, default .data/files)
//   AIGILE_FILE_MAX_MB     largest attached file, in megabytes (default 25)
//   ANTHROPIC_API_KEY, AIGILE_AGENT_*  server-wide providers of the chat agent (server/core/agent);
//                          an open hub leaves them unset and each project sets its own key
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { H3Event } from 'h3';
import { loadConfig } from 'aigile-kit/hub/lib/config.mjs';
import { createGitHub } from 'aigile-kit/hub/lib/github.mjs';
import { loadPlaybooks } from 'aigile-kit/hub/lib/playbooks.mjs';
import { AuthError, hasAdmin, setClock, membersOf, syncPeople, updateAccount, type PersonConfig, type Project, type Signup } from '../core/auth.ts';
import { openDatabase, type Database } from '../core/db.ts';
import { Hub, writeAudit, type AuditEntry, type HubProject } from '../core/hub.ts';
import { createStorage, type FileStorage } from '../core/files.ts';
import { createProject, firstProject, updateProject } from '../core/projects.ts';
import { importFolder } from '../core/seed.ts';
import type { ProjectIntegrations } from '../core/integrations.ts';

export interface HubRuntime {
  database: Database;
  /** Where the content of attached files is kept. */
  files: FileStorage;
  now: () => Date;
  /** The harness a new project starts with. */
  harnessTemplate: string;
  /** The hub of one project (cheap: built per request), with the project's own GitHub token if it has one. */
  hubFor(project: HubProject, integrations?: ProjectIntegrations): Hub;
  /** A line of the audit that belongs to no project (sign-ins, accounts, projects), or to the one given. */
  audit(entry: AuditEntry): Promise<void>;
  env: {
    name: string;
    publicUrl: string;
    signup: Signup;
    projectCreation: 'admin' | 'anyone';
    projectsPerAccount: number;
    allowedDomains: string[];
    setupToken: string;
    devLogin: boolean;
    demoLogin: boolean;
    githubLogin: boolean;
    githubClientId: string;
    githubClientSecret: string;
    googleLogin: boolean;
    googleClientId: string;
    googleClientSecret: string;
    webhookSecret: string;
    allowedOrigins: string[];
    seeded: boolean;
  };
}

let opening: Promise<HubRuntime> | undefined;

export function useHub(): Promise<HubRuntime> {
  opening ??= openHub().catch((err) => {
    opening = undefined;
    throw err;
  });
  return opening;
}

const list = (value: string | undefined) => (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);

async function openHub(): Promise<HubRuntime> {
  const env = process.env;
  const fromCwd = (p: string) => resolve(process.cwd(), p);
  const database = await openDatabase({ url: env.DATABASE_URL, dataDir: env.AIGILE_PGLITE_DIR ?? fromCwd('.data/pglite') });
  const db = database.db;

  // Optional: a configuration file and a folder to import describe the hub's first project.
  const configPath = env.AIGILE_CONFIG ? fromCwd(env.AIGILE_CONFIG) : fromCwd('hub.config.json');
  const hasConfig = existsSync(configPath);
  let seeded = false;
  if (hasConfig || env.AIGILE_SEED) {
    const raw = loadConfig(hasConfig ? configPath : undefined) as { name: string; repositories: HubProject['repositories']; people: PersonConfig[] };
    let project = await firstProject(db);
    if (!project) project = await createProject(db, { name: raw.name, repositories: raw.repositories, createdBy: 'configuração' });
    else if (hasConfig) project = await updateProject(db, project.id, { name: raw.name, repositories: raw.repositories });
    let seedPeople: PersonConfig[] = [];
    if (env.AIGILE_SEED) {
      const result = await importFolder(db, fromCwd(env.AIGILE_SEED), { projectId: project.id });
      seeded = result.imported;
      seedPeople = result.people;
      if (result.imported) console.info(`[hub] importados ${result.intents} intenções e ${result.events} registros de ${env.AIGILE_SEED}`);
    }
    if (raw.people.length) await syncPeople(db, project.id, raw.people);
    else if (seedPeople.length && !(await membersOf(db, project.id)).length) await syncPeople(db, project.id, seedPeople);
    // A hub described by files has no sign-up: the first person of the team listed administers it.
    if (!(await hasAdmin(db))) {
      const members = (await membersOf(db, project.id)).filter((m) => m.active && m.role === 'team');
      const listed = raw.people.find((p) => p.role === 'team')?.name;
      const first = members.find((m) => m.name === listed) ?? members[0];
      if (first) await updateAccount(db, first.id, { isAdmin: true });
    }
  }

  const start = env.AIGILE_NOW ? Date.parse(env.AIGILE_NOW) : NaN;
  const bootedAt = Date.now();
  const now = Number.isNaN(start) ? () => new Date() : () => new Date(start + (Date.now() - bootedAt));
  setClock(now);
  const templatePath = fromCwd(env.AIGILE_HARNESS_TEMPLATE ?? '../kit/hub/data/harness.md');
  const harnessTemplate = existsSync(templatePath) ? readFileSync(templatePath, 'utf8') : '';

  const playbooks = loadPlaybooks(env.AIGILE_PLAYBOOKS ? fromCwd(env.AIGILE_PLAYBOOKS) : fromCwd('../kit/hub/playbooks'));
  const makeGitHub = createGitHub as (o: { token?: string }) => unknown;
  const github = makeGitHub({ token: env.GITHUB_TOKEN });
  return {
    database,
    files: createStorage(env),
    now,
    harnessTemplate,
    hubFor: (project, integrations) => new Hub({
      database, project: { id: project.id, name: project.name, repositories: project.repositories }, playbooks, now,
      github: integrations?.github_token ? makeGitHub({ token: integrations.github_token }) : github,
    }),
    audit: (entry) => writeAudit(db, entry, now()),
    env: {
      name: env.AIGILE_HUB_NAME?.trim() || 'Hub Aigile',
      publicUrl: (env.AIGILE_PUBLIC_URL ?? '').trim().replace(/\/+$/, ''),
      signup: env.AIGILE_SIGNUP === 'open' ? 'open' : 'invite',
      projectCreation: env.AIGILE_PROJECT_CREATION === 'anyone' ? 'anyone' : 'admin',
      projectsPerAccount: Math.max(1, Number(env.AIGILE_PROJECTS_PER_ACCOUNT) || 5),
      allowedDomains: list(env.AIGILE_ALLOWED_DOMAINS).map((d) => d.toLowerCase().replace(/^@/, '')),
      setupToken: env.AIGILE_SETUP_TOKEN ?? '',
      devLogin: env.AIGILE_DEV_LOGIN === '1',
      demoLogin: env.AIGILE_DEMO_LOGIN === '1',
      githubLogin: Boolean(env.NUXT_GITHUB_CLIENT_ID && env.NUXT_GITHUB_CLIENT_SECRET),
      githubClientId: env.NUXT_GITHUB_CLIENT_ID ?? '',
      githubClientSecret: env.NUXT_GITHUB_CLIENT_SECRET ?? '',
      googleLogin: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
      googleClientId: env.GOOGLE_CLIENT_ID ?? '',
      googleClientSecret: env.GOOGLE_CLIENT_SECRET ?? '',
      webhookSecret: env.GITHUB_WEBHOOK_SECRET ?? '',
      allowedOrigins: list(env.AIGILE_ALLOWED_ORIGINS),
      seeded,
    },
  };
}

/** The address people use to reach the hub: the configured one, or the one this request came to. */
export async function publicUrl(event: H3Event) {
  const { env } = await useHub();
  return env.publicUrl || getRequestURL(event, { xForwardedHost: true, xForwardedProto: true }).origin;
}

/** An event handler whose refusals (AuthError) reach the page with their status and message. */
export function hubHandler<T>(fn: (event: H3Event) => T | Promise<T>) {
  return defineEventHandler(async (event) => {
    try {
      return await fn(event);
    } catch (err) {
      if (err instanceof AuthError) throw createError({ statusCode: err.status, statusMessage: err.message });
      throw err;
    }
  });
}

export type { Project };

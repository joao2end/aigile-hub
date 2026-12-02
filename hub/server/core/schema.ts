// Tables of the hub (Drizzle). The SQL that creates them, with the triggers that keep the log and
// the audit append-only, is in migrations.ts; keep both in step.
import { bigserial, boolean, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, unique } from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'string' });

/** An account of the hub. What the person may do is in memberships, one per project. */
export const people = pgTable('people', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // how the person appears in every record; never changes
  email: text('email'),
  passwordHash: text('password_hash'),
  googleSub: text('google_sub').unique(),
  githubLogin: text('github_login').unique(),
  isAdmin: boolean('is_admin').notNull().default(false), // creates projects and manages accounts
  active: boolean('active').notNull().default(true),
  createdAt: at('created_at').notNull().defaultNow(),
});

export interface Repository { id: string; github: string; branch?: string }

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  repositories: jsonb('repositories').$type<Repository[]>().notNull().default([]),
  webhookSecret: text('webhook_secret').notNull(),
  createdBy: text('created_by'),
  createdAt: at('created_at').notNull().defaultNow(),
  archivedAt: at('archived_at'),
});

export const memberships = pgTable('memberships', {
  projectId: integer('project_id').notNull().references(() => projects.id),
  personId: integer('person_id').notNull().references(() => people.id),
  role: text('role', { enum: ['team', 'client'] }).notNull(),
  function: text('function'), // what the person does: Dono da intenção, Construtor, Guardião do harness, Cliente
  manager: boolean('manager').notNull().default(false), // edits the project and its people
  active: boolean('active').notNull().default(true),
  createdAt: at('created_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.projectId, t.personId] })]);

/** One-time links: an invitation to a project, or a new password for an account. */
export const invites = pgTable('invites', {
  id: serial('id').primaryKey(),
  tokenSha256: text('token_sha256').notNull().unique(),
  kind: text('kind', { enum: ['invite', 'reset'] }).notNull(),
  projectId: integer('project_id').references(() => projects.id),
  personId: integer('person_id').references(() => people.id),
  email: text('email'),
  role: text('role', { enum: ['team', 'client'] }),
  function: text('function'),
  manager: boolean('manager').notNull().default(false),
  createdBy: text('created_by').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  expiresAt: at('expires_at').notNull(),
  usedAt: at('used_at'),
  usedBy: integer('used_by').references(() => people.id),
});

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(), // SHA-256 of the cookie value
  personId: integer('person_id').notNull().references(() => people.id),
  createdAt: at('created_at').notNull().defaultNow(),
  expiresAt: at('expires_at').notNull(),
  revokedAt: at('revoked_at'),
  userAgent: text('user_agent'),
  via: text('via').notNull(),
});

/** A token connects one AI assistant to one project, in the person's name. */
export const apiTokens = pgTable('api_tokens', {
  id: serial('id').primaryKey(),
  personId: integer('person_id').notNull().references(() => people.id),
  projectId: integer('project_id').notNull().references(() => projects.id),
  label: text('label').notNull(),
  tokenSha256: text('token_sha256').notNull().unique(),
  prefix: text('prefix').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  lastUsedAt: at('last_used_at'),
  revokedAt: at('revoked_at'),
});

export const intents = pgTable('intents', {
  projectId: integer('project_id').notNull().references(() => projects.id),
  id: text('id').notNull(),
  data: jsonb('data').notNull(),
  version: integer('version').notNull(),
  updatedAt: at('updated_at').notNull(),
}, (t) => [primaryKey({ columns: [t.projectId, t.id] })]);

export const intentVersions = pgTable('intent_versions', {
  projectId: integer('project_id').notNull().references(() => projects.id),
  intentId: text('intent_id').notNull(),
  version: integer('version').notNull(),
  data: jsonb('data').notNull(),
  savedBy: text('saved_by'),
  via: text('via').notNull(),
  at: at('at').notNull(),
}, (t) => [primaryKey({ columns: [t.projectId, t.intentId, t.version] })]);

export const queue = pgTable('queue', {
  projectId: integer('project_id').primaryKey().references(() => projects.id),
  ordered: jsonb('ordered').notNull(),
  unordered: jsonb('unordered').notNull(),
  updatedAt: at('updated_at').notNull(),
});

export const harnessVersions = pgTable('harness_versions', {
  version: serial('version').primaryKey(),
  projectId: integer('project_id').notNull().references(() => projects.id),
  text: text('text').notNull(),
  savedBy: text('saved_by'),
  via: text('via').notNull(),
  at: at('at').notNull(),
});

export const events = pgTable('events', {
  seq: bigserial('seq', { mode: 'number' }).primaryKey(),
  projectId: integer('project_id').notNull().references(() => projects.id),
  id: text('id').notNull(),
  at: at('at').notNull(),
  type: text('type').notNull(),
  by: text('by').notNull(),
  data: jsonb('data').notNull(),
}, (t) => [unique('events_project_id_key').on(t.projectId, t.id)]);

/** project_id is empty for what belongs to no project: sign-ins, accounts, the hub's own start. */
export const audit = pgTable('audit', {
  seq: bigserial('seq', { mode: 'number' }).primaryKey(),
  projectId: integer('project_id'),
  at: at('at').notNull().defaultNow(),
  person: text('person'),
  role: text('role'),
  via: text('via').notNull(),
  action: text('action').notNull(),
  args: jsonb('args'),
  ok: boolean('ok').notNull(),
  result: text('result'),
  durationMs: integer('duration_ms'),
});

export const githubDeliveries = pgTable('github_deliveries', {
  id: text('id').primaryKey(),
  event: text('event').notNull(),
  repo: text('repo'),
  receivedAt: at('received_at').notNull().defaultNow(),
  payload: jsonb('payload').notNull(),
});

export const githubLinks = pgTable('github_links', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').notNull().references(() => projects.id),
  intentId: text('intent_id').notNull(),
  repo: text('repo').notNull(),
  kind: text('kind', { enum: ['pr', 'commit', 'check'] }).notNull(),
  ref: text('ref').notNull(),
  sha: text('sha'),
  title: text('title'),
  url: text('url'),
  state: text('state'),
  author: text('author'),
  at: at('at').notNull(),
}, (t) => [unique('github_links_project_key').on(t.projectId, t.kind, t.repo, t.ref, t.intentId)]);

/** Conversations with the hub's chat agent; provider_state is the model's memory (restores after a restart). */
export const agentConversations = pgTable('agent_conversations', {
  id: text('id').primaryKey(),
  projectId: integer('project_id').notNull().references(() => projects.id),
  person: text('person').notNull(),
  provider: text('provider').notNull(),
  model: text('model').notNull(),
  title: text('title').notNull(),
  providerState: jsonb('provider_state').notNull().default({}),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
});

/** What was said and done in each conversation, as the chat shows it. Append-only. */
export const agentMessages = pgTable('agent_messages', {
  seq: bigserial('seq', { mode: 'number' }).primaryKey(),
  conversationId: text('conversation_id').notNull(),
  role: text('role', { enum: ['user', 'assistant'] }).notNull(),
  parts: jsonb('parts').notNull(),
  error: text('error'),
  stopped: boolean('stopped').notNull().default(false),
  at: at('at').notNull().defaultNow(),
});

/** Each account's own key for a model provider, sealed (server/core/secrets.ts). */
export const accountKeys = pgTable('account_keys', {
  personId: integer('person_id').notNull().references(() => people.id),
  provider: text('provider').notNull(),
  sealed: text('sealed').notNull(),
  hint: text('hint').notNull(),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.personId, t.provider] })]);

export const projectSecrets = pgTable('project_secrets', {
  projectId: integer('project_id').notNull().references(() => projects.id),
  name: text('name').notNull(),
  sealed: text('sealed').notNull(),
  hint: text('hint').notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: at('updated_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.projectId, t.name] })]);

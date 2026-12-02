// Who is calling. A person has one account in the hub and signs in with e-mail and password, with
// Google or with GitHub (or the development login). What the account may do is decided per
// project, by its membership there. AI assistants call /mcp with a token the person created for
// one project. The database keeps only hashes of passwords, sessions, tokens and one-time links.
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { and, asc, desc, eq, gt, isNull, sql, type SQL } from 'drizzle-orm';
import { slug } from 'aigile-kit/hub/lib/store.mjs';
import type { Db } from './db.ts';
import type { Caller, Role } from './hub.ts';
import * as t from './schema.ts';

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
export const newSecret = (prefix: string) => `${prefix}_${randomBytes(24).toString('base64url')}`;
export const SESSION_DAYS = 14;

// The hub's clock for sessions and one-time links. The runtime sets it to its own clock, so a hub
// started at a given instant (AIGILE_NOW, demos and simulations) dates them consistently.
let clock = () => new Date();
export function setClock(fn: () => Date) { clock = fn; }
const nowMs = () => clock().getTime();
const nowIso = () => clock().toISOString();
export const INVITE_DAYS = 7;
export const RESET_HOURS = 24;

/** A refusal the person should read: the message goes to the page as it is. */
export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type PersonRow = typeof t.people.$inferSelect;
export type Project = typeof t.projects.$inferSelect;
export type Invite = typeof t.invites.$inferSelect;

export interface Account { id: number; name: string; email: string | null; githubLogin: string | null; isAdmin: boolean; active: boolean; hasPassword: boolean; hasGoogle: boolean }
export interface Membership { project: Project; role: Role; function: string; manager: boolean }
/** An account inside one project: this is who the tools see. */
export interface Member extends Account, Membership { caller: Caller }

const asAccount = (p: PersonRow): Account => ({
  id: p.id, name: p.name, email: p.email, githubLogin: p.githubLogin, isAdmin: p.isAdmin, active: p.active,
  hasPassword: Boolean(p.passwordHash), hasGoogle: Boolean(p.googleSub),
});

/** The person's function as shown in the interface; without one, it follows the access role. */
export const functionOf = (p: { role: Role; function?: string | null }) => p.function?.trim() || (p.role === 'client' ? 'Cliente' : 'Construtor');
export const normalizeEmail = (email: unknown) => String(email ?? '').trim().toLowerCase();
const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200;

// ---------- passwords ----------

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const derive = (password: string, salt: Buffer, opts = SCRYPT) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password.normalize('NFKC'), salt, 64, opts, (err, key) => (err ? reject(err) : resolve(key))));

export function checkPassword(password: unknown): string {
  if (typeof password !== 'string' || password.length < 10) throw new AuthError(400, 'A senha precisa de pelo menos 10 caracteres.');
  if (password.length > 200) throw new AuthError(400, 'A senha passa de 200 caracteres.');
  return password;
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${(await derive(password, salt)).toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined) {
  const [kind, n, r, p, salt, hash] = String(stored ?? '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const given = await derive(password, Buffer.from(salt, 'base64url'), { ...SCRYPT, N: Number(n), r: Number(r), p: Number(p) }).catch(() => undefined);
  return Boolean(given) && given!.length === expected.length && timingSafeEqual(given!, expected);
}

/** Wrong passwords for one e-mail from one address: after 8 in 15 minutes, the hub stops checking for a while. */
const failures = new Map<string, { n: number; since: number }>();
const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 8;
/** Whatever the address (a header can lie about it), one e-mail takes at most this many wrong passwords. */
const MAX_FAILURES_ANYWHERE = 40;
export function throttled(key: string, max = MAX_FAILURES, now = Date.now()) {
  const f = failures.get(key);
  if (f && now - f.since > WINDOW_MS) failures.delete(key);
  return (failures.get(key)?.n ?? 0) >= max;
}
function failed(key: string, now = Date.now()) {
  const f = failures.get(key);
  failures.set(key, f && now - f.since <= WINDOW_MS ? { n: f.n + 1, since: f.since } : { n: 1, since: now });
  if (failures.size > 10_000) for (const [k, v] of failures) if (now - v.since > WINDOW_MS) failures.delete(k);
}

// ---------- accounts ----------

export async function hasAdmin(db: Db) {
  const [row] = await db.select({ id: t.people.id }).from(t.people).where(and(eq(t.people.isAdmin, true), eq(t.people.active, true))).limit(1);
  return Boolean(row);
}

const one = async (db: Db, where: SQL) => {
  const [p] = await db.select().from(t.people).where(where).limit(1);
  return p ? asAccount(p) : undefined;
};
export const accountById = (db: Db, id: number) => one(db, eq(t.people.id, id));
export const accountByEmail = (db: Db, email: string) => one(db, sql`lower(${t.people.email}) = ${normalizeEmail(email)}`);
export const accountByGithub = (db: Db, login: string) => one(db, eq(t.people.githubLogin, login.toLowerCase()));
export const accountByGoogle = (db: Db, sub: string) => one(db, eq(t.people.googleSub, sub));

/** Names identify people in every record, so two accounts never share one, whatever the accents or case. */
async function nameTaken(db: Db, name: string) {
  const wanted = slug(name);
  return (await db.select({ name: t.people.name }).from(t.people)).some((p) => slug(p.name) === wanted);
}

export async function accountByName(db: Db, name: string) {
  const wanted = slug(name);
  const row = (await db.select().from(t.people)).find((p) => slug(p.name) === wanted);
  return row ? asAccount(row) : undefined;
}

export function checkName(name: unknown): string {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length < 2 || clean.length > 60 || !slug(clean)) throw new AuthError(400, 'Informe o nome com que você aparece nos registros (de 2 a 60 caracteres).');
  if (/[<>]/.test(clean)) throw new AuthError(400, 'O nome não pode ter < ou >.');
  if (['cliente', 'time', 'importacao'].includes(slug(clean))) throw new AuthError(400, `"${clean}" é um nome reservado do hub. Escolha outro.`);
  return clean;
}

export async function createAccount(db: Db, a: { name: string; email?: string | null; password?: string; googleSub?: string; githubLogin?: string | null; isAdmin?: boolean }) {
  const name = checkName(a.name);
  const email = a.email ? normalizeEmail(a.email) : null;
  if (email && !validEmail(email)) throw new AuthError(400, 'E-mail inválido.');
  if (await nameTaken(db, name)) throw new AuthError(409, `Já existe alguém com o nome "${name}" neste hub. Use um nome que diferencie você, por exemplo com o sobrenome.`);
  if (email && await accountByEmail(db, email)) throw new AuthError(409, 'Já existe uma conta com este e-mail. Entre com ela.');
  const passwordHash = a.password ? await hashPassword(checkPassword(a.password)) : null;
  const [row] = await db.insert(t.people).values({ name, email, passwordHash, googleSub: a.googleSub ?? null, githubLogin: a.githubLogin?.toLowerCase() || null, isAdmin: a.isAdmin ?? false }).returning();
  return asAccount(row!);
}

/** The first account of a hub: it administers the hub. Only works while nobody does. */
export async function setupAdmin(db: Db, a: { name: string; email: string; password: string }) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(7310825)`);
    if (await hasAdmin(tx as unknown as Db)) throw new AuthError(409, 'Este hub já tem quem o administre. Entre com a sua conta.');
    if (!a.email) throw new AuthError(400, 'Informe o e-mail.');
    return createAccount(tx as unknown as Db, { ...a, password: checkPassword(a.password), isAdmin: true });
  });
}

export async function signInWithPassword(db: Db, email: string, password: string, from = '') {
  const key = `${normalizeEmail(email)}|${from}`;
  const anywhere = `${normalizeEmail(email)}|*`;
  if (throttled(key) || throttled(anywhere, MAX_FAILURES_ANYWHERE)) throw new AuthError(429, 'Muitas tentativas com a senha errada. Espere 15 minutos ou peça um link de nova senha a quem administra o hub.');
  const [row] = await db.select().from(t.people).where(sql`lower(${t.people.email}) = ${normalizeEmail(email)}`).limit(1);
  // An unknown e-mail costs the same time as a wrong password.
  const ok = await verifyPassword(String(password ?? ''), row?.passwordHash ?? 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$AA');
  if (!row || !ok || !row.active) {
    failed(key);
    failed(anywhere);
    throw new AuthError(401, 'E-mail ou senha incorretos.');
  }
  failures.delete(key);
  return asAccount(row);
}

export async function changePassword(db: Db, account: Account, current: string | undefined, next: string, keepSession?: string) {
  const [row] = await db.select().from(t.people).where(eq(t.people.id, account.id));
  if (row?.passwordHash && !(await verifyPassword(String(current ?? ''), row.passwordHash))) throw new AuthError(403, 'A senha atual não confere.');
  if (!row?.email) throw new AuthError(400, 'Esta conta não tem e-mail, então não entra com senha.');
  await db.update(t.people).set({ passwordHash: await hashPassword(checkPassword(next)) }).where(eq(t.people.id, account.id));
  await revokeSessionsOf(db, account.id, keepSession);
}

export async function updateAccount(db: Db, id: number, set: { active?: boolean; isAdmin?: boolean }) {
  const [row] = await db.update(t.people).set(set).where(eq(t.people.id, id)).returning();
  if (row && set.active === false) await revokeSessionsOf(db, id);
  return row ? asAccount(row) : undefined;
}

/** GitHub has just identified the signed-in person: from now on that GitHub login opens this account. */
export async function linkGithub(db: Db, account: Account, login: string) {
  const other = await accountByGithub(db, login);
  if (other && other.id !== account.id) throw new AuthError(409, 'Este login do GitHub já está ligado a outra pessoa do hub.');
  await db.update(t.people).set({ githubLogin: login.toLowerCase() }).where(eq(t.people.id, account.id));
}

export async function listAccounts(db: Db) {
  return (await db.select().from(t.people).orderBy(asc(t.people.name))).map((p) => ({ ...asAccount(p), createdAt: p.createdAt }));
}

// ---------- memberships ----------

export async function membershipsOf(db: Db, personId: number): Promise<Membership[]> {
  const rows = await db.select({ project: t.projects, m: t.memberships }).from(t.memberships)
    .innerJoin(t.projects, eq(t.projects.id, t.memberships.projectId))
    .where(and(eq(t.memberships.personId, personId), eq(t.memberships.active, true), isNull(t.projects.archivedAt)))
    .orderBy(asc(t.projects.name));
  return rows.map(({ project, m }) => ({ project, role: m.role, function: functionOf(m), manager: m.manager }));
}

export const asMember = (account: Account, m: Membership): Member => ({ ...account, ...m, caller: { name: account.name, role: m.role } });

/** The account inside one project (by slug), or inside its first project when none is asked for. */
export async function memberOf(db: Db, account: Account, projectSlug?: string) {
  const all = await membershipsOf(db, account.id);
  const found = projectSlug ? all.find((m) => m.project.slug === projectSlug) : all[0];
  return found ? asMember(account, found) : undefined;
}

export async function setMembership(db: Db, projectId: number, personId: number, m: { role: Role; function?: string | null; manager?: boolean; active?: boolean }) {
  const values = { projectId, personId, role: m.role, function: functionOf(m), manager: m.manager ?? false, active: m.active ?? true };
  await db.insert(t.memberships).values(values).onConflictDoUpdate({ target: [t.memberships.projectId, t.memberships.personId], set: values });
}

export async function membersOf(db: Db, projectId: number) {
  const rows = await db.select({ p: t.people, m: t.memberships }).from(t.memberships)
    .innerJoin(t.people, eq(t.people.id, t.memberships.personId))
    .where(eq(t.memberships.projectId, projectId)).orderBy(asc(t.people.name));
  return rows.map(({ p, m }) => ({ id: p.id, name: p.name, email: p.email, githubLogin: p.githubLogin, role: m.role, function: functionOf(m), manager: m.manager, active: m.active && p.active }));
}

export interface PersonConfig { name: string; role: Role; function?: string; github?: string }

/**
 * Makes one project's people match a list (the optional hub.config.json, the demo week, tests):
 * adds the missing accounts, updates the memberships and takes out of the project whoever is not
 * listed. History stays; the sessions and tokens of someone taken out stop reaching the project.
 */
export async function syncPeople(db: Db, projectId: number, people: PersonConfig[]) {
  const listed = new Set<number>();
  for (const p of people) {
    let account = await accountByName(db, p.name);
    if (!account) account = await createAccount(db, { name: p.name, githubLogin: p.github });
    else if (p.github && account.githubLogin !== p.github.toLowerCase()) await db.update(t.people).set({ githubLogin: p.github.toLowerCase() }).where(eq(t.people.id, account.id));
    if (!account.active) await db.update(t.people).set({ active: true }).where(eq(t.people.id, account.id));
    const [current] = await db.select().from(t.memberships).where(and(eq(t.memberships.projectId, projectId), eq(t.memberships.personId, account.id)));
    await setMembership(db, projectId, account.id, { role: p.role, function: p.function, manager: current?.manager ?? false });
    listed.add(account.id);
  }
  for (const m of await db.select().from(t.memberships).where(eq(t.memberships.projectId, projectId))) {
    if (!listed.has(m.personId) && m.active) await db.update(t.memberships).set({ active: false }).where(and(eq(t.memberships.projectId, projectId), eq(t.memberships.personId, m.personId)));
  }
}

// ---------- sessions ----------

export type SignInVia = 'password' | 'google' | 'github' | 'dev';

export async function createSession(db: Db, account: { id: number }, via: SignInVia, userAgent?: string) {
  const token = newSecret('sess');
  const expiresAt = new Date(nowMs() + SESSION_DAYS * 86_400_000).toISOString();
  await db.insert(t.sessions).values({ id: sha256(token), personId: account.id, expiresAt, userAgent: userAgent?.slice(0, 300) ?? null, via });
  return { token, expiresAt };
}

export async function accountBySession(db: Db, token: string | undefined) {
  if (!token) return undefined;
  const [row] = await db.select({ person: t.people }).from(t.sessions)
    .innerJoin(t.people, eq(t.people.id, t.sessions.personId))
    .where(and(eq(t.sessions.id, sha256(token)), isNull(t.sessions.revokedAt), gt(t.sessions.expiresAt, nowIso()), eq(t.people.active, true)));
  return row ? asAccount(row.person) : undefined;
}

export async function revokeSession(db: Db, token: string | undefined) {
  if (token) await db.update(t.sessions).set({ revokedAt: nowIso() }).where(eq(t.sessions.id, sha256(token)));
}

/** A new password or a deactivated account ends the other sessions of that account. */
export async function revokeSessionsOf(db: Db, personId: number, exceptToken?: string) {
  const keep = exceptToken ? sha256(exceptToken) : '';
  await db.update(t.sessions).set({ revokedAt: nowIso() })
    .where(and(eq(t.sessions.personId, personId), isNull(t.sessions.revokedAt), sql`${t.sessions.id} <> ${keep}`));
}

// ---------- AI tokens ----------

export async function createApiToken(db: Db, member: { id: number; project: { id: number } }, label: string) {
  const token = newSecret('aigile');
  const [row] = await db.insert(t.apiTokens).values({ personId: member.id, projectId: member.project.id, label: label.slice(0, 80) || 'assistente', tokenSha256: sha256(token), prefix: token.slice(0, 14) }).returning();
  return { token, id: row!.id, prefix: row!.prefix };
}

export async function listApiTokens(db: Db, member: { id: number; project: { id: number } }) {
  return db.select({ id: t.apiTokens.id, label: t.apiTokens.label, prefix: t.apiTokens.prefix, createdAt: t.apiTokens.createdAt, lastUsedAt: t.apiTokens.lastUsedAt, revokedAt: t.apiTokens.revokedAt })
    .from(t.apiTokens).where(and(eq(t.apiTokens.personId, member.id), eq(t.apiTokens.projectId, member.project.id))).orderBy(desc(t.apiTokens.id));
}

export async function revokeApiToken(db: Db, account: { id: number }, id: number) {
  const rows = await db.update(t.apiTokens).set({ revokedAt: nowIso() })
    .where(and(eq(t.apiTokens.id, id), eq(t.apiTokens.personId, account.id), isNull(t.apiTokens.revokedAt))).returning();
  return rows.length > 0;
}

/** The member a token stands for: the token's project, with the role the person has there today. */
export async function memberByApiToken(db: Db, token: string | undefined): Promise<Member | undefined> {
  if (!token) return undefined;
  const [row] = await db.select({ person: t.people, id: t.apiTokens.id, hash: t.apiTokens.tokenSha256, projectId: t.apiTokens.projectId }).from(t.apiTokens)
    .innerJoin(t.people, eq(t.people.id, t.apiTokens.personId))
    .where(and(eq(t.apiTokens.tokenSha256, sha256(token)), isNull(t.apiTokens.revokedAt), eq(t.people.active, true)));
  if (!row || !timingSafeEqual(Buffer.from(row.hash, 'hex'), Buffer.from(sha256(token), 'hex'))) return undefined;
  const membership = (await membershipsOf(db, row.person.id)).find((m) => m.project.id === row.projectId);
  if (!membership) return undefined;
  await db.update(t.apiTokens).set({ lastUsedAt: nowIso() }).where(eq(t.apiTokens.id, row.id));
  return asMember(asAccount(row.person), membership);
}

// ---------- one-time links: invitations and new passwords ----------

export async function createInvite(db: Db, i: { project: Project; email?: string; role: Role; function?: string; manager?: boolean; createdBy: string }) {
  const email = i.email ? normalizeEmail(i.email) : null;
  if (email && !validEmail(email)) throw new AuthError(400, 'E-mail inválido.');
  const token = newSecret('convite');
  const expiresAt = new Date(nowMs() + INVITE_DAYS * 86_400_000).toISOString();
  const [row] = await db.insert(t.invites).values({ tokenSha256: sha256(token), kind: 'invite', projectId: i.project.id, email, role: i.role, function: functionOf(i), manager: i.manager ?? false, createdBy: i.createdBy, expiresAt }).returning();
  return { token, id: row!.id, expiresAt };
}

export async function createReset(db: Db, personId: number, createdBy: string) {
  const token = newSecret('senha');
  const expiresAt = new Date(nowMs() + RESET_HOURS * 3_600_000).toISOString();
  await db.insert(t.invites).values({ tokenSha256: sha256(token), kind: 'reset', personId, createdBy, expiresAt });
  return { token, expiresAt };
}

/** A link that still works: right kind, not used, not expired. */
export async function linkByToken(db: Db, token: string | undefined, kind: 'invite' | 'reset') {
  if (!token) return undefined;
  const [row] = await db.select().from(t.invites)
    .where(and(eq(t.invites.tokenSha256, sha256(token)), eq(t.invites.kind, kind), isNull(t.invites.usedAt), gt(t.invites.expiresAt, nowIso())));
  return row;
}

export async function pendingInvites(db: Db, where: { projectId: number } | { email: string }) {
  const filter = 'email' in where ? sql`lower(${t.invites.email}) = ${normalizeEmail(where.email)}` : eq(t.invites.projectId, where.projectId);
  return db.select().from(t.invites).where(and(filter, eq(t.invites.kind, 'invite'), isNull(t.invites.usedAt), gt(t.invites.expiresAt, nowIso()))).orderBy(desc(t.invites.id));
}

/** Puts the account in the invitation's project and spends the invitation. */
export async function acceptInvite(db: Db, invite: Invite, account: Account) {
  if (invite.email && account.email && normalizeEmail(invite.email) !== normalizeEmail(account.email)) throw new AuthError(403, `Este convite é para ${invite.email}. Entre com essa conta.`);
  if (!invite.projectId || !invite.role) throw new AuthError(400, 'Convite sem projeto.');
  const used = await db.update(t.invites).set({ usedAt: nowIso(), usedBy: account.id }).where(and(eq(t.invites.id, invite.id), isNull(t.invites.usedAt))).returning();
  if (!used.length) throw new AuthError(410, 'Este convite já foi usado.');
  const [current] = await db.select().from(t.memberships).where(and(eq(t.memberships.projectId, invite.projectId), eq(t.memberships.personId, account.id)));
  await setMembership(db, invite.projectId, account.id, { role: invite.role, function: invite.function, manager: invite.manager || (current?.manager ?? false) });
}

export async function revokeInvite(db: Db, projectId: number, id: number) {
  const rows = await db.update(t.invites).set({ usedAt: nowIso() })
    .where(and(eq(t.invites.id, id), eq(t.invites.projectId, projectId), isNull(t.invites.usedAt))).returning();
  return rows.length > 0;
}

export async function resetPassword(db: Db, token: string, password: string) {
  const link = await linkByToken(db, token, 'reset');
  if (!link?.personId) throw new AuthError(410, 'Este link de nova senha não vale mais. Peça outro a quem administra o hub.');
  const account = await accountById(db, link.personId);
  if (!account?.active || !account.email) throw new AuthError(403, 'Esta conta não pode receber uma senha.');
  const hash = await hashPassword(checkPassword(password));
  await db.update(t.invites).set({ usedAt: nowIso(), usedBy: account.id }).where(eq(t.invites.id, link.id));
  await db.update(t.people).set({ passwordHash: hash }).where(eq(t.people.id, account.id));
  await revokeSessionsOf(db, account.id);
  return account;
}

/** Who may create an account: 'invite' (the default) needs an invitation; 'open' lets anyone in, with no project. */
export type Signup = 'invite' | 'open';

export async function register(db: Db, a: { name: string; email: string; password: string; inviteToken?: string }, opts: { signup: Signup }) {
  const invite = await linkByToken(db, a.inviteToken, 'invite');
  if (a.inviteToken && !invite) throw new AuthError(410, 'Este convite não vale mais: já foi usado ou passou do prazo. Peça outro a quem administra o projeto.');
  if (!invite && opts.signup !== 'open') throw new AuthError(403, 'Este hub só cria conta por convite. Peça o link a quem administra o projeto.');
  if (!a.email) throw new AuthError(400, 'Informe o e-mail.');
  if (invite?.email && normalizeEmail(invite.email) !== normalizeEmail(a.email)) throw new AuthError(403, `Este convite é para ${invite.email}.`);
  const account = await createAccount(db, { name: a.name, email: a.email, password: checkPassword(a.password) });
  if (invite) await acceptInvite(db, invite, account);
  return account;
}

// ---------- Google (OpenID Connect) ----------

export interface GoogleProfile { sub: string; email: string; name: string; givenName: string }

/**
 * Reads the ID token Google's token endpoint returned and checks what it claims. The hub gets the
 * token straight from Google over TLS, with its client secret, so it checks the claims and not the
 * signature (https://developers.google.com/identity/openid-connect/openid-connect#obtainuserinfo).
 */
export function googleProfile(idToken: string | undefined, { clientId, nonce, now = Date.now() }: { clientId: string; nonce: string; now?: number }): GoogleProfile {
  let c: Record<string, any>;
  try {
    c = JSON.parse(Buffer.from(String(idToken).split('.')[1] ?? '', 'base64url').toString('utf8'));
  } catch {
    throw new AuthError(400, 'O Google não confirmou o login.');
  }
  const ok = ['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) && c.aud === clientId && Number(c.exp) * 1000 > now && c.nonce === nonce && c.sub && c.email;
  if (!ok) throw new AuthError(400, 'O Google não confirmou o login.');
  if (c.email_verified !== true && c.email_verified !== 'true') throw new AuthError(403, 'O Google ainda não verificou este e-mail.');
  return { sub: String(c.sub), email: normalizeEmail(c.email), name: String(c.name ?? ''), givenName: String(c.given_name ?? '') };
}

async function freeName(db: Db, candidates: string[]) {
  const usable = candidates.map((c) => c.replace(/\s+/g, ' ').trim()).filter((c) => c.length >= 2 && slug(c) && !['cliente', 'time', 'importacao'].includes(slug(c))).map((c) => c.slice(0, 56));
  for (const c of usable) if (!(await nameTaken(db, c))) return c;
  const base = usable.at(-1) ?? 'Pessoa';
  for (let n = 2; ; n++) if (!(await nameTaken(db, `${base} ${n}`))) return `${base} ${n}`;
}

/**
 * The account of someone Google has just identified. A new account is created when there is an
 * invitation (the link, or one addressed to this e-mail), when the e-mail's domain is one the hub
 * accepts, or when anyone may sign up. Google never takes over an account that has a password:
 * that account connects Google from its own page, signed in.
 */
export async function signInWithGoogle(db: Db, g: GoogleProfile, opts: { inviteToken?: string; signup: Signup; allowedDomains: string[]; linkTo?: Account }) {
  if (opts.linkTo) {
    const other = await accountByGoogle(db, g.sub);
    if (other && other.id !== opts.linkTo.id) throw new AuthError(409, 'Esta conta Google já está ligada a outra pessoa do hub.');
    await db.update(t.people).set({ googleSub: g.sub, ...(opts.linkTo.email ? {} : { email: g.email }) }).where(eq(t.people.id, opts.linkTo.id));
    return (await accountById(db, opts.linkTo.id))!;
  }
  const invite = await linkByToken(db, opts.inviteToken, 'invite');
  if (invite?.email && normalizeEmail(invite.email) !== g.email) throw new AuthError(403, `Este convite é para ${invite.email}. Entre com essa conta Google.`);
  let account = await accountByGoogle(db, g.sub);
  if (!account) {
    const existing = await accountByEmail(db, g.email);
    if (existing?.hasPassword) throw new AuthError(409, 'Já existe uma conta com este e-mail, criada com senha. Entre com a senha e conecte o Google na página Conta.');
    if (existing) {
      await db.update(t.people).set({ googleSub: g.sub }).where(eq(t.people.id, existing.id));
      account = { ...existing, hasGoogle: true };
    }
  }
  const addressed = await pendingInvites(db, { email: g.email });
  if (!account) {
    const allowed = Boolean(invite) || addressed.length > 0 || opts.signup === 'open' || opts.allowedDomains.includes(g.email.split('@')[1] ?? '');
    if (!allowed) throw new AuthError(403, 'Este hub só cria conta por convite. Peça o link a quem administra o projeto.');
    account = await createAccount(db, { name: await freeName(db, [g.givenName, g.name, g.email.split('@')[0]!]), email: g.email, googleSub: g.sub });
  }
  if (!account.active) throw new AuthError(403, 'Esta conta foi desativada. Fale com quem administra o hub.');
  // Google verified the e-mail, so invitations addressed to it are this person's.
  for (const i of [invite, ...addressed.filter((a) => a.id !== invite?.id)]) if (i) await acceptInvite(db, i, account);
  return account;
}

// ---------- GitHub webhook signature ----------

/** X-Hub-Signature-256 is "sha256=" + HMAC-SHA256 of the raw body with the webhook secret. */
export function validSignature(secret: string, body: string | Buffer, header: string | undefined) {
  if (!secret || !header?.startsWith('sha256=')) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

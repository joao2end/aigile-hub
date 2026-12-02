import type { H3Event } from 'h3';
import { accountBySession, createSession, memberOf, type Account, type Member, type Project, type SignInVia } from '../core/auth.ts';
import type { Hub } from '../core/hub.ts';
import { loadIntegrations, type ProjectIntegrations } from '../core/integrations.ts';
import { projectBySlug } from '../core/projects.ts';

export const SESSION_COOKIE = 'aigile_session';

/** The signed-in account of a request (session cookie), or undefined. */
export async function sessionAccount(event: H3Event): Promise<Account | undefined> {
  if (!('account' in event.context)) {
    const { database } = await useHub();
    event.context.account = await accountBySession(database.db, getCookie(event, SESSION_COOKIE));
  }
  return event.context.account as Account | undefined;
}

export async function requireAccount(event: H3Event) {
  const account = await sessionAccount(event);
  if (!account) throw createError({ statusCode: 401, statusMessage: 'Entre no hub para continuar.' });
  return account;
}

export async function requireAdmin(event: H3Event) {
  const account = await requireAccount(event);
  if (!account.isAdmin) throw createError({ statusCode: 403, statusMessage: 'Só quem administra o hub faz isso.' });
  return account;
}

/** Whoever may create a project: the hub's administrators, or every account when the hub allows it. */
export async function requireProjectCreator(event: H3Event) {
  const account = await requireAccount(event);
  const { env } = await useHub();
  if (!account.isAdmin && env.projectCreation !== 'anyone') throw createError({ statusCode: 403, statusMessage: 'Só quem administra o hub cria projetos.' });
  return account;
}

/** The project a request is about: the interface sends its slug in a header (a query on streams and links). */
export const requestedProject = (event: H3Event) =>
  String(getRequestHeader(event, 'x-aigile-project') ?? getQuery(event).project ?? '').trim() || undefined;

/** The account inside the requested project (or inside its first one when the request names none). */
export async function sessionMember(event: H3Event): Promise<Member | undefined> {
  const account = await sessionAccount(event);
  if (!account) return undefined;
  const { database } = await useHub();
  return memberOf(database.db, account, requestedProject(event));
}

export type PersonInProject = Member & { hub: Hub; integrations: ProjectIntegrations };

/** Who is asking, in which project, with the hub of that project. */
export async function requirePerson(event: H3Event): Promise<PersonInProject> {
  await requireAccount(event);
  const member = await sessionMember(event);
  if (!member) throw createError({ statusCode: 403, statusMessage: requestedProject(event) ? 'Você não participa deste projeto.' : 'Você ainda não participa de nenhum projeto.' });
  const { hubFor, database } = await useHub();
  const integrations = await loadIntegrations(database.db, member.project.id);
  return { ...member, integrations, hub: hubFor(member.project, integrations) };
}

export async function requireTeam(event: H3Event) {
  const person = await requirePerson(event);
  if (person.role !== 'team') throw createError({ statusCode: 403, statusMessage: 'Esta parte do hub é do time. O cliente usa o canal dele.' });
  return person;
}

/** Who may change a project and its people: its managers and whoever administers the hub. */
export async function requireManager(event: H3Event, slug: string): Promise<{ account: Account; project: Project }> {
  const account = await requireAccount(event);
  const { database } = await useHub();
  const project = await projectBySlug(database.db, slug);
  const member = project ? await memberOf(database.db, account, project.slug) : undefined;
  // Someone outside the project learns nothing about it, not even that it exists.
  if (!project || (!account.isAdmin && !member)) throw createError({ statusCode: 404, statusMessage: 'Projeto não encontrado.' });
  if (!account.isAdmin && !member?.manager) throw createError({ statusCode: 403, statusMessage: 'Só quem administra o projeto altera isto.' });
  return { account, project };
}

/** Signing in by choosing a name: the development login from this machine, or a public demo hub. */
export function nameLoginAllowed(event: H3Event, env: { devLogin: boolean; demoLogin: boolean }) {
  return env.demoLogin || (env.devLogin && isLocalRequest(event));
}

/** The development login works only when enabled and only from this machine. */
export function isLocalRequest(event: H3Event) {
  const host = (getRequestHost(event, { xForwardedHost: false }) ?? '').replace(/:\d+$/, '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return false;
  const ip = getRequestIP(event) ?? event.node.req.socket?.remoteAddress;
  // nuxt dev hands requests to a worker without the peer address; the dev server listens on loopback.
  if (!ip) return import.meta.dev;
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip);
}

export function setSessionCookie(event: H3Event, token: string, expiresAt: string) {
  setCookie(event, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: getRequestProtocol(event) === 'https',
    path: '/',
    expires: new Date(expiresAt),
  });
}

/** Starts the account's session on this browser and records the sign-in. */
export async function signIn(event: H3Event, account: Account, via: SignInVia) {
  const { database, audit } = await useHub();
  const session = await createSession(database.db, account, via, getRequestHeader(event, 'user-agent'));
  setSessionCookie(event, session.token, session.expiresAt);
  event.context.account = account;
  await audit({ caller: { name: account.name }, via: 'ui', action: `login:${via}`, ok: true });
  return account;
}

/** A short-lived cookie that carries one value across an OAuth round trip. */
export function setFlowCookie(event: H3Event, name: string, value: string) {
  setCookie(event, name, value, { httpOnly: true, sameSite: 'lax', secure: getRequestProtocol(event) === 'https', path: '/', maxAge: 600 });
}
export function takeFlowCookie(event: H3Event, name: string) {
  const value = getCookie(event, name);
  if (value !== undefined) deleteCookie(event, name, { path: '/' });
  return value;
}

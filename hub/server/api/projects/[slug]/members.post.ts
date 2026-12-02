// Brings someone into the project. An e-mail that already has an account enters at once; anyone
// else gets a one-time invitation link, which the manager sends by the channel the team already
// uses (the hub sends no e-mail). The link is shown once: the hub keeps only its hash.
import { accountByEmail, AuthError, createInvite, functionOf, INVITE_DAYS, setMembership } from '../../../core/auth.ts';
import type { Role } from '../../../core/hub.ts';

export default hubHandler(async (event) => {
  const { account, project } = await requireManager(event, getRouterParam(event, 'slug') ?? '');
  const { database, audit } = await useHub();
  const body = await readBody<{ email?: string; role?: string; function?: string; manager?: boolean }>(event);
  if (body?.role !== 'team' && body?.role !== 'client') throw new AuthError(400, 'Escolha o acesso: time ou cliente.');
  const role = body.role as Role;
  const manager = role === 'team' && body.manager === true;
  const fn = functionOf({ role, function: body.function });
  const email = String(body.email ?? '').trim();
  const existing = email ? await accountByEmail(database.db, email) : undefined;
  if (existing) {
    if (!existing.active) throw new AuthError(409, 'Esta conta está desativada no hub.');
    await setMembership(database.db, project.id, existing.id, { role, function: fn, manager });
    await audit({ caller: { name: account.name }, via: 'ui', action: 'project:member-add', args: { person: existing.name, role, function: fn, manager }, ok: true, projectId: project.id });
    return { added: existing.name };
  }
  const invite = await createInvite(database.db, { project, email: email || undefined, role, function: fn, manager, createdBy: account.name });
  await audit({ caller: { name: account.name }, via: 'ui', action: 'project:invite', args: { email: email || null, role, function: fn, manager }, ok: true, projectId: project.id });
  return { link: `${await publicUrl(event)}/entrar?convite=${invite.token}`, expiresAt: invite.expiresAt, days: INVITE_DAYS };
});

// Changes what someone is in the project (access, function, manager) or takes them out of it.
// Their history stays; out of the project, their sessions and tokens no longer reach it.
import { AuthError, membersOf, setMembership } from '../../../../core/auth.ts';

export default hubHandler(async (event) => {
  const { account, project } = await requireManager(event, getRouterParam(event, 'slug') ?? '');
  const { database, audit } = await useHub();
  const id = Number(getRouterParam(event, 'id'));
  const body = await readBody<{ role?: string; function?: string; manager?: boolean; active?: boolean }>(event);
  const members = await membersOf(database.db, project.id);
  const current = members.find((m) => m.id === id);
  if (!current) throw new AuthError(404, 'Esta pessoa não está no projeto.');
  const role = body?.role === 'team' || body?.role === 'client' ? body.role : current.role;
  const next = { role, function: body?.function ?? current.function, manager: role === 'team' && (body?.manager ?? current.manager), active: body?.active ?? current.active };
  const stillManaged = members.some((m) => m.active && (m.id === id ? next.active && next.manager : m.manager));
  if (!stillManaged && members.some((m) => m.active && m.manager)) throw new AuthError(409, 'O projeto precisa de pelo menos uma pessoa que o gerencie. Marque outra antes.');
  await setMembership(database.db, project.id, id, next);
  await audit({ caller: { name: account.name }, via: 'ui', action: next.active ? 'project:member-update' : 'project:member-remove', args: { person: current.name, ...next }, ok: true, projectId: project.id });
  return { ok: true };
});

// Changes a project: name, repositories, a new webhook secret, or archiving it (the data stays
// in the database; the project leaves every list and its tokens stop working).
import { updateProject } from '../../../core/projects.ts';

export default hubHandler(async (event) => {
  const { account, project } = await requireManager(event, getRouterParam(event, 'slug') ?? '');
  const { database, audit } = await useHub();
  const body = await readBody<{ name?: string; repositories?: unknown; rotateWebhookSecret?: boolean; archived?: boolean }>(event);
  if (body?.archived !== undefined && !account.isAdmin) throw createError({ statusCode: 403, statusMessage: 'Só quem administra o hub arquiva um projeto.' });
  const updated = await updateProject(database.db, project.id, { name: body?.name, repositories: body?.repositories, rotateWebhookSecret: body?.rotateWebhookSecret === true, archived: body?.archived });
  await audit({ caller: { name: account.name }, via: 'ui', action: 'project:update', args: { name: body?.name, repositories: body?.repositories, rotateWebhookSecret: body?.rotateWebhookSecret, archived: body?.archived }, ok: true, projectId: project.id });
  return { slug: updated.slug, name: updated.name, repositories: updated.repositories };
});

// A project's settings, for its managers: repositories, the webhook to create in each of them,
// the people and the invitations still open.
import { membersOf, pendingInvites } from '../../../core/auth.ts';

export default defineEventHandler(async (event) => {
  const { project } = await requireManager(event, getRouterParam(event, 'slug') ?? '');
  const { database, env } = await useHub();
  const invites = await pendingInvites(database.db, { projectId: project.id });
  return {
    slug: project.slug,
    name: project.name,
    repositories: project.repositories,
    webhook: { url: `${await publicUrl(event)}/api/github/webhook/${project.slug}`, secret: project.webhookSecret, events: ['pull_request', 'push', 'check_run', 'check_suite'] },
    githubToken: Boolean(process.env.GITHUB_TOKEN),
    members: await membersOf(database.db, project.id),
    invites: invites.map((i) => ({ id: i.id, email: i.email, role: i.role, function: i.function, manager: i.manager, createdBy: i.createdBy, expiresAt: i.expiresAt })),
    signup: env.signup,
  };
});

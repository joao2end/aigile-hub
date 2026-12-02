// A new project. Whoever administers the hub registers it and enters it as a manager of the team;
// the rest of the people come by invitation. It starts with the kit's harness template.
import { setMembership } from '../../core/auth.ts';
import { createProject } from '../../core/projects.ts';

export default hubHandler(async (event) => {
  const account = await requireAdmin(event);
  const { database, audit, harnessTemplate, now } = await useHub();
  const body = await readBody<{ name?: string; slug?: string; repositories?: unknown; function?: string }>(event);
  const project = await createProject(database.db, { name: String(body?.name ?? ''), slug: body?.slug || undefined, repositories: body?.repositories, createdBy: account.name, harness: harnessTemplate, at: now() });
  await setMembership(database.db, project.id, account.id, { role: 'team', function: body?.function || 'Dono da intenção', manager: true });
  await audit({ caller: { name: account.name, role: 'team' }, via: 'ui', action: 'project:create', args: { slug: project.slug, name: project.name }, ok: true, projectId: project.id });
  return { slug: project.slug, name: project.name };
});

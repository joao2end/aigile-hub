// A new project. Whoever administers the hub registers it (or any account, with
// AIGILE_PROJECT_CREATION=anyone) and enters it as a manager of the team; the rest of the people
// come by invitation. It starts with the kit's harness template.
import { setMembership } from '../../core/auth.ts';
import { createProject, listProjects } from '../../core/projects.ts';

export default hubHandler(async (event) => {
  const account = await requireProjectCreator(event);
  const { database, audit, harnessTemplate, now, env } = await useHub();
  if (!account.isAdmin) {
    const created = (await listProjects(database.db)).filter((p) => p.createdBy === account.name).length;
    if (created >= env.projectsPerAccount) throw createError({ statusCode: 403, statusMessage: `Cada conta cria até ${env.projectsPerAccount} projetos neste hub.` });
  }
  const body = await readBody<{ name?: string; slug?: string; repositories?: unknown; function?: string }>(event);
  const project = await createProject(database.db, { name: String(body?.name ?? ''), slug: body?.slug || undefined, repositories: body?.repositories, createdBy: account.name, harness: harnessTemplate, at: now() });
  await setMembership(database.db, project.id, account.id, { role: 'team', function: body?.function || 'Dono da intenção', manager: true });
  await audit({ caller: { name: account.name, role: 'team' }, via: 'ui', action: 'project:create', args: { slug: project.slug, name: project.name }, ok: true, projectId: project.id });
  return { slug: project.slug, name: project.name };
});

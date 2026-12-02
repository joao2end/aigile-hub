// The projects the signed-in account takes part in. Whoever administers the hub also sees the
// ones they are not in, to manage them (their content stays with the people of each project).
import { membershipsOf } from '../../core/auth.ts';
import { listProjects } from '../../core/projects.ts';

export default defineEventHandler(async (event) => {
  const account = await requireAccount(event);
  const { database, env } = await useHub();
  const mine = await membershipsOf(database.db, account.id);
  const rows = mine.map((m) => ({ slug: m.project.slug, name: m.project.name, repositories: m.project.repositories.length, member: true, role: m.role as string | null, function: m.function as string | null, manager: m.manager || account.isAdmin }));
  if (account.isAdmin) {
    for (const p of await listProjects(database.db)) {
      if (!rows.some((r) => r.slug === p.slug)) rows.push({ slug: p.slug, name: p.name, repositories: p.repositories.length, member: false, role: null, function: null, manager: true });
    }
  }
  return { projects: rows.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')), canCreate: account.isAdmin || env.projectCreation === 'anyone' };
});

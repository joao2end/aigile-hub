// Who is signed in, in which project, and how this hub lets people in. The page that asks is the
// sign-in page as often as any other, so this never fails for lack of a session.
import { hasAdmin, membershipsOf, membersOf } from '../core/auth.ts';
import { firstProject } from '../core/projects.ts';

export default defineEventHandler(async (event) => {
  const { env, database } = await useHub();
  const account = await sessionAccount(event);
  const memberships = account ? await membershipsOf(database.db, account.id) : [];
  const wanted = requestedProject(event);
  const current = memberships.find((m) => m.project.slug === wanted) ?? memberships[0];

  let devPeople: { name: string; role: string; function: string }[] = [];
  if (!account && nameLoginAllowed(event, env)) {
    const project = await firstProject(database.db);
    if (project) devPeople = (await membersOf(database.db, project.id)).filter((m) => m.active).map((m) => ({ name: m.name, role: m.role, function: m.function }));
  }
  return {
    hub: env.name,
    /**
     * Nobody administers this hub yet. A hub by invitation asks every visitor for that first account;
     * an open hub does not (each project has its own administrators), and whoever runs the server
     * claims it at /entrar?instalar with AIGILE_SETUP_TOKEN.
     */
    setup: account || (await hasAdmin(database.db)) ? false : env.signup === 'open' ? 'on-request' as const : true,
    setupToken: Boolean(env.setupToken),
    notice: takeFlowCookie(event, 'aigile_notice') ?? null,
    person: account ? {
      name: account.name, email: account.email, github: account.githubLogin, isAdmin: account.isAdmin,
      hasPassword: account.hasPassword, hasGoogle: account.hasGoogle,
      role: current?.role ?? null, function: current?.function ?? null, manager: current?.manager ?? false,
    } : null,
    project: current ? { slug: current.project.slug, name: current.project.name } : null,
    projects: memberships.map((m) => ({ slug: m.project.slug, name: m.project.name, role: m.role, function: m.function, manager: m.manager })),
    login: { google: env.googleLogin, github: env.githubLogin, signup: env.signup, dev: devPeople.length > 0, demo: env.demoLogin, devPeople },
  };
});

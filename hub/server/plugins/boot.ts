// Opens the database and applies the migrations when the server starts, so a broken configuration
// shows up at once and not on the first request.
import { hasAdmin } from '../core/auth.ts';
import { listProjects } from '../core/projects.ts';

export default defineNitroPlugin(async () => {
  try {
    const { database, env, files } = await useHub();
    const logins = ['senha', env.googleLogin && 'Google', env.githubLogin && 'GitHub', env.devLogin && 'desenvolvimento', env.demoLogin && 'demonstração pública'].filter(Boolean).join(', ');
    const projects = await listProjects(database.db);
    console.info(`[hub] ${env.name} · banco ${database.kind} · arquivos ${files.kind === 's3' ? 'S3/MinIO' : 'em pasta local'} · ${projects.length} projeto(s) · login: ${logins}`);
    if (!(await hasAdmin(database.db))) console.info('[hub] ainda sem administrador: abra o hub no navegador para criar a primeira conta.');
  } catch (err) {
    console.error(`[hub] não abriu: ${(err as Error).message}`);
  }
});

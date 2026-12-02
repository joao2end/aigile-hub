// A project's integrations, for its administrators: which are set (with a hint, never the value)
// and whether the server can keep them at all.
import { integrationHints } from '../../../core/integrations.ts';
import { personalKeysEnabled } from '../../../core/agent/keys.ts';

export default defineEventHandler(async (event) => {
  const { project } = await requireManager(event, getRouterParam(event, 'slug') ?? '');
  const { database } = await useHub();
  return { enabled: personalKeysEnabled(), set: await integrationHints(database.db, project.id), serverGithub: Boolean(process.env.GITHUB_TOKEN) };
});

// Sets or removes one of the project's integrations. The value is checked with the service, sealed
// and kept; the audit records who changed what, never the value.
import { checkIntegration, deleteIntegration, INTEGRATIONS, IntegrationError, saveIntegration, type IntegrationName } from '../../../core/integrations.ts';

export default defineEventHandler(async (event) => {
  const { account, project } = await requireManager(event, getRouterParam(event, 'slug') ?? '');
  const { database, audit } = await useHub();
  const body = await readBody<{ name?: string; value?: string | null }>(event);
  const name = body?.name as IntegrationName;
  if (!INTEGRATIONS.includes(name)) throw createError({ statusCode: 400, statusMessage: 'Integração desconhecida.' });

  if (body?.value === null || body?.value === '') {
    await deleteIntegration(database.db, project.id, name);
    await audit({ caller: { name: account.name, role: 'team' }, via: 'ui', action: 'project:integration', args: { name, removed: true }, ok: true, projectId: project.id });
    return { hint: null };
  }
  let value: string;
  try {
    value = checkIntegration(name, body?.value);
  } catch (err) {
    throw createError({ statusCode: 400, statusMessage: (err as Error).message });
  }
  if (name === 'anthropic_api_key') await verifyAnthropicKey(value);
  else await verifyGitHubToken(value);
  try {
    const hint = await saveIntegration(database.db, project.id, name, value, account.name);
    await audit({ caller: { name: account.name, role: 'team' }, via: 'ui', action: 'project:integration', args: { name, saved: true }, ok: true, projectId: project.id });
    return { hint };
  } catch (err) {
    if (err instanceof IntegrationError) throw createError({ statusCode: 400, statusMessage: err.message });
    throw err;
  }
});

// GitHub webhooks (content type application/json, events pull_request, push, check_run,
// check_suite). Every delivery must carry a valid X-Hub-Signature-256. Each project has its own
// address and secret (/api/github/webhook/<project>), shown in the project's settings; the address
// without a project uses GITHUB_WEBHOOK_SECRET and reaches every project that lists the repository.
import type { H3Event } from 'h3';
import { validSignature } from '../core/auth.ts';
import { publish } from '../core/bus.ts';
import { receiveDelivery } from '../core/github-webhook.ts';
import { writeAudit } from '../core/hub.ts';
import { listProjects, projectBySlug } from '../core/projects.ts';

export async function handleWebhook(event: H3Event, slug?: string) {
  const { env, database, now } = await useHub();
  const project = slug ? await projectBySlug(database.db, slug) : undefined;
  if (slug && !project) throw createError({ statusCode: 404, statusMessage: 'Projeto não encontrado.' });
  const secret = project ? project.webhookSecret : env.webhookSecret;
  if (!secret) throw createError({ statusCode: 503, statusMessage: 'Webhook sem segredo configurado (GITHUB_WEBHOOK_SECRET). Use o endereço do projeto, que tem o próprio segredo.' });
  const audit = (entry: Parameters<typeof writeAudit>[1]) => writeAudit(database.db, { projectId: project?.id, ...entry }, now());
  const raw = (await readRawBody(event, false)) ?? Buffer.alloc(0);
  const signature = getRequestHeader(event, 'x-hub-signature-256');
  const name = getRequestHeader(event, 'x-github-event') ?? '';
  const delivery = getRequestHeader(event, 'x-github-delivery') ?? '';
  if (!validSignature(secret, raw, signature)) {
    await audit({ via: 'webhook', action: `github:${name || 'desconhecido'}`, args: { delivery }, ok: false, result: 'assinatura inválida' });
    throw createError({ statusCode: 401, statusMessage: 'Assinatura inválida.' });
  }
  if (!delivery || !name) throw createError({ statusCode: 400, statusMessage: 'Faltam X-GitHub-Event ou X-GitHub-Delivery.' });
  let payload: any;
  try {
    payload = JSON.parse(raw.toString('utf8'));
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Corpo não é JSON.' });
  }
  const projects = project ? [project] : await listProjects(database.db);
  const { projects: touched = [], ...result } = await receiveDelivery(database.db, { id: delivery, event: name, payload, projects });
  const sender = payload?.sender?.login ? `github:${payload.sender.login}` : undefined;
  const line = { caller: { name: sender }, via: 'webhook' as const, action: `github:${name}`, args: { delivery, repo: payload?.repository?.full_name, action: payload?.action }, ok: true, result: `${result.status}${result.reason ? `: ${result.reason}` : ''} · ${result.links} vínculo(s)` };
  if (touched.length) for (const id of touched) await audit({ ...line, projectId: id });
  else await audit(line);
  for (const id of touched) publish({ type: 'changed', project: id, at: now().toISOString(), by: sender, via: 'webhook', action: `github:${name}`, summary: `${payload?.repository?.full_name ?? ''}: ${result.links} vínculo(s) com intenções` });
  return result;
}

// One intent with every saved version (who saved, when, through what), its GitHub links and its
// interface specs (Figma frames and prototypes).
import { and, asc, eq } from 'drizzle-orm';
import { designsOf, embedUrl } from 'aigile-kit/hub/lib/design.mjs';
import * as t from '../../core/schema.ts';

export default defineEventHandler(async (event) => {
  const person = await requireTeam(event);
  const id = String(getRouterParam(event, 'id') ?? '').toUpperCase();
  const { database } = await useHub();
  const store = await person.hub.snapshot();
  const intent = store.intents().find((i) => i.id === id);
  if (!intent) throw createError({ statusCode: 404, statusMessage: `Intenção não encontrada: ${id}` });
  const project = person.project.id;
  const versions = await database.db.select().from(t.intentVersions).where(and(eq(t.intentVersions.projectId, project), eq(t.intentVersions.intentId, id))).orderBy(asc(t.intentVersions.version));
  const links = await database.db.select().from(t.githubLinks).where(and(eq(t.githubLinks.projectId, project), eq(t.githubLinks.intentId, id)));
  const events = store.events().filter((e) => e.intent === id || e.question && store.events({ type: 'question' }).some((q) => q.id === e.question && q.intent === id));
  const designs = designsOf(store, id).map((d: any) => ({ ...d, embed: embedUrl(d) }));
  return { intent, versions, links, events, designs, queuePosition: store.queue().ordered.indexOf(id) };
});

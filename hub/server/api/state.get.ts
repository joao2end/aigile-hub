// Everything the team's pages show about the open project, read in one go. The interface only
// reads here; to act it calls the same tools an AI assistant would (POST /api/call). Meeting
// transcripts stay on the server: the page gets their size and asks for the text of one meeting
// when someone opens it (GET /api/meetings/:id).
import { eq, sql } from 'drizzle-orm';
import { forecast, weekMetrics, whenReady } from 'aigile-kit/hub/tools/flow-metrics.mjs';
import { functionOf } from '../core/auth.ts';
import { rowsOf } from '../core/db.ts';
import * as t from '../core/schema.ts';

export default defineEventHandler(async (event) => {
  const person = await requireTeam(event);
  const { database } = await useHub();
  const { hub, project } = person;
  const store = await hub.snapshot();
  const intents = store.intents();
  const rows = weekMetrics(intents);
  const versions = rowsOf<{ intent_id: string; n: number }>(await database.db.execute(sql`select intent_id, count(*)::int as n from intent_versions where project_id = ${project.id} group by intent_id`));
  const links = await database.db.select().from(t.githubLinks).where(eq(t.githubLinks.projectId, project.id));
  const people = await hub.people();
  return {
    name: project.name,
    slug: project.slug,
    today: store.today(),
    now: store.now().toISOString(),
    queue: store.queue(),
    intents,
    events: store.events().map(({ transcript, key: _key, ...e }) => (typeof transcript === 'string' ? { ...e, transcript_chars: transcript.length } : e)),
    openQuestions: store.openQuestions(),
    harness: store.harness(),
    people: people.filter((p) => p.active).map((p) => ({ name: p.name, role: p.role, function: functionOf(p), github: p.githubLogin })),
    repositories: project.repositories,
    metrics: { weeks: rows, forecast: forecast(rows, 4, store.today()), whenReady: whenReady(intents, store.queue().ordered, store.today()) },
    versions: Object.fromEntries(versions.map((v) => [v.intent_id, v.n])),
    links,
  };
});

// What a client sees: their own requests, the questions addressed to the client and what they did
// through the channel, and the files attached to those requests. Never the team's internal history.
import { isClient } from 'aigile-kit/hub/lib/config.mjs';
import { filesOf, takesFiles } from 'aigile-kit/hub/lib/files.mjs';
import { confirmationOf, listItems, samePerson, slug } from 'aigile-kit/hub/lib/store.mjs';

const VISIBLE_SECTIONS = ['Problema', 'Exemplos de aceite', 'Fora do escopo', 'Como ver'];

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  if (person.role !== 'client') throw createError({ statusCode: 403, statusMessage: 'Esta página é do cliente.' });
  const { hub } = person;
  const store = await hub.snapshot();
  const ctx = await hub.context();
  const mine = store.intents().filter((i) => samePerson(i.requested_by, person.name) && i.status !== 'dropped');
  const forClient = (to: unknown) => slug(to) === 'cliente' || isClient(ctx.config, to) && samePerson(to, person.name);
  const confirmed = store.clientConfirmations();
  // What the client still owes on a draft: 'confirm' (examples to check), 'confirmed' (current
  // examples confirmed), 'preparing' (the team has not written two examples yet).
  const draftState = (i: (typeof mine)[number]) => {
    if (i.status !== 'draft') return undefined;
    const c = confirmationOf(confirmed, i);
    if (c?.ok && !c.stale) return 'confirmed';
    return listItems(i.sections['Exemplos de aceite']).length >= 2 ? 'confirm' : 'preparing';
  };
  return {
    name: person.name,
    today: store.today(),
    intents: mine.map((i) => ({
      id: i.id, title: i.title, status: i.status, approved: Boolean(i.approved_by), created: i.created, accepted: i.accepted,
      draft: draftState(i), confirmedBefore: i.status === 'draft' && Boolean(confirmationOf(confirmed, i)?.ok && confirmationOf(confirmed, i)?.stale),
      files: filesOf(store, { intent: i.id }).map((f: any) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, by: f.by, at: f.at })),
      takesFiles: takesFiles(i),
      sections: Object.fromEntries(VISIBLE_SECTIONS.filter((s) => i.sections[s]).map((s) => [s, i.sections[s]])),
    })),
    questions: store.openQuestions().filter((q) => forClient(q.to)).map((q) => ({ id: q.id, question: q.question, options: q.options, intent: q.intent, at: q.at })),
    history: store.events().filter((e) => e.channel === 'client' && samePerson(e.by, person.name)).slice(-30).reverse(),
  };
});

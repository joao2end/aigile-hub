// Meetings outside the rites: an in-person or online conversation about the project that is not
// the check-in, the client conversation or the harness review. A meeting feeds the team's memory
// with what was discussed and with its outputs: decisions, questions, pending actions and draft
// intents. Everything lives in the log as append-only events:
//   meeting       the record: title, day, kind, participants, summary and, when there is one,
//                 the transcript (the text a recorder produced) and where it came from
//   decision, question, intent_created   the usual events, with `meeting: M-00n`
//   action        a pending action with an owner, and action_done when someone closes it
//
// Rules (recorded in the kit README and enforced by record_meeting):
// - a decision's author is a person who was in the meeting, never the AI that read the transcript;
// - when a transcript is given, every decision carries the excerpt where it was taken, and an
//   excerpt that is not in the transcript is refused, so nothing is recorded that was not said;
// - intents born in a meeting are drafts like any other: rule 9.1 still applies.
import { samePerson } from './store.mjs';

export const MEETING_KINDS = { in_person: 'presencial', online: 'online' };
export const TRANSCRIPT_LIMIT = 300_000;

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** True when the excerpt is in the transcript, ignoring case, accents, punctuation and line breaks. */
export const quoted = (transcript, quote) => fold(quote).length >= 12 && fold(transcript).includes(fold(quote));

export const meetings = (store) => store.events({ type: 'meeting' });

export const nextMeetingId = (store) => `M-${String(meetings(store).length + 1).padStart(3, '0')}`;

export function meetingById(store, id) {
  const found = meetings(store).find((m) => m.meeting.toLowerCase() === String(id).trim().toLowerCase());
  if (!found) throw new Error(`Reunião não encontrada: ${id}`);
  return found;
}

/** Every pending action, with `done` (the closing event) when it was closed. */
export function actions(store) {
  const done = new Map(store.events({ type: 'action_done' }).map((e) => [e.action, e]));
  return store.events({ type: 'action' }).map((a) => ({ ...a, done: done.get(a.id) }));
}

export const openActions = (store, person) => actions(store).filter((a) => !a.done && (!person || samePerson(a.owner, person)));

/** What a meeting produced, with the state each output has now. */
export function outputsOf(store, meetingId) {
  const of = (e) => e.meeting === meetingId;
  const answers = new Map(store.events({ type: 'answer' }).map((e) => [e.question, e]));
  const intents = new Map(store.intents().map((i) => [i.id, i]));
  return {
    decisions: store.events({ type: 'decision' }).filter(of),
    questions: store.events({ type: 'question' }).filter(of).map((q) => ({ ...q, answer: answers.get(q.id) })),
    actions: actions(store).filter(of),
    intents: store.events({ type: 'intent_created' }).filter(of).map((e) => intents.get(e.intent)).filter(Boolean),
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function countsLine(out) {
  const open = out.actions.filter((a) => !a.done).length;
  return [
    plural(out.decisions.length, 'decisão', 'decisões'),
    plural(out.questions.length, 'dúvida', 'dúvidas'),
    `${plural(out.actions.length, 'pendência', 'pendências')}${out.actions.length ? ` (${open} em aberto)` : ''}`,
    plural(out.intents.length, 'intenção', 'intenções'),
  ].join(', ');
}

export const actionLine = (a, today) =>
  `${a.what} · ${a.owner}${a.due ? ` · até ${a.due}${!a.done && today && a.due < today ? ' (vencida)' : ''}` : ''}${a.meeting ? ` · reunião ${a.meeting}` : ''}${a.done ? ` · feita em ${a.done.at.slice(0, 10)} por ${a.done.by}` : ''} [${a.id}]`;

export const meetingLine = (m) => `${m.meeting} ${m.title} · ${m.held_on} · ${MEETING_KINDS[m.kind] ?? m.kind} · ${m.participants.join(', ')}`;

/** A short excerpt of the transcript around the first of the given words, for search results. */
export function excerpt(transcript, words, size = 160) {
  const text = String(transcript ?? '').replace(/\s+/g, ' ');
  const plain = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // Folding accents keeps the length only when the text is in composed form; fall back to the start.
  const at = plain.length === text.length ? Math.max(0, ...words.map((w) => plain.indexOf(w)).filter((i) => i >= 0).slice(0, 1)) : 0;
  const from = Math.max(0, at - size / 2);
  return `${from > 0 ? '…' : ''}${text.slice(from, from + size).trim()}${from + size < text.length ? '…' : ''}`;
}

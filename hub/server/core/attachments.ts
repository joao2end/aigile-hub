// Who may attach a file to what, and who may open it. The team attaches to any open intent and to
// any meeting; a client attaches only to the requests they made, while open, and opens only the
// files of those requests (never a meeting's: the client channel never reaches a meeting).
import { meetingById } from 'aigile-kit/hub/lib/meetings.mjs';
import { takesFiles } from 'aigile-kit/hub/lib/files.mjs';
import { samePerson } from 'aigile-kit/hub/lib/store.mjs';
import type { HubEvent, MemoryStore } from './memory-store.ts';

export interface Target { intent?: string; meeting?: string }
export interface Who { name: string; role: 'team' | 'client' }

/** The target as the log names it (I-003, M-002), or an error saying why it takes no file. */
export function attachTarget(store: MemoryStore, who: Who, raw: { kind: string; id: string }): Target {
  const id = raw.id.trim().toUpperCase();
  if (raw.kind === 'intent') {
    const intent = store.intents().find((i) => i.id === id);
    if (!intent || (who.role === 'client' && !samePerson(intent.requested_by, who.name))) throw new Error(`Intenção não encontrada: ${id}.`);
    if (!takesFiles(intent)) throw new Error(`${intent.id} está em ${intent.status}; não recebe mais arquivos.`);
    return { intent: intent.id };
  }
  if (raw.kind === 'meeting') {
    if (who.role !== 'team') throw new Error('Só o time anexa arquivos a reuniões.');
    return { meeting: (meetingById(store, id) as { meeting: string }).meeting };
  }
  throw new Error('Diga a que o arquivo pertence: intent ou meeting.');
}

/** Whether this person may open this file record. */
export function canOpen(store: MemoryStore, who: Who, file: HubEvent) {
  if (who.role === 'team') return true;
  if (!file.intent) return false;
  const intent = store.intents().find((i) => i.id === file.intent);
  return Boolean(intent && samePerson(intent.requested_by, who.name));
}

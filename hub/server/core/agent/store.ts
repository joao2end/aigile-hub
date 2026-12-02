// Saved conversations of the chat agent. Messages only grow (a trigger refuses changes); the
// conversation row keeps the title, the provider and the model's memory, updated after each turn.
import { and, asc, desc, eq } from 'drizzle-orm';
import type { Db } from '../db.ts';
import * as t from '../schema.ts';
import type { ChatPart } from './types.ts';

export interface SavedConversation {
  id: string;
  projectId: number;
  person: string;
  provider: string;
  model: string;
  title: string;
  providerState: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface SavedMessage { seq: number; role: 'user' | 'assistant'; parts: ChatPart[]; error: string | null; stopped: boolean; at: string }

/** Postgres returns '2026-11-30 11:44:58.434+00'; the page gets ISO 8601. */
const iso = (v: string) => {
  const d = new Date(String(v).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
  return Number.isNaN(d.getTime()) ? String(v) : d.toISOString();
};

const titleOf = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 80 ? `${line.slice(0, 77)}…` : line || 'Conversa';
};

export async function createConversation(db: Db, c: { id: string; projectId: number; person: string; provider: string; model: string; firstMessage: string }) {
  await db.insert(t.agentConversations).values({ id: c.id, projectId: c.projectId, person: c.person, provider: c.provider, model: c.model, title: titleOf(c.firstMessage), providerState: {} });
}

export async function findConversation(db: Db, id: string): Promise<SavedConversation | undefined> {
  const [row] = await db.select().from(t.agentConversations).where(eq(t.agentConversations.id, id)).limit(1);
  return row ? ({ ...row, createdAt: iso(row.createdAt), updatedAt: iso(row.updatedAt) } as SavedConversation) : undefined;
}

export async function listConversations(db: Db, projectId: number, person: string, limit = 100) {
  const rows = await db.select({ id: t.agentConversations.id, title: t.agentConversations.title, provider: t.agentConversations.provider, model: t.agentConversations.model, createdAt: t.agentConversations.createdAt, updatedAt: t.agentConversations.updatedAt })
    .from(t.agentConversations)
    .where(and(eq(t.agentConversations.projectId, projectId), eq(t.agentConversations.person, person)))
    .orderBy(desc(t.agentConversations.updatedAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt) }));
}

export async function messagesOf(db: Db, conversationId: string): Promise<SavedMessage[]> {
  const rows = await db.select().from(t.agentMessages).where(eq(t.agentMessages.conversationId, conversationId)).orderBy(asc(t.agentMessages.seq));
  return rows.map((r) => ({ seq: r.seq, role: r.role, parts: r.parts as ChatPart[], error: r.error, stopped: r.stopped, at: iso(r.at) }));
}

export async function appendMessage(db: Db, conversationId: string, m: { role: 'user' | 'assistant'; parts: ChatPart[]; error?: string | null; stopped?: boolean }) {
  await db.insert(t.agentMessages).values({ conversationId, role: m.role, parts: m.parts, error: m.error ?? null, stopped: m.stopped ?? false });
}

export async function saveProviderState(db: Db, id: string, person: string, state: unknown) {
  await db.update(t.agentConversations)
    .set({ providerState: state ?? {}, updatedAt: new Date().toISOString() })
    .where(and(eq(t.agentConversations.id, id), eq(t.agentConversations.person, person)));
}

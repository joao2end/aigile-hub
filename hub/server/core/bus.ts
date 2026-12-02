// What just changed, for whoever has the project open. A tool call that wrote something, or a
// GitHub webhook that linked code to an intent, is published here after it is committed; the
// interface listens through GET /api/stream (server-sent events) and reads the state again.
// The bus lives in this process: one hub container serves a team. Running several hub replicas
// behind a balancer would need Postgres LISTEN/NOTIFY in its place.
import { EventEmitter } from 'node:events';

export interface LiveEvent {
  type: 'changed';
  project: number;
  at: string;
  /** Who did it, and through what: 'mcp' (the person's AI assistant), 'ui', 'agent' (the hub's chat), 'webhook'. */
  by?: string;
  via: string;
  action: string;
  summary?: string;
  intents?: string[];
}

const bus = new EventEmitter();
bus.setMaxListeners(0);

export function publish(event: LiveEvent) {
  bus.emit(`project:${event.project}`, event);
}

/** Calls listener for each change in one project, until the returned function is called. */
export function subscribe(project: number, listener: (event: LiveEvent) => void) {
  const channel = `project:${project}`;
  bus.on(channel, listener);
  return () => { bus.off(channel, listener); };
}

export const listeners = (project: number) => bus.listenerCount(`project:${project}`);

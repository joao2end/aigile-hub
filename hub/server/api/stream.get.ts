// Real time for the interface: a server-sent event each time something changes in the open project
// (a tool call that wrote, from any channel, or a GitHub webhook that linked code). The page then
// reads the state again; the event carries who did what, never the data itself. A comment line
// every 25 seconds keeps proxies from closing an idle connection.
import { subscribe, type LiveEvent } from '../core/bus.ts';

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  setResponseHeaders(event, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' });
  const encoder = new TextEncoder();
  let close = () => {};
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (text: string) => {
        try { controller.enqueue(encoder.encode(text)); } catch { close(); }
      };
      // The client channel learns that something changed, not who on the team did what.
      const send = (e: LiveEvent) => write(`data: ${JSON.stringify(person.role === 'client' ? { type: e.type, at: e.at } : e)}\n\n`);
      const unsubscribe = subscribe(person.project.id, send);
      const beat = setInterval(() => write(': ping\n\n'), 25_000);
      close = () => { clearInterval(beat); unsubscribe(); };
      write(`retry: 3000\ndata: ${JSON.stringify({ type: 'hello', project: person.project.slug })}\n\n`);
    },
    cancel() { close(); },
  });
});

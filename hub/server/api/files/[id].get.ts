// The content of one attached file, for whoever may open it (server/core/attachments.ts). The
// storage is never reached from the browser: the hub checks the person and serves the bytes. A file
// taken back from its intent or meeting still opens for the team, from the history.
// Images, PDF, plain text, audio and video show in the browser; anything else downloads as bytes,
// and the sandbox keeps an uploaded page from running as the hub.
import { canOpen } from '../../core/attachments.ts';
import { showsInline } from '../../core/files.ts';

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const { files: storage } = await useHub();
  const id = String(getRouterParam(event, 'id') ?? '');
  const store = await person.hub.snapshot();
  const file = store.events({ type: 'file' }).find((e) => e.id === id);
  const removed = store.events({ type: 'file_removed' }).some((e) => e.file === id);
  if (!file || !canOpen(store, person.caller, file) || (removed && person.role !== 'team')) throw createError({ statusCode: 404, statusMessage: 'Arquivo não encontrado.' });

  let body: Buffer;
  try {
    body = await storage.get(String(file.key));
  } catch (err) {
    throw createError({ statusCode: 502, statusMessage: `O armazenamento de arquivos não entregou ${file.name}: ${(err as Error).message}` });
  }
  const type = String(file.mime || 'application/octet-stream');
  const inline = showsInline(type) && getQuery(event).download === undefined;
  const name = String(file.name);
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  setResponseHeaders(event, {
    'content-type': inline ? type : 'application/octet-stream',
    'content-length': body.length,
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'x-content-type-options': 'nosniff',
    // The browser's PDF viewer does not run in a sandbox; a PDF runs no script of the hub anyway.
    ...(type === 'application/pdf' && inline ? {} : { 'content-security-policy': "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'" }),
    'cache-control': 'private, max-age=3600',
  });
  return body;
});

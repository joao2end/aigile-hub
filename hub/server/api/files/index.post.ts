// Attaches files to an intent or a meeting (multipart: kind = intent | meeting, id, and one or more
// `file` parts). The content goes to the storage first (MinIO / S3, or a folder); the record goes to
// the project's log in one locked transaction. When the hub refuses the record, the content is
// removed again, so nothing is kept that no record points to.
import { describeFile, formatSize } from 'aigile-kit/hub/lib/files.mjs';
import { attachTarget } from '../../core/attachments.ts';
import { maxFileBytes, newFileKey } from '../../core/files.ts';

const MAX_FILES = 10;

export default defineEventHandler(async (event) => {
  const person = await requirePerson(event);
  const { files: storage } = await useHub();
  const parts = (await readMultipartFormData(event)) ?? [];
  const field = (name: string) => parts.find((p) => p.name === name && !p.filename)?.data.toString('utf8').trim() ?? '';
  const uploads = parts.filter((p) => p.name === 'file' && p.filename);
  const raw = { kind: field('kind'), id: field('id') };
  if (!uploads.length) throw createError({ statusCode: 400, statusMessage: 'Nenhum arquivo enviado.' });
  if (uploads.length > MAX_FILES) throw createError({ statusCode: 400, statusMessage: `Envie no máximo ${MAX_FILES} arquivos de uma vez.` });
  const max = maxFileBytes();
  const big = uploads.find((u) => u.data.length > max);
  if (big) throw createError({ statusCode: 413, statusMessage: `${big.filename} tem ${formatSize(big.data.length)}; o limite é ${formatSize(max)}.` });
  const empty = uploads.find((u) => !u.data.length);
  if (empty) throw createError({ statusCode: 400, statusMessage: `${empty.filename} está vazio.` });

  // Checked before the upload, so a refused target costs no transfer to the storage; checked again
  // inside the transaction, where it counts.
  let target;
  try {
    target = attachTarget(await person.hub.snapshot(), person.caller, raw);
  } catch (err) {
    throw createError({ statusCode: 400, statusMessage: (err as Error).message });
  }

  const stored: { name: string; mime: string; size: number; key: string }[] = [];
  try {
    for (const u of uploads) {
      const name = u.filename!.split(/[\\/]/).pop()!.trim() || 'arquivo';
      const mime = u.type || 'application/octet-stream';
      const key = newFileKey(person.project.id, target, name);
      await storage.put(key, u.data, mime);
      stored.push({ name, mime, size: u.data.length, key });
    }
  } catch (err) {
    await Promise.all(stored.map((s) => storage.delete(s.key).catch(() => {})));
    throw createError({ statusCode: 502, statusMessage: `O armazenamento de arquivos não respondeu: ${(err as Error).message}` });
  }

  const result = await person.hub.record(person.caller, 'ui', 'file:attach', { ...raw, files: stored.map(({ name, mime, size }) => ({ name, mime, size })) }, (store) => {
    const where = attachTarget(store, person.caller, raw);
    const lines = stored.map((s) => describeFile(store.append('file', person.name, { ...where, ...s })));
    return `${stored.length === 1 ? 'Arquivo anexado' : `${stored.length} arquivos anexados`} a ${where.intent ?? where.meeting}:\n${lines.map((l) => `- ${l}`).join('\n')}`;
  });
  if (!result.ok) {
    await Promise.all(stored.map((s) => storage.delete(s.key).catch(() => {})));
    throw createError({ statusCode: 400, statusMessage: result.text });
  }
  return result;
});

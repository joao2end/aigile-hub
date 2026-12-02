// Files attached to an intent or to a meeting: a screenshot of the problem, a document of the
// client, the slides or the recording of a meeting. The bytes live in the hub's storage (MinIO / S3,
// hub/server/core/files.ts); the log keeps the record, append-only like everything else:
//   file          { intent | meeting, name, mime, size, key }   (not `type`: that is the event's)   attached by `by`
//   file_removed  { file, intent | meeting, name, reason }        taken back; the content is kept
// Attaching needs the upload, so it happens in the hub (interface or HTTP), not through a tool.
// Reading the list and taking a file back are tools, for the interface and for an AI assistant.

/** The files a target has now: attached and not removed, oldest first. */
export function filesOf(store, { intent, meeting } = {}) {
  const removed = new Set(store.events({ type: 'file_removed' }).map((e) => e.file));
  return store.events({ type: 'file' }).filter((e) => !removed.has(e.id) && (intent ? e.intent === intent : true) && (meeting ? e.meeting === meeting : true));
}

export const fileById = (store, id) => filesOf(store).find((f) => f.id === id);

export function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const describeFile = (f) => `${f.name} · ${f.mime || 'tipo desconhecido'} · ${formatSize(f.size)} · anexado por ${f.by} em ${f.at.slice(0, 10)} · baixar em /api/files/${f.id} [${f.id}]`;

/** Whether an intent still takes new files (an accepted or dropped one is closed). */
export const takesFiles = (intent) => !['accepted', 'dropped'].includes(intent.status);

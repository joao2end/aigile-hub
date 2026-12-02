// Where the bytes of attached files live. The record of each file (who attached it, to what, when,
// its name, type and size) is an event in the project's log ('file', and 'file_removed' to take one
// back: kit/hub/lib/files.mjs); only the content is kept here, under a key that never changes.
//   S3 (MinIO in docker-compose.yml, or any S3 service) when AIGILE_S3_ENDPOINT or AIGILE_S3_BUCKET is set;
//   otherwise a local folder (AIGILE_FILES_DIR, default .data/files), for development and tests.
// Removing a file from an intent or a meeting keeps its content: the history of what was attached
// stays readable, like every other record of the hub.
import { CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

export interface FileStorage {
  kind: 's3' | 'disk';
  put(key: string, body: Buffer, type: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  /** Only to undo an upload whose record the hub refused. */
  delete(key: string): Promise<void>;
}

/** AIGILE_S3_ENDPOINT, AIGILE_S3_BUCKET, AIGILE_S3_ACCESS_KEY, AIGILE_S3_SECRET_KEY, AIGILE_S3_REGION, AIGILE_FILES_DIR. */
export type StorageEnv = Record<string, string | undefined>;

export function createStorage(env: StorageEnv, cwd = process.cwd()): FileStorage {
  if (env.AIGILE_S3_ENDPOINT || env.AIGILE_S3_BUCKET) return s3Storage(env);
  return diskStorage(resolve(cwd, env.AIGILE_FILES_DIR ?? '.data/files'));
}

function s3Storage(env: StorageEnv): FileStorage {
  const bucket = env.AIGILE_S3_BUCKET || 'aigile-files';
  const client = new S3Client({
    endpoint: env.AIGILE_S3_ENDPOINT || undefined,
    region: env.AIGILE_S3_REGION || 'us-east-1',
    forcePathStyle: true, // MinIO serves buckets by path, not by subdomain
    credentials: env.AIGILE_S3_ACCESS_KEY ? { accessKeyId: env.AIGILE_S3_ACCESS_KEY, secretAccessKey: env.AIGILE_S3_SECRET_KEY ?? '' } : undefined,
  });
  let ready: Promise<void> | undefined;
  // The bucket is created on the first upload, so a fresh MinIO needs no setup by hand.
  const ensureBucket = () => (ready ??= (async () => {
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
    } catch {
      await client.send(new CreateBucketCommand({ Bucket: bucket })).catch((err) => {
        if (!/BucketAlready(OwnedByYou|Exists)/.test(String(err?.name))) throw err;
      });
    }
  })().catch((err) => { ready = undefined; throw err; }));
  return {
    kind: 's3',
    async put(key, body, type) {
      await ensureBucket();
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: type }));
    },
    async get(key) {
      const r = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      return Buffer.from(await r.Body!.transformToByteArray());
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

function diskStorage(root: string): FileStorage {
  const pathOf = (key: string) => {
    const path = resolve(root, key);
    if (!path.startsWith(root + sep)) throw new Error(`Chave de arquivo inválida: ${key}`);
    return path;
  };
  return {
    kind: 'disk',
    async put(key, body) {
      const path = pathOf(key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, body);
    },
    get: (key) => readFile(pathOf(key)),
    delete: (key) => rm(pathOf(key), { force: true }),
  };
}

/** The key of a new file: by project and by what it is attached to, with a name safe in any store. */
export function newFileKey(projectId: number, target: { intent?: string; meeting?: string }, name: string) {
  const where = target.intent ? `intents/${target.intent}` : `meetings/${target.meeting ?? 'outros'}`;
  const safe = name.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/^[._]+/, '').slice(-80) || 'arquivo';
  return `projects/${projectId}/${where}/${randomUUID()}-${safe}`;
}

/** Types a browser may show in the page. Everything else downloads, so an uploaded page or script never runs on the hub's address. */
const INLINE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'video/mp4', 'video/webm']);
export const showsInline = (type: string) => INLINE.has(type.toLowerCase());

export const maxFileBytes = (env: Record<string, string | undefined> = process.env) => Math.max(1, Number(env.AIGILE_FILE_MAX_MB) || 25) * 1024 * 1024;

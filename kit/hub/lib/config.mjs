// Who may use the hub and which repositories it reads (hub.config.json). The file holds no
// secret: each person's access token is stored as a SHA-256 hash, and the GitHub token comes from
// the environment.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { samePerson } from './store.mjs';

/** Servers each role may reach. The client only sees the client channel. */
export const ACCESS = { team: ['work', 'memory', 'rituals', 'repo'], client: ['client'] };

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

export function validateConfig(config) {
  const problems = [];
  const ids = new Set();
  for (const r of config.repositories) {
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r.github ?? '')) problems.push(`repositório "${r.id}": github deve ser "dono/nome".`);
    if (!r.id || ids.has(r.id)) problems.push(`repositório sem id ou com id repetido: "${r.id ?? ''}".`);
    ids.add(r.id);
  }
  config.people.forEach((p, i) => {
    if (!p.name) problems.push(`pessoa ${i + 1} sem nome.`);
    if (!ACCESS[p.role]) problems.push(`pessoa "${p.name}": role deve ser ${Object.keys(ACCESS).join(' ou ')}.`);
    if (config.people.some((q, j) => j < i && samePerson(q.name, p.name))) problems.push(`pessoa repetida: "${p.name}".`);
  });
  if (problems.length) throw new Error(`hub.config.json inválido:\n- ${problems.join('\n- ')}`);
  return config;
}

/** A missing file is an empty hub: no repository connected and nobody registered. */
export function loadConfig(path) {
  const raw = path && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  return validateConfig({ name: raw.name ?? 'Hub Aigile', repositories: raw.repositories ?? [], people: raw.people ?? [] });
}

export function personByToken(config, token) {
  if (!token) return undefined;
  const given = Buffer.from(sha256(token), 'hex');
  return config.people.find((p) => p.token_sha256 && p.token_sha256.length === 64 && timingSafeEqual(Buffer.from(p.token_sha256, 'hex'), given));
}

export const isClient = (config, name) => (config?.people ?? []).some((p) => p.role === 'client' && samePerson(p.name, name));

/** Creates a new token for a registered person, stores its hash and returns the token once. */
export function issueToken(path, name) {
  const config = loadConfig(path);
  const person = config.people.find((p) => samePerson(p.name, name));
  if (!person) throw new Error(`"${name}" não está em people de ${path}. Cadastre a pessoa com name e role antes.`);
  const token = `aigile_${randomBytes(24).toString('base64url')}`;
  person.token_sha256 = sha256(token);
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  return token;
}

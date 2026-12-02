// Proves a key works before the hub stores it, with the cheapest call each service has (no model
// tokens spent). AIGILE_SKIP_KEY_CHECK=1 is for tests without network only.
import Anthropic from '@anthropic-ai/sdk';

const skip = () => process.env.AIGILE_SKIP_KEY_CHECK === '1';

export async function verifyAnthropicKey(key: string) {
  if (skip()) return;
  try {
    await new Anthropic({ apiKey: key, authToken: null, timeout: 10_000, maxRetries: 0 }).models.list({ limit: 1 });
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 401 || status === 403) throw createError({ statusCode: 400, statusMessage: 'A Anthropic recusou esta chave. Confira se ela está ativa no console da Anthropic.' });
    throw createError({ statusCode: 502, statusMessage: 'Não deu para conferir a chave com a Anthropic agora. Tente de novo em instantes.' });
  }
}

export async function verifyGitHubToken(token: string) {
  if (skip()) return;
  let res: Response;
  try {
    res = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'aigile-hub' }, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw createError({ statusCode: 502, statusMessage: 'Não deu para conferir o token com o GitHub agora. Tente de novo em instantes.' });
  }
  if (res.status === 401 || res.status === 403) throw createError({ statusCode: 400, statusMessage: 'O GitHub recusou este token. Confira se ele não expirou.' });
  if (!res.ok) throw createError({ statusCode: 502, statusMessage: `O GitHub respondeu ${res.status} ao conferir o token.` });
}

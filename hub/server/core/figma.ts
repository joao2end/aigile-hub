// Optional: the name and a thumbnail of a Figma frame, read through the Figma REST API on the
// server. Only with FIGMA_ACCESS_TOKEN; without it the hub works from the link alone. The token
// never leaves the server, and answers are kept for a while so the page does not hit Figma on
// every view.
export interface FigmaPreview { available: boolean; name?: string; thumbnail?: string; error?: string }

type Fetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

const TTL_MS = 10 * 60_000;
const API = 'https://api.figma.com/v1';

export function createFigma({ token, fetch: doFetch = fetch as unknown as Fetch, now = () => Date.now() }: { token?: string; fetch?: Fetch; now?: () => number }) {
  const cache = new Map<string, { at: number; value: FigmaPreview }>();
  const get = async (path: string) => {
    const res = await doFetch(`${API}${path}`, { headers: { 'X-Figma-Token': token! } });
    if (!res.ok) throw new Error(`Figma respondeu ${res.status}`);
    return res.json();
  };

  async function read(fileKey: string, nodeId: string): Promise<FigmaPreview> {
    if (!nodeId) {
      const file = await get(`/files/${encodeURIComponent(fileKey)}?depth=1`);
      return { available: true, name: file.name, thumbnail: file.thumbnailUrl };
    }
    const ids = encodeURIComponent(nodeId);
    const [nodes, images] = await Promise.all([
      get(`/files/${encodeURIComponent(fileKey)}/nodes?ids=${ids}&depth=1`),
      get(`/images/${encodeURIComponent(fileKey)}?ids=${ids}&format=png&scale=1`),
    ]);
    return { available: true, name: nodes.nodes?.[nodeId]?.document?.name, thumbnail: images.images?.[nodeId] ?? undefined };
  }

  return {
    enabled: Boolean(token),
    async preview(fileKey: string, nodeId = ''): Promise<FigmaPreview> {
      if (!token) return { available: false };
      if (!/^[A-Za-z0-9]+$/.test(fileKey) || !/^[0-9:;I]*$/.test(nodeId)) return { available: false, error: 'Arquivo ou nó inválido.' };
      const key = `${fileKey}|${nodeId}`;
      const hit = cache.get(key);
      if (hit && now() - hit.at < TTL_MS) return hit.value;
      let value: FigmaPreview;
      try {
        value = await read(fileKey, nodeId);
      } catch (err) {
        value = { available: false, error: (err as Error).message };
      }
      cache.set(key, { at: now(), value });
      return value;
    },
  };
}

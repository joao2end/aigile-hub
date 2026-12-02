// Interface specs of an intent: links to Figma frames, Figma prototypes, Figma Make files or any
// other prototype. They live in the log as append-only events ('design_ref', and
// 'design_ref_removed' to take a wrong one back), so who attached what and when is never lost.
//
// Rule (recorded in the hub README): an intent marked as touching the interface (ui: yes) needs at
// least one interface spec before it goes from draft to ready. Intents with no interface, or not
// marked, are never blocked by it. Attaching a spec marks the intent as touching the interface.

const FIGMA_HOSTS = new Set(['figma.com', 'www.figma.com', 'embed.figma.com']);
const FIGMA_KINDS = { design: 'figma-design', file: 'figma-design', proto: 'figma-proto', make: 'figma-make', board: 'figma-board', slides: 'figma-slides' };

/**
 * What a link points to. Figma links give the file key and the node id (node-id=1-2 is node 1:2;
 * a branch link uses the branch key). Any other http(s) link is a plain prototype.
 */
export function parseDesignUrl(raw) {
  const text = String(raw ?? '').trim();
  if (!URL.canParse(text)) throw new Error(`Link inválido: ${text || '(vazio)'}`);
  const url = new URL(text);
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('O link precisa começar com https://.');
  if (!FIGMA_HOSTS.has(url.hostname)) return { url: url.href, kind: 'prototype', file_key: '', node_id: '' };
  const [type, key, third, branchKey] = url.pathname.split('/').filter(Boolean);
  const kind = FIGMA_KINDS[type];
  if (!kind || !key) throw new Error('Link do Figma sem arquivo. Use o link de um frame (figma.com/design/...), de um protótipo (figma.com/proto/...) ou do Make (figma.com/make/...).');
  const fileKey = third === 'branch' && branchKey ? branchKey : key;
  const node = url.searchParams.get('node-id') ?? url.searchParams.get('starting-point-node-id') ?? '';
  return { url: url.href, kind, file_key: fileKey, node_id: node.replace(/-/g, ':') };
}

/**
 * Figma's embed of a Figma link (Embed Kit 2.0: the link with embed.figma.com as host), or '' when
 * the link is not Figma. Frames open on the node without Figma's footer and page list, so the
 * screen fills the preview. Make files have no documented 2.0 form and keep the 1.0 embed.
 */
export function embedUrl(ref) {
  if (!String(ref.kind ?? '').startsWith('figma-')) return '';
  if (ref.kind === 'figma-make') return `https://www.figma.com/embed?embed_host=aigile&url=${encodeURIComponent(ref.url)}`;
  const url = new URL(ref.url);
  url.hostname = 'embed.figma.com';
  url.pathname = url.pathname.replace(/^\/file\//, '/design/');
  url.searchParams.set('embed-host', 'aigile');
  if (ref.kind === 'figma-design' || ref.kind === 'figma-board') {
    url.searchParams.set('footer', 'false');
    url.searchParams.set('page-selector', 'false');
  }
  if (ref.kind === 'figma-proto') url.searchParams.set('scaling', 'contain');
  return url.href;
}

/** The interface specs an intent has now: attached and not removed, oldest first. */
export function designsOf(store, intentId) {
  const removed = new Set(store.events({ type: 'design_ref_removed' }).filter((e) => e.intent === intentId).map((e) => e.design));
  return store.events({ type: 'design_ref' }).filter((e) => e.intent === intentId && !removed.has(e.id));
}

export const touchesUi = (intent) => String(intent.ui ?? '').toLowerCase() === 'yes';

export const KIND_LABEL = { 'figma-design': 'Figma (frame)', 'figma-proto': 'Figma (protótipo)', 'figma-make': 'Figma Make', 'figma-board': 'FigJam', 'figma-slides': 'Figma Slides', prototype: 'Protótipo' };

export const describeDesign = (d) => `${d.label} · ${KIND_LABEL[d.kind] ?? d.kind}${d.node_id ? ` · nó ${d.node_id}` : ''} · ${d.url} · anexado por ${d.by} em ${d.at.slice(0, 10)} [${d.id}]`;

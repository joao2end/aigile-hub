// Shared state and helpers of the interface.

export interface ProjectRef { slug: string; name: string; role: 'team' | 'client'; function: string; manager: boolean }

export interface Me {
  hub: string;
  /** true: the first account must be created now; 'on-request': only at /entrar?instalar (open hub). */
  setup: boolean | 'on-request';
  setupToken: boolean;
  notice: string | null;
  /** role, function and manager are the person's in the open project; null without one. */
  person: { name: string; email: string | null; github: string | null; isAdmin: boolean; hasPassword: boolean; hasGoogle: boolean; role: 'team' | 'client' | null; function: string | null; manager: boolean } | null;
  project: { slug: string; name: string } | null;
  projects: ProjectRef[];
  login: { google: boolean; github: boolean; signup: 'invite' | 'open'; dev: boolean; demo: boolean; devPeople: { name: string; role: string; function: string }[] };
}

const PROJECT_KEY = 'aigile-project';

/** The project this browser has open. Every request to the hub carries it (plugins/project.client.ts). */
export const useProjectSlug = () => useState<string | null>('project-slug', () => {
  try { return localStorage.getItem(PROJECT_KEY); } catch { return null; }
});

function storeProject(slug: string | null) {
  try {
    if (slug) localStorage.setItem(PROJECT_KEY, slug);
    else localStorage.removeItem(PROJECT_KEY);
  } catch { /* private mode: the hub falls back to the first project */ }
}

/** Opens another project. The page loads again, so nothing of the previous project stays on screen. */
export function openProject(slug: string, path = '/') {
  storeProject(slug);
  window.location.assign(path);
}

export interface Intent {
  id: string;
  title: string;
  status: string;
  requested_by?: string;
  owner?: string;
  approved_by?: string;
  risk?: string;
  created?: string;
  started?: string;
  accepted?: string;
  reopened?: number | string;
  /** 'yes' when the intent touches the interface and needs an interface spec. */
  ui?: string;
  sections: Record<string, string>;
}

export interface HubEvent { id: string; at: string; type: string; by: string; [k: string]: any }

export function useMe() {
  const me = useState<Me | null>('me', () => null);
  const project = useProjectSlug();
  const refresh = async () => {
    me.value = await $fetch<Me>('/api/me');
    project.value = me.value.project?.slug ?? null;
    storeProject(project.value);
    return me.value;
  };
  return { me, refresh };
}

export const STATUS: Record<string, { label: string; color: 'neutral' | 'info' | 'warning' | 'success' | 'error' | 'primary' | 'secondary'; icon: string }> = {
  draft: { label: 'Rascunho', color: 'neutral', icon: 'i-lucide-pencil-line' },
  ready: { label: 'Pronta', color: 'info', icon: 'i-lucide-circle-check' },
  building: { label: 'Em construção', color: 'warning', icon: 'i-lucide-hammer' },
  verifying: { label: 'Em verificação', color: 'secondary', icon: 'i-lucide-search-check' },
  accepted: { label: 'Aceita', color: 'success', icon: 'i-lucide-badge-check' },
  dropped: { label: 'Descartada', color: 'error', icon: 'i-lucide-circle-x' },
};

/** The four steps of the intent loop, and where each intent is on it. */
export const STAGES = [
  { key: 'intencao', label: 'Intenção', icon: 'i-lucide-lightbulb', hint: 'Rascunho com exemplos de aceite, até ficar pronta' },
  { key: 'construcao', label: 'Construção', icon: 'i-lucide-hammer', hint: 'Uma pessoa com a IA constrói, terminando antes de começar outra' },
  { key: 'evidencia', label: 'Evidência', icon: 'i-lucide-flask-conical', hint: 'Outra pessoa verifica a evidência e aprova' },
  { key: 'aceite', label: 'Aceite', icon: 'i-lucide-handshake', hint: 'Quem pediu aceita ou recusa' },
] as const;

export function stageOf(i: Intent): (typeof STAGES)[number]['key'] | 'fora' {
  if (i.status === 'draft' || i.status === 'ready') return 'intencao';
  if (i.status === 'building') return 'construcao';
  if (i.status === 'verifying') return i.approved_by ? 'aceite' : 'evidencia';
  if (i.status === 'accepted') return 'aceite';
  return 'fora';
}

export function statusText(i: Intent) {
  if (i.status === 'verifying' && i.approved_by) return 'Esperando aceite do cliente';
  return STATUS[i.status]?.label ?? i.status;
}

export const EVENT_LABEL: Record<string, { label: string; icon: string }> = {
  decision: { label: 'Decisão', icon: 'i-lucide-gavel' },
  question: { label: 'Dúvida', icon: 'i-lucide-circle-help' },
  answer: { label: 'Resposta', icon: 'i-lucide-message-circle-reply' },
  checkin: { label: 'Check-in', icon: 'i-lucide-sun' },
  approval: { label: 'Aprovação', icon: 'i-lucide-thumbs-up' },
  intent_created: { label: 'Intenção criada', icon: 'i-lucide-lightbulb' },
  client_confirmation: { label: 'Confirmação do cliente', icon: 'i-lucide-user-check' },
  client_decision: { label: 'Decisão do cliente', icon: 'i-lucide-handshake' },
  client_conversation: { label: 'Conversa com o cliente', icon: 'i-lucide-messages-square' },
  harness_change: { label: 'Mudança no harness', icon: 'i-lucide-wrench' },
  meeting: { label: 'Reunião', icon: 'i-lucide-users' },
  action: { label: 'Pendência', icon: 'i-lucide-list-checks' },
  action_done: { label: 'Pendência feita', icon: 'i-lucide-check-check' },
  design_ref: { label: 'Spec de interface anexada', icon: 'i-simple-icons-figma' },
  design_ref_removed: { label: 'Spec de interface retirada', icon: 'i-lucide-unlink' },
};

export function describeEvent(e: HubEvent): string {
  switch (e.type) {
    case 'decision': return `${e.title}${e.decision ? `: ${e.decision}` : ''}${e.why ? ` (${e.why})` : ''}`;
    case 'question': return `${e.question} → ${e.to}`;
    case 'answer': return `${e.asked ? `${e.asked} → ` : ''}${e.answer}`;
    case 'checkin': return [e.did && `Fez: ${e.did}`, e.next && `Próximo: ${e.next}`, e.blockers?.length && `Bloqueios: ${e.blockers.join('; ')}`].filter(Boolean).join(' · ');
    case 'approval': return `Aprovou ${e.intent}${e.owner ? ` (de ${e.owner})` : ''}`;
    case 'intent_created': return `${e.intent} ${e.title}`;
    case 'client_confirmation': return e.ok ? `Confirmou ${e.intent}` : `Pediu correção em ${e.intent}: ${e.correction}`;
    case 'client_decision': return `${e.result === 'accepted' ? 'Aceitou' : 'Recusou'} ${e.intent ?? ''}${e.reason ? `: ${e.reason}` : ''}`;
    case 'client_conversation': return [e.accepted?.length && `Aceitas: ${e.accepted.join(', ')}`, e.rejected?.length && `Recusadas: ${e.rejected.join(', ')}`, e.answers && `${e.answers} resposta(s)`, e.new_requests?.length && `Pedidos novos: ${e.new_requests.length}`].filter(Boolean).join(' · ') || 'Conversa registrada';
    case 'harness_change': return `${e.change ?? ''}${e.where && e.where !== 'harness' ? ` (${e.where})` : ''}`;
    case 'meeting': return `${e.meeting} ${e.title} (${e.kind === 'in_person' ? 'presencial' : 'online'}, ${(e.participants ?? []).join(', ')}): ${e.summary}`;
    case 'action': return `${e.what} → ${e.owner}${e.due ? `, até ${e.due}` : ''}`;
    case 'action_done': return `${e.what}${e.note ? `: ${e.note}` : ''}`;
    case 'design_ref': return `${e.label}: ${e.url}`;
    case 'design_ref_removed': return `${e.url}${e.reason ? ` (${e.reason})` : ''}`;
    default: return e.title ?? e.text ?? '';
  }
}

export const formatDate = (iso?: string | null, withTime = false) => {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return d.toLocaleString('pt-BR', withTime ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' } : { day: '2-digit', month: 'short', timeZone: 'UTC' });
};

/** Calls a hub tool as the signed-in person and shows the hub's answer. */
export function useCall() {
  const toast = useToast();
  const busy = ref(false);
  async function call(tool: string, args: Record<string, unknown> = {}, { quiet = false } = {}) {
    busy.value = true;
    try {
      const r = await $fetch<{ ok: boolean; text: string }>('/api/call', { method: 'POST', body: { tool, args } });
      if (!quiet || !r.ok) {
        toast.add({
          title: r.ok ? 'Registrado no hub' : 'O hub recusou',
          description: r.text.replace(/^Erro: /, '').slice(0, 400),
          color: r.ok ? 'success' : 'error',
          icon: r.ok ? 'i-lucide-check' : 'i-lucide-shield-alert',
          duration: r.ok ? 4000 : 9000,
        });
      }
      return r;
    } catch (err: any) {
      toast.add({ title: 'Falha ao falar com o hub', description: err?.data?.statusMessage ?? err?.message, color: 'error' });
      return { ok: false, text: String(err?.message ?? err) };
    } finally {
      busy.value = false;
    }
  }
  return { call, busy };
}

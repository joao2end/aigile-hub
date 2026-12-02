// The open project, live. The hub sends an event each time something changes in it (GET
// /api/stream): a colleague acting in the interface, somebody's AI assistant calling a tool over
// MCP, a GitHub webhook. The pages read their data again, and a short notice says who did what.

interface LiveEvent { type: 'hello' | 'changed'; at?: string; by?: string; via?: string; action?: string; summary?: string; intents?: string[] }

export const LIVE_VIA: Record<string, string> = { mcp: 'pelo assistente de IA', ui: 'pela interface', agent: 'pelo chat do hub', webhook: 'GitHub' };

export function useLive() {
  const { me } = useMe();
  const project = useProjectSlug();
  const toast = useToast();
  const connected = useState('live-connected', () => false);
  let source: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seen = false;

  const reload = () => {
    clearTimeout(timer);
    // Several writes in a row (an assistant working) become one read.
    timer = setTimeout(() => { void refreshNuxtData(); }, 250);
  };
  const same = (a?: string | null, b?: string | null) => Boolean(a && b) && a!.localeCompare(b!, 'pt-BR', { sensitivity: 'base' }) === 0;

  function open() {
    close();
    if (!project.value || !me.value?.person?.role) return;
    source = new EventSource(`/api/stream?project=${encodeURIComponent(project.value)}`);
    source.onmessage = (message) => {
      let e: LiveEvent;
      try { e = JSON.parse(message.data); } catch { return; }
      if (e.type === 'hello') {
        // Back after a drop: something may have changed meanwhile.
        if (seen && !connected.value) reload();
        seen = true;
        connected.value = true;
        return;
      }
      reload();
      // What the person did here already showed its own answer; the notice is for what came from elsewhere.
      if (!e.by || (same(e.by, me.value?.person?.name) && e.via === 'ui')) return;
      toast.add({
        id: `live-${e.by}`,
        title: `${e.by} · ${LIVE_VIA[e.via ?? ''] ?? e.via}`,
        description: e.summary || e.action,
        icon: e.via === 'webhook' ? 'i-simple-icons-github' : e.via === 'mcp' || e.via === 'agent' ? 'i-lucide-bot' : 'i-lucide-user',
        color: 'neutral',
        duration: 5000,
      });
    };
    source.onerror = () => { connected.value = false; };
  }
  function close() {
    source?.close();
    source = undefined;
    connected.value = false;
  }

  onMounted(open);
  onBeforeUnmount(() => { clearTimeout(timer); close(); });
  watch(() => [project.value, me.value?.person?.role], open);
  return { connected };
}

<script setup lang="ts">
const { me } = useMe();
const route = useRoute();
const router = useRouter();
const { entries, conversationId, conversationProvider, busy, send, decide, stop, reset, load } = useAgentChat();
const { data: providers, refresh: refreshProviders } = await useFetch<AgentProvider[]>('/api/agent/providers', { default: () => [] });
const showSetup = ref(false);
const { data: conversations, refresh: refreshList, status: listStatus } = await useFetch<ConversationSummary[]>('/api/agent/conversations', { default: () => [] });
const showList = ref(false);
const loadError = ref<string | null>(null);
/** A turn still running on the server after the page was closed and reopened. */
const runningElsewhere = ref(false);
let poll: ReturnType<typeof setTimeout> | undefined;

const isClient = computed(() => me.value?.person?.role === 'client');
const chosen = useState<string | undefined>('agent-provider', () => undefined);
watchEffect(() => {
  if (!chosen.value && providers.value.length) chosen.value = (providers.value.find((p) => !p.unavailable) ?? providers.value[0])!.id;
});
const provider = computed(() => providers.value.find((p) => p.id === chosen.value));
const providerItems = computed(() => providers.value.map((p) => ({ label: p.label, value: p.id, disabled: Boolean(p.unavailable) })));
/** After the person saves or deletes their own key: pick the provider that works now. */
async function onKeysChanged() {
  await refreshProviders();
  const own = providers.value.find((p) => p.id === 'anthropic-own' && !p.unavailable);
  chosen.value = (own ?? providers.value.find((p) => !p.unavailable) ?? providers.value[0])?.id;
  if (own) showSetup.value = false;
}
// A conversation stays on the provider it started with; switching starts a new one.
watch(chosen, (id, old) => { if (old && id !== old && conversationProvider.value && conversationProvider.value !== id) reset(); });

const draft = useAgentDraft();
const scroller = ref<HTMLElement | null>(null);
const input = ref<{ textareaRef?: HTMLTextAreaElement } | null>(null);

const suggestions = computed(() => isClient.value
  ? ['Como estão os meus pedidos?', 'O que está esperando o meu aceite?', 'Quero pedir uma melhoria nova']
  : ['O que está esperando verificação agora?', 'Resuma o laço desta semana', 'Quais dúvidas estão abertas para o cliente?', 'Registre uma reunião que tivemos hoje']);

async function submit(text = draft.value) {
  if (!text.trim() || busy.value || runningElsewhere.value || !provider.value || provider.value.unavailable) return;
  draft.value = '';
  await send(text, provider.value.id);
  await refreshList();
}

async function open(id: string) {
  showList.value = false;
  if (busy.value || id === conversationId.value) return;
  clearTimeout(poll);
  loadError.value = null;
  const detail = await load(id);
  if (!detail) {
    loadError.value = 'Não foi possível abrir esta conversa.';
    return;
  }
  chosen.value = detail.provider;
  runningElsewhere.value = detail.busy;
  if (detail.busy) waitForAnswer(id);
}

/** Reopened while the answer is still being written: check again until it is saved. */
function waitForAnswer(id: string) {
  poll = setTimeout(async () => {
    if (conversationId.value !== id) return;
    const detail = await load(id);
    runningElsewhere.value = Boolean(detail?.busy);
    if (detail?.busy) waitForAnswer(id);
    else void refreshList();
  }, 3000);
}
onBeforeUnmount(() => clearTimeout(poll));

// The address keeps the open conversation, so a reload or a shared tab comes back to it.
watch(conversationId, (id) => {
  if ((route.query.c ?? null) !== id) void router.replace({ query: id ? { c: id } : {} });
});
onMounted(() => {
  const id = typeof route.query.c === 'string' ? route.query.c : null;
  if (id && id !== conversationId.value) void open(id);
});
function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    void submit();
  }
}
function newChat() {
  showList.value = false;
  if (busy.value) return;
  clearTimeout(poll);
  runningElsewhere.value = false;
  loadError.value = null;
  reset();
  nextTick(() => input.value?.textareaRef?.focus());
}

// Follow the answer while it streams, unless the person scrolled up to read.
watch(entries, () => {
  const el = scroller.value?.closest('[data-slot="body"]') as HTMLElement | null ?? document.scrollingElement as HTMLElement | null;
  if (!el) return;
  const near = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
  if (near) nextTick(() => el.scrollTo({ top: el.scrollHeight }));
}, { deep: true });

const waitingCount = computed(() => entries.value.flatMap((e) => e.parts).filter((p) => p.kind === 'tool' && p.state === 'waiting').length);
</script>

<template>
  <UDashboardPanel id="assistente">
    <template #header>
      <UDashboardNavbar title="Assistente de IA">
        <template #leading><UDashboardSidebarCollapse /></template>
        <template #right>
          <UButton class="lg:hidden" icon="i-lucide-history" color="neutral" variant="ghost" aria-label="Conversas salvas" @click="showList = true" />
          <USelect v-model="chosen" :items="providerItems" class="w-44 sm:w-64" aria-label="Provedor de IA" :disabled="busy || Boolean(conversationId)" />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <USlideover v-model:open="showList" side="left" title="Conversas" class="lg:hidden">
        <template #body><ConversationList :conversations="conversations" :current="conversationId" :loading="listStatus === 'pending'" @open="open" @new="newChat" /></template>
      </USlideover>
      <div class="grid min-h-full gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside class="hidden lg:block">
        <div class="sticky top-0 h-[calc(100dvh-8rem)]"><ConversationList :conversations="conversations" :current="conversationId" :loading="listStatus === 'pending'" @open="open" @new="newChat" /></div>
      </aside>
      <div ref="scroller" class="mx-auto flex min-h-full w-full max-w-3xl flex-col">
        <UAlert v-if="loadError" class="mt-2" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="loadError" />
        <!-- Empty: what this is and how it behaves -->
        <div v-if="!entries.length" class="my-auto min-w-0 py-8">
          <span class="inline-flex size-10 items-center justify-center rounded-[11px] bg-primary/10 text-primary"><UIcon name="i-lucide-messages-square" class="size-5" /></span>
          <h2 class="mt-4 text-xl font-semibold tracking-tight text-highlighted">Converse com o hub</h2>
          <p class="mt-1.5 max-w-xl text-sm text-muted">
            O assistente consulta e registra no hub usando as mesmas ferramentas do time, com o seu acesso. Consultas rodam na hora; antes de gravar qualquer coisa ele pede a sua permissão.
          </p>

          <template v-if="!provider || provider.unavailable">
            <p class="mt-5 text-sm text-default">Este chat ainda não tem um modelo para responder. Escolha um dos dois caminhos:</p>
            <AssistantSetup class="mt-4" @changed="onKeysChanged" />
          </template>

          <div v-else class="mt-6 grid gap-2 sm:grid-cols-2">
            <button v-for="s in suggestions" :key="s" type="button"
              class="surface flex items-center justify-between gap-3 px-3.5 py-3 text-left text-sm text-default transition-shadow duration-150 hover:shadow-(--shadow-card-hover) focus-visible:outline-2 focus-visible:outline-primary"
              @click="submit(s)">
              {{ s }}<UIcon name="i-lucide-arrow-up-right" class="size-4 shrink-0 text-dimmed" />
            </button>
          </div>

          <p v-if="provider && !provider.unavailable" class="mt-6 text-xs text-dimmed">
            {{ provider.label }} · modelo {{ provider.model }}. A conversa fica salva, mesmo se você fechar a página, e cada ação aparece no Histórico, canal “Chat do hub”.
            <UButton variant="link" size="xs" class="p-0 align-baseline" :label="showSetup ? 'Fechar' : 'Sua chave e o uso pelo MCP'" @click="showSetup = !showSetup" />
          </p>
          <AssistantSetup v-if="showSetup && provider && !provider.unavailable" class="mt-4" @changed="onKeysChanged" />
        </div>

        <!-- Transcript -->
        <ol v-else class="flex-1 space-y-6 pb-6 pt-2" aria-live="polite">
          <li v-for="e in entries" :key="e.id" :class="e.role === 'user' ? 'flex justify-end' : ''">
            <div v-if="e.role === 'user'" class="max-w-[85%] rounded-[var(--radius-card)] rounded-br-sm bg-elevated px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words text-highlighted">{{ (e.parts[0] as TextPart).text }}</div>
            <div v-else class="flex gap-3">
              <span class="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden="true"><UIcon name="i-lucide-sparkles" class="size-3.5" /></span>
              <div class="min-w-0 flex-1 space-y-2">
                <template v-for="(p, n) in e.parts" :key="n">
                  <ChatText v-if="p.kind === 'text'" :text="p.text" />
                  <ChatToolCall v-else :tool="p" @decide="(allow) => decide(p, allow)" />
                </template>
                <p v-if="busy && e === entries.at(-1) && !e.parts.length" class="flex items-center gap-2 text-sm text-muted">
                  <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />Pensando…
                </p>
                <p v-if="e.stopped" class="text-xs text-dimmed">Interrompido.</p>
                <UAlert v-if="e.error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="e.error" />
              </div>
            </div>
          </li>
        </ol>

        <!-- Composer -->
        <div class="sticky bottom-0 bg-default pb-1 pt-2">
          <p v-if="runningElsewhere" class="mb-2 flex items-center gap-1.5 text-xs text-muted"><UIcon name="i-lucide-loader-circle" class="size-3.5 animate-spin" />A resposta ainda está sendo escrita; ela aparece aqui quando terminar.</p>
          <p v-if="waitingCount" class="mb-2 flex items-center gap-1.5 text-xs text-warning"><UIcon name="i-lucide-hand" class="size-3.5" />O assistente espera a sua resposta acima.</p>
          <form class="surface flex items-end gap-2 p-2 focus-within:ring-2 focus-within:ring-primary/40" @submit.prevent="submit()">
            <UTextarea ref="input" v-model="draft" :rows="1" autoresize :maxrows="8" variant="none" class="flex-1"
              :placeholder="provider?.unavailable ? 'Configure um provedor para conversar' : 'Pergunte ou peça algo ao hub…'"
              :disabled="Boolean(provider?.unavailable) || runningElsewhere" aria-label="Mensagem" @keydown="onKey" />
            <UButton v-if="busy" icon="i-lucide-square" color="neutral" variant="soft" aria-label="Parar" @click="stop()" />
            <UButton v-else type="submit" icon="i-lucide-arrow-up" aria-label="Enviar" :disabled="!draft.trim() || Boolean(provider?.unavailable)" />
          </form>
          <p class="mt-1.5 text-center text-[11px] text-dimmed">Enter envia · Shift+Enter quebra a linha · a conversa fica salva<template v-if="conversationId"> no seu histórico</template></p>
        </div>
      </div>
      </div>
    </template>
  </UDashboardPanel>
</template>

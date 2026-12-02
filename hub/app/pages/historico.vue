<script setup lang="ts">
interface AuditRow { seq: number; at: string; person: string | null; role: string | null; via: string; action: string; args: any; ok: boolean; result: string | null; durationMs: number | null }

const { data: state } = await useHubState();
const tab = ref('registros');
const query = ref('');
const type = ref<string>('todos');
const via = ref<string>('todos');
const onlyRefused = ref(false);

const auditQuery = computed(() => ({ limit: 300, ...(via.value !== 'todos' ? { via: via.value } : {}), ...(onlyRefused.value ? { refused: '1' } : {}) }));
const { data: audit, refresh: refreshAudit, status: auditStatus } = await useFetch<AuditRow[]>('/api/audit', { query: auditQuery });

const types = computed(() => ['todos', ...new Set((state.value?.events ?? []).map((e) => e.type))]);
const events = computed(() => {
  const q = query.value.trim().toLowerCase();
  return [...(state.value?.events ?? [])].reverse()
    .filter((e) => type.value === 'todos' || e.type === type.value)
    .filter((e) => !q || JSON.stringify(e).toLowerCase().includes(q))
    .slice(0, 300);
});
const VIA: Record<string, string> = { mcp: 'Assistente de IA (MCP)', agent: 'Chat do hub', ui: 'Interface', webhook: 'GitHub', system: 'Sistema', test: 'Teste' };
const viaItems = [{ label: 'Todos os canais', value: 'todos' }, ...Object.entries(VIA).map(([value, label]) => ({ label, value }))];
const typeItems = computed(() => types.value.map((t) => ({ label: t === 'todos' ? 'Todos os tipos' : EVENT_LABEL[t]?.label ?? t, value: t })));
const tabs = [{ label: 'Registros do time', value: 'registros', icon: 'i-lucide-book-open' }, { label: 'Auditoria', value: 'auditoria', icon: 'i-lucide-shield-check' }];
</script>

<template>
  <UDashboardPanel id="historico">
    <template #header>
      <UDashboardNavbar title="Histórico">
        <template #leading><UDashboardSidebarCollapse /></template>
      </UDashboardNavbar>
      <UDashboardToolbar>
        <UTabs v-model="tab" :items="tabs" :content="false" variant="link" size="sm" />
      </UDashboardToolbar>
    </template>

    <template #body>
      <PageIntro text="Tudo o que o time e o cliente registraram, e toda chamada às ferramentas do hub. Nada aqui é apagado." />
      <div v-if="tab === 'registros'" class="space-y-4">
        <div class="flex flex-col gap-2 sm:flex-row">
          <UInput v-model="query" icon="i-lucide-search" placeholder="Buscar nos registros" class="sm:w-80" />
          <USelect v-model="type" :items="typeItems" class="sm:w-60" />
        </div>
        <p class="text-xs text-muted">Decisões, dúvidas, respostas, check-ins e o que o cliente fez pelo canal. Os registros só crescem: o banco recusa alterar ou apagar um registro.</p>
        <div class="divide-y divide-default rounded-lg border border-default">
          <div v-for="e in events" :key="e.id" class="flex gap-3 p-3">
            <span class="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-elevated"><UIcon :name="EVENT_LABEL[e.type]?.icon ?? 'i-lucide-dot'" class="size-4 text-primary" /></span>
            <div class="min-w-0 flex-1">
              <p class="text-sm"><b>{{ e.by }}</b> · {{ EVENT_LABEL[e.type]?.label ?? e.type }}<span v-if="e.intent"> · <NuxtLink :to="`/intencoes/${e.intent}`" class="text-primary hover:underline">{{ e.intent }}</NuxtLink></span><span v-if="e.meeting"> · <NuxtLink :to="`/reunioes?m=${e.meeting}`" class="text-primary hover:underline">{{ e.meeting }}</NuxtLink></span><UBadge v-if="e.channel === 'client'" label="canal do cliente" size="sm" variant="soft" color="secondary" class="ml-2" /></p>
              <p class="text-sm text-muted break-words">{{ describeEvent(e) }}</p>
              <p class="mt-0.5 text-xs text-dimmed">{{ formatDate(e.at, true) }} · <span class="font-mono">{{ e.id }}</span><span v-if="e.recorded_by"> · registrado por {{ e.recorded_by }}</span></p>
            </div>
          </div>
          <p v-if="!events.length" class="p-6 text-center text-sm text-dimmed">Nenhum registro.</p>
        </div>
      </div>

      <div v-else class="space-y-4">
        <div class="flex flex-col gap-2 sm:flex-row sm:items-center">
          <USelect v-model="via" :items="viaItems" class="sm:w-56" />
          <USwitch v-model="onlyRefused" label="Só recusas" />
          <UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" :loading="auditStatus === 'pending'" class="sm:ml-auto" @click="refreshAudit()" />
        </div>
        <p class="text-xs text-muted">Toda chamada de ferramenta, entrada e webhook, aceita ou recusada, com quem chamou e por qual canal. Recusas não gravam nada no hub, mas ficam aqui.</p>
        <div class="divide-y divide-default rounded-lg border border-default">
          <div v-for="a in audit ?? []" :key="a.seq" class="flex gap-3 p-3">
            <UIcon :name="a.ok ? 'i-lucide-circle-check' : 'i-lucide-shield-alert'" :class="['mt-0.5 size-4 shrink-0', a.ok ? 'text-success' : 'text-error']" />
            <div class="min-w-0 flex-1">
              <p class="text-sm"><b>{{ a.person ?? '—' }}</b> · <span class="font-mono text-xs">{{ a.action }}</span> · <span class="text-muted">{{ VIA[a.via] ?? a.via }}</span></p>
              <p v-if="a.result" class="text-sm text-muted line-clamp-3 whitespace-pre-line break-words">{{ a.result }}</p>
              <p class="mt-0.5 text-xs text-dimmed">{{ formatDate(a.at, true) }}<span v-if="a.durationMs !== null"> · {{ a.durationMs }} ms</span> · #{{ a.seq }}</p>
            </div>
          </div>
          <p v-if="!audit?.length" class="p-6 text-center text-sm text-dimmed">Nada na auditoria com esse filtro.</p>
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>

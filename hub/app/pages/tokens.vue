<script setup lang="ts">
// The person follows the project in this interface, online, and works from their own machine with
// their own AI assistant. A token is what connects the two: the assistant reaches the hub over MCP
// in the person's name, in the open project.
interface Token { id: number; label: string; prefix: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null }
const { data: tokens, refresh } = await useFetch<Token[]>('/api/tokens');
const { me } = useMe();
const toast = useToast();
const label = ref('');
const created = ref<string>();
const origin = computed(() => (import.meta.client ? window.location.origin : ''));
const serverName = computed(() => `aigile-${me.value?.project?.slug ?? 'hub'}`);
const shownToken = computed(() => created.value ?? '<seu token>');

async function create() {
  const r = await $fetch<{ token: string }>('/api/tokens', { method: 'POST', body: { label: label.value || 'assistente' } });
  created.value = r.token;
  label.value = '';
  await refresh();
}
async function revoke(t: Token) {
  await $fetch(`/api/tokens/${t.id}`, { method: 'DELETE' });
  toast.add({ title: `Token ${t.label} revogado`, color: 'success', icon: 'i-lucide-check' });
  await refresh();
}
async function copy(text: string) {
  await navigator.clipboard.writeText(text);
  toast.add({ title: 'Copiado', icon: 'i-lucide-copy', duration: 1500 });
}

const claudeCommand = computed(() => `claude mcp add --transport http ${serverName.value} ${origin.value}/mcp --header "Authorization: Bearer ${shownToken.value}"`);
const snippet = computed(() => JSON.stringify({ mcpServers: { [serverName.value]: { type: 'http', url: `${origin.value}/mcp`, headers: { Authorization: `Bearer ${shownToken.value}` } } } }, null, 2));
const tabs = [{ label: 'Claude Code', value: 'claude' }, { label: 'Outros clientes MCP', value: 'json' }];
const tab = ref('claude');
</script>

<template>
  <UDashboardPanel id="tokens">
    <template #header>
      <UDashboardNavbar title="Tokens de IA">
        <template #leading><UDashboardSidebarCollapse /></template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="mx-auto max-w-3xl space-y-6">
        <p class="text-sm text-muted">Você acompanha o projeto aqui, pelo navegador, e trabalha na sua máquina com o seu assistente de IA (Claude Code, Cursor, Codex ou qualquer cliente MCP). O token liga os dois: o assistente fala com o hub em seu nome, no projeto <b class="text-highlighted">{{ me?.project?.name }}</b>, com o acesso de {{ me?.person?.role === 'client' ? 'cliente: só o canal do cliente' : 'time' }}. O que ele gravar aparece nesta interface na hora, para todo o projeto. O hub guarda só o hash; o token aparece uma vez.</p>

        <UCard>
          <form class="flex flex-col gap-2 sm:flex-row" @submit.prevent="create">
            <UInput v-model="label" placeholder="Nome do assistente (ex.: Claude Code no notebook)" class="flex-1" />
            <UButton type="submit" icon="i-lucide-key-round" label="Criar token" />
          </form>
          <div v-if="created" class="mt-4 space-y-3">
            <UAlert color="warning" variant="subtle" icon="i-lucide-eye" title="Copie agora: o token não aparece de novo." />
            <div class="flex items-center gap-2 rounded-md bg-elevated p-2 font-mono text-sm">
              <span class="min-w-0 flex-1 break-all">{{ created }}</span>
              <UButton icon="i-lucide-copy" color="neutral" variant="ghost" aria-label="Copiar token" @click="copy(created!)" />
            </div>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <p class="font-medium text-highlighted">Ligar o assistente da sua máquina</p>
            <p class="text-sm text-muted">{{ created ? 'Os exemplos abaixo já estão com o token que você acabou de criar.' : 'Crie um token acima; os exemplos passam a vir prontos para colar.' }}</p>
          </template>
          <UTabs v-model="tab" :items="tabs" :content="false" variant="link" size="sm" class="mb-3" />
          <div v-if="tab === 'claude'" class="space-y-2">
            <p class="text-sm text-muted">No terminal, dentro da pasta do repositório do projeto:</p>
            <div class="relative">
              <pre class="overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-elevated p-3 pr-10 text-xs">{{ claudeCommand }}</pre>
              <UButton icon="i-lucide-copy" size="xs" color="neutral" variant="ghost" class="absolute right-2 top-2" aria-label="Copiar comando" @click="copy(claudeCommand)" />
            </div>
            <p class="text-xs text-muted">O comando guarda o servidor na configuração do Claude Code para esta pasta, na sua máquina, fora do repositório. Depois, peça ao Claude: "qual é o status do projeto no Aigile?".</p>
          </div>
          <div v-else class="space-y-2">
            <p class="text-sm text-muted">Formato de <code>.mcp.json</code> (Cursor, Claude Desktop e outros usam o mesmo desenho). Não envie este arquivo ao repositório com o token dentro.</p>
            <div class="relative">
              <pre class="overflow-x-auto rounded-md bg-elevated p-3 text-xs">{{ snippet }}</pre>
              <UButton icon="i-lucide-copy" size="xs" color="neutral" variant="ghost" class="absolute right-2 top-2" aria-label="Copiar configuração" @click="copy(snippet)" />
            </div>
          </div>
        </UCard>

        <UCard :ui="{ body: 'p-0 sm:p-0' }">
          <template #header><p class="font-medium text-highlighted">Seus tokens neste projeto</p></template>
          <ul class="divide-y divide-default">
            <li v-for="t in tokens ?? []" :key="t.id" class="flex items-center gap-3 px-4 py-3">
              <UIcon name="i-lucide-key-round" :class="['size-4', t.revokedAt ? 'text-dimmed' : 'text-primary']" />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium" :class="t.revokedAt ? 'line-through text-dimmed' : ''">{{ t.label }} <span class="font-mono text-xs text-muted">{{ t.prefix }}…</span></p>
                <p class="text-xs text-muted">criado {{ formatDate(t.createdAt, true) }} · {{ t.lastUsedAt ? `usado ${formatDate(t.lastUsedAt, true)}` : 'nunca usado' }}<span v-if="t.revokedAt"> · revogado {{ formatDate(t.revokedAt, true) }}</span></p>
              </div>
              <UButton v-if="!t.revokedAt" size="sm" color="error" variant="ghost" icon="i-lucide-ban" label="Revogar" @click="revoke(t)" />
            </li>
            <li v-if="!tokens?.length" class="px-4 py-6 text-center text-sm text-dimmed">Nenhum token ainda.</li>
          </ul>
        </UCard>
      </div>
    </template>
  </UDashboardPanel>
</template>

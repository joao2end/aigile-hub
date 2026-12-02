<script setup lang="ts">
interface Tool { name: string; description: string; actor?: string; inputSchema: { properties: Record<string, any>; required?: string[] } }
const { data: tools } = await useFetch<Tool[]>('/api/tools');
const { refresh } = await useHubState();
const selected = ref<string>('status');
const filter = ref('');
const tool = computed(() => tools.value?.find((t) => t.name === selected.value));
const list = computed(() => (tools.value ?? []).filter((t) => !filter.value || `${t.name} ${t.description}`.toLowerCase().includes(filter.value.toLowerCase())));
const results = ref<{ tool: string; ok: boolean; text: string; at: string }[]>([]);
function done(r: { ok: boolean; text: string }) {
  results.value.unshift({ tool: selected.value, ...r, at: new Date().toLocaleTimeString('pt-BR') });
  if (r.ok) refresh();
}
</script>

<template>
  <UDashboardPanel id="agir">
    <template #header>
      <UDashboardNavbar title="Agir pelo hub">
        <template #leading><UDashboardSidebarCollapse /></template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <PageIntro text="Escolha uma ferramenta, preencha e execute. São as mesmas que um assistente de IA chama por MCP, com as mesmas regras. Uma recusa aparece em vermelho e não grava nada." />
      <div class="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <div class="space-y-2">
          <UInput v-model="filter" icon="i-lucide-search" placeholder="Filtrar ferramentas" class="w-full" />
          <ul class="max-h-[60vh] space-y-0.5 overflow-y-auto pr-1">
            <li v-for="t in list" :key="t.name">
              <button type="button" class="w-full rounded-md px-3 py-1.5 text-left font-mono text-sm transition hover:bg-elevated" :class="selected === t.name ? 'bg-elevated text-primary' : ''" @click="selected = t.name">{{ t.name }}</button>
            </li>
          </ul>
        </div>
        <div class="min-w-0 space-y-4">
          <UCard v-if="tool">
            <template #header><p class="font-mono font-medium text-highlighted">{{ tool.name }}</p></template>
            <ToolForm :tool="tool" @done="done" />
          </UCard>
          <UCard v-for="(r, n) in results" :key="n" :class="r.ok ? '' : 'ring-1 ring-error/50'">
            <template #header>
              <p class="flex items-center gap-2 text-sm"><UIcon :name="r.ok ? 'i-lucide-circle-check' : 'i-lucide-shield-alert'" :class="r.ok ? 'text-success' : 'text-error'" /><span class="font-mono">{{ r.tool }}</span><span class="text-dimmed">{{ r.at }}</span></p>
            </template>
            <pre class="whitespace-pre-wrap break-words text-sm" :class="r.ok ? '' : 'text-error'">{{ r.text }}</pre>
          </UCard>
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>

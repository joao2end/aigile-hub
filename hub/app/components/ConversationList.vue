<script setup lang="ts">
// The person's saved conversations, newest first, grouped by day.
const props = defineProps<{ conversations: ConversationSummary[]; current: string | null; loading?: boolean }>();
const emit = defineEmits<{ open: [id: string]; new: [] }>();

const groups = computed(() => {
  const day = (iso: string) => iso.slice(0, 10);
  const today = day(new Date().toISOString());
  const yesterday = day(new Date(Date.now() - 864e5).toISOString());
  const out: { label: string; items: ConversationSummary[] }[] = [];
  for (const c of props.conversations) {
    const d = day(c.updatedAt);
    const label = d === today ? 'Hoje' : d === yesterday ? 'Ontem' : formatDate(d);
    const last = out.at(-1);
    if (last?.label === label) last.items.push(c);
    else out.push({ label, items: [c] });
  }
  return out;
});
const time = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
</script>

<template>
  <nav class="flex h-full flex-col gap-3" aria-label="Conversas salvas">
    <UButton icon="i-lucide-square-pen" label="Nova conversa" color="neutral" variant="outline" block @click="emit('new')" />
    <div v-if="loading && !conversations.length" class="space-y-2"><USkeleton v-for="n in 4" :key="n" class="h-9" /></div>
    <p v-else-if="!conversations.length" class="px-1 text-xs text-muted">Suas conversas ficam salvas aqui, mesmo se você fechar a página.</p>
    <div v-else class="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
      <section v-for="g in groups" :key="g.label">
        <h3 class="mb-1 px-2 text-xs font-medium text-dimmed">{{ g.label }}</h3>
        <ul class="space-y-0.5">
          <li v-for="c in g.items" :key="c.id">
            <button type="button"
              class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-150 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
              :class="c.id === current ? 'bg-elevated text-highlighted' : 'text-toned'"
              :aria-current="c.id === current ? 'page' : undefined"
              @click="emit('open', c.id)">
              <span class="min-w-0 flex-1 truncate">{{ c.title }}</span>
              <UIcon v-if="c.busy" name="i-lucide-loader-circle" class="size-3.5 shrink-0 animate-spin text-primary" aria-label="respondendo" />
              <span v-else class="num shrink-0 text-xs text-dimmed">{{ time(c.updatedAt) }}</span>
            </button>
          </li>
        </ul>
      </section>
    </div>
  </nav>
</template>

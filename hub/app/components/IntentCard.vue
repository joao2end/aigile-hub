<script setup lang="ts">
const props = defineProps<{ intent: Intent; questions?: number; position?: number; links?: number }>();
const status = computed(() => STATUS[props.intent.status]);
const dot: Record<string, string> = {
  neutral: 'bg-(--ui-text-dimmed)', info: 'bg-info', warning: 'bg-warning', secondary: 'bg-secondary', success: 'bg-success', error: 'bg-error', primary: 'bg-primary',
};
</script>

<template>
  <NuxtLink
    :to="`/intencoes/${intent.id}`"
    class="surface group block p-3 transition-shadow duration-150 hover:shadow-(--shadow-card-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
  >
    <div class="flex items-center justify-between gap-2 text-xs">
      <span class="num font-mono text-dimmed">{{ intent.id }}</span>
      <span v-if="position !== undefined && position >= 0" class="num text-muted">{{ position + 1 }}º na fila</span>
    </div>
    <p class="mt-1 text-sm font-medium leading-snug text-highlighted line-clamp-2 group-hover:text-primary">{{ intent.title }}</p>
    <p class="mt-2 flex items-center gap-1.5 text-xs text-toned">
      <span class="size-1.5 shrink-0 rounded-full" :class="dot[status?.color ?? 'neutral']" aria-hidden="true" />
      {{ statusText(intent) }}
    </p>
    <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-default pt-2 text-xs text-muted">
      <span v-if="intent.owner" class="inline-flex items-center gap-1" title="Quem constrói"><UIcon name="i-lucide-user" class="size-3.5" />{{ intent.owner }}</span>
      <span v-else-if="intent.requested_by" class="inline-flex items-center gap-1" title="Quem pediu"><UIcon name="i-lucide-briefcase" class="size-3.5" />{{ intent.requested_by }}</span>
      <span v-if="intent.approved_by" class="inline-flex items-center gap-1" title="Quem verificou"><UIcon name="i-lucide-search-check" class="size-3.5" />{{ intent.approved_by }}</span>
      <span v-if="intent.risk === 'high'" class="inline-flex items-center gap-1 text-error"><UIcon name="i-lucide-triangle-alert" class="size-3.5" />Risco alto</span>
      <span v-if="questions" class="inline-flex items-center gap-1 text-warning"><UIcon name="i-lucide-circle-help" class="size-3.5" />{{ questions }} {{ questions === 1 ? 'dúvida' : 'dúvidas' }}</span>
      <span v-if="links" class="inline-flex items-center gap-1" title="Pull requests"><UIcon name="i-lucide-git-pull-request" class="size-3.5" />{{ links }}</span>
      <span v-if="Number(intent.reopened) > 0" class="inline-flex items-center gap-1 text-warning"><UIcon name="i-lucide-undo-2" class="size-3.5" />{{ intent.reopened }} {{ Number(intent.reopened) === 1 ? 'recusa' : 'recusas' }}</span>
    </div>
  </NuxtLink>
</template>

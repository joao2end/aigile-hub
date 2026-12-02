<script setup lang="ts">
// The inline pieces of one Markdown line, as MarkdownText splits them.
defineProps<{ parts: { t?: string; b?: string; i?: string; c?: string; href?: string; label?: string }[] }>();
</script>

<template>
  <template v-for="(s, k) in parts" :key="k"><strong v-if="s.b" class="font-semibold text-highlighted">{{ s.b }}</strong><em v-else-if="s.i">{{ s.i }}</em><code v-else-if="s.c" class="rounded bg-elevated px-1 font-mono text-[0.85em]">{{ s.c }}</code><a v-else-if="s.href" :href="s.href" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">{{ s.label }}</a><template v-else>{{ s.t }}</template></template>
</template>

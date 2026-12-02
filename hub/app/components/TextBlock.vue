<script setup lang="ts">
// A hub text (intent section, harness, brief) rendered as Markdown, or "vazio" when there is none.
defineProps<{ text?: string }>();
</script>

<template>
  <MarkdownText v-if="text?.trim()" :text="text" />
  <p v-else class="text-sm text-dimmed italic">vazio</p>
</template>

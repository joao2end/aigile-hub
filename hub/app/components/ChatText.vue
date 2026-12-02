<script setup lang="ts">
// The model's answer, rendered with the hub's Markdown renderer (elements only, never raw HTML).
defineProps<{ text: string }>();
</script>

<template>
  <MarkdownText :text="text" />
</template>

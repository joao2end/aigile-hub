<script setup lang="ts">
// One sentence under each page title: what this page is for, in plain words.
defineProps<{ text: string }>();
</script>

<template>
  <p class="mb-5 max-w-3xl text-sm text-muted">{{ text }}</p>
</template>

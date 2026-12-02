<script setup lang="ts">
// One line per item: the hub's tools take lists (acceptance examples, out of scope, ids).
const model = defineModel<string[]>({ default: () => [] });
defineProps<{ placeholder?: string; rows?: number }>();
const text = computed({
  get: () => model.value.join('\n'),
  set: (v: string) => { model.value = v.split('\n').map((s) => s.trim()).filter(Boolean); },
});
</script>

<template>
  <UTextarea v-model.lazy="text" :rows="rows ?? 3" autoresize :placeholder="placeholder" class="w-full" />
</template>

<script setup lang="ts">
// "How did it get to this number": a tooltip with the calculation behind a value. Wraps the value
// (default slot) or, with no slot, shows a small info icon. The explanation goes in #how.
defineProps<{ label?: string }>();
</script>

<template>
  <UTooltip :delay-duration="150" :content="{ side: 'top', align: 'start' }" :ui="{ content: 'h-auto max-w-80 flex-col items-start gap-1 whitespace-normal px-3 py-2 text-xs leading-relaxed' }">
    <span class="inline-flex cursor-help items-center gap-1 decoration-dotted underline-offset-4 hover:underline" tabindex="0" :aria-label="label ?? 'Como chegou a este valor'">
      <slot><UIcon name="i-lucide-info" class="size-3.5 text-dimmed" /></slot>
    </span>
    <template #content><slot name="how" /></template>
  </UTooltip>
</template>

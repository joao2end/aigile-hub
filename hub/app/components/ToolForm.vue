<script setup lang="ts">
// A form built from a tool's input schema: the same schema an AI assistant receives over MCP.
interface Tool { name: string; description: string; actor?: string; inputSchema: { properties: Record<string, any>; required?: string[] } }
const props = defineProps<{ tool: Tool }>();
const emit = defineEmits<{ done: [result: { ok: boolean; text: string }] }>();
const { call, busy } = useCall();
const values = reactive<Record<string, any>>({});
const fields = computed(() => Object.entries(props.tool.inputSchema.properties ?? {})
  .filter(([name]) => name !== props.tool.actor)
  .map(([name, p]) => ({ name, ...p, required: props.tool.inputSchema.required?.includes(name) })));
watch(() => props.tool.name, () => { for (const k of Object.keys(values)) delete values[k]; });

function parse(f: any, v: any) {
  if (v === undefined || v === '') return undefined;
  if (f.type === 'boolean') return v;
  if (f.type === 'array' && f.items?.type === 'object') { try { return JSON.parse(v); } catch { return v; } }
  return v;
}
async function submit() {
  const args = Object.fromEntries(fields.value.map((f) => [f.name, parse(f, values[f.name])]).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)));
  emit('done', await call(props.tool.name, args, { quiet: true }));
}
</script>

<template>
  <form class="space-y-4" @submit.prevent="submit">
    <p class="text-sm text-muted">{{ tool.description }}</p>
    <p v-if="tool.actor" class="text-xs text-dimmed"><UIcon name="i-lucide-user-check" class="mr-1 size-3.5 align-[-2px]" />O campo {{ tool.actor }} é preenchido pelo hub com o seu nome; ninguém registra em nome de outra pessoa.</p>
    <UFormField v-for="f in fields" :key="f.name" :label="f.name" :required="f.required" :help="f.description">
      <USelect v-if="f.enum" v-model="values[f.name]" :items="f.enum" class="w-full" />
      <USwitch v-else-if="f.type === 'boolean'" v-model="values[f.name]" />
      <ListInput v-else-if="f.type === 'array' && f.items?.type !== 'object'" v-model="values[f.name]" :rows="2" placeholder="Um por linha" />
      <UTextarea v-else-if="f.type === 'array'" v-model="values[f.name]" :rows="3" autoresize placeholder="JSON" class="w-full font-mono" />
      <UTextarea v-else v-model="values[f.name]" :rows="1" autoresize class="w-full" />
    </UFormField>
    <UButton type="submit" icon="i-lucide-play" :label="`Chamar ${tool.name}`" :loading="busy" />
  </form>
</template>

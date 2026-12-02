<script setup lang="ts">
// The interface spec of an intent: Figma frames, Figma prototypes and other prototype links.
// Each Figma link shows the screen: the frame rendered as an image when the hub has a Figma token
// (name and image come from the server), otherwise Figma's own embed, loaded when it scrolls into
// view. With the image, the embed is one click away, to interact with the prototype.
interface DesignRef {
  id: string; at: string; by: string; intent: string; label: string; url: string;
  kind: string; file_key: string; node_id: string; embed: string;
}

const props = defineProps<{ intentId: string; designs: DesignRef[]; touchesUi: boolean; editable: boolean }>();
const emit = defineEmits<{ changed: [] }>();
const { call, busy } = useCall();

const KIND: Record<string, string> = { 'figma-design': 'Frame', 'figma-proto': 'Protótipo', 'figma-make': 'Figma Make', 'figma-board': 'FigJam', 'figma-slides': 'Slides', prototype: 'Protótipo' };
const isFigma = (d: DesignRef) => d.kind.startsWith('figma-');

type Preview = { available: boolean; name?: string; thumbnail?: string };
const interactive = ref<Record<string, boolean>>({});
const previews = ref<Record<string, Preview>>({});
const requested = new Set<string>();
watch(() => props.designs, (list) => {
  for (const d of list) {
    if (!d.file_key || requested.has(d.id)) continue;
    requested.add(d.id);
    $fetch<Preview>('/api/designs/preview', { query: { fileKey: d.file_key, nodeId: d.node_id } })
      .then((p) => { previews.value[d.id] = p; })
      .catch(() => { previews.value[d.id] = { available: false }; });
  }
}, { immediate: true });
/** What the card shows: 'loading' until the server answers, then the image, the embed or nothing. */
function view(d: DesignRef): 'loading' | 'image' | 'embed' | 'none' {
  if (!d.embed) return 'none';
  const p = previews.value[d.id];
  if (d.file_key && !p) return 'loading';
  if (p?.thumbnail && !interactive.value[d.id]) return 'image';
  return 'embed';
}

const showAdd = ref(false);
const link = reactive({ url: '', label: '' });
const canAttach = computed(() => link.url.trim().length > 0);
async function attach() {
  const r = await call('attach_design', { id: props.intentId, url: link.url, label: link.label || undefined });
  if (r.ok) { showAdd.value = false; link.url = ''; link.label = ''; emit('changed'); }
}

const removing = ref<DesignRef>();
const reason = ref('');
async function remove() {
  const r = await call('remove_design', { id: props.intentId, design: removing.value!.id, reason: reason.value });
  if (r.ok) { removing.value = undefined; reason.value = ''; emit('changed'); }
}
</script>

<template>
  <UCard :ui="{ header: 'py-3', body: 'py-4' }">
    <template #header>
      <div class="flex items-center justify-between gap-3">
        <div>
          <p class="font-medium text-highlighted">Spec de interface</p>
          <p class="text-xs text-muted">Frames e protótipos do Figma, ou outro protótipo, que dizem como a tela deve ficar.</p>
        </div>
        <UButton v-if="editable" size="sm" color="neutral" variant="outline" icon="i-lucide-link" label="Anexar link" @click="showAdd = true" />
      </div>
    </template>

    <div class="space-y-3">
      <UAlert v-if="touchesUi && !designs.length" color="warning" variant="subtle" icon="i-lucide-layout-template" title="Mexe na interface e ainda não tem spec" description="Ela só fica pronta com pelo menos um link de frame ou protótipo anexado." />
      <p v-else-if="!designs.length" class="text-sm text-dimmed">Nenhuma spec anexada. Intenções sem interface não precisam de uma.</p>

      <div v-for="d in designs" :key="d.id" class="rounded-lg border border-default p-3">
        <div class="flex items-start gap-3">
          <UIcon :name="isFigma(d) ? 'i-simple-icons-figma' : 'i-lucide-monitor-smartphone'" class="mt-0.5 size-5 shrink-0 text-muted" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">{{ d.label }}<span v-if="previews[d.id]?.name" class="font-normal text-muted"> · {{ previews[d.id]!.name }}</span></p>
            <p class="text-xs text-muted">
              {{ KIND[d.kind] ?? d.kind }}<template v-if="d.node_id"> · nó {{ d.node_id }}</template>
              · anexado por {{ d.by }} em {{ formatDate(d.at, true) }}
            </p>
          </div>
          <div class="flex shrink-0 gap-1">
            <UButton v-if="previews[d.id]?.thumbnail" size="xs" color="neutral" variant="ghost" :icon="interactive[d.id] ? 'i-lucide-image' : 'i-lucide-mouse-pointer-click'" :label="interactive[d.id] ? 'Imagem' : 'Interagir'" @click="interactive[d.id] = !interactive[d.id]" />
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-external-link" :to="d.url" target="_blank" rel="noopener" aria-label="Abrir em nova aba" />
            <UButton v-if="editable" size="xs" color="error" variant="ghost" icon="i-lucide-unlink" aria-label="Retirar spec" @click="removing = d" />
          </div>
        </div>
        <USkeleton v-if="view(d) === 'loading'" class="mt-3 h-80 w-full rounded" />
        <a v-else-if="view(d) === 'image'" :href="d.url" target="_blank" rel="noopener" class="mt-3 block overflow-hidden rounded border border-default bg-elevated" :title="`Abrir ${d.label} no Figma`">
          <img :src="previews[d.id]!.thumbnail" :alt="`Tela: ${previews[d.id]!.name ?? d.label}`" loading="lazy" class="mx-auto max-h-[36rem] w-auto object-contain">
        </a>
        <iframe v-else-if="view(d) === 'embed'" :src="d.embed" :title="`Prévia do Figma: ${d.label}`" class="mt-3 h-[32rem] w-full rounded border border-default bg-elevated" allowfullscreen loading="lazy" />
        <p v-if="view(d) === 'embed' && !previews[d.id]?.thumbnail" class="mt-1.5 text-xs text-dimmed">Em branco? O Figma só mostra a tela para quem tem acesso ao arquivo (link aberto ou login no Figma). Com <code>FIGMA_ACCESS_TOKEN</code> no hub, a tela aparece como imagem para todo o time.</p>
      </div>
    </div>

    <UModal v-model:open="showAdd" title="Anexar spec de interface" description="Link de um frame do Figma (com node-id), de um protótipo, do Figma Make ou de outro protótipo. Fica registrado quem anexou e quando.">
      <template #body>
        <div class="space-y-3">
          <UFormField label="Link" required><UInput v-model="link.url" type="url" placeholder="https://www.figma.com/design/…?node-id=12-34" class="w-full" /></UFormField>
          <UFormField label="Nome" help="Opcional. Por exemplo: Tela de cancelamento."><UInput v-model="link.label" class="w-full" /></UFormField>
        </div>
      </template>
      <template #footer><div class="flex w-full justify-end gap-2"><UButton label="Cancelar" color="neutral" variant="ghost" @click="showAdd = false" /><UButton label="Anexar" :loading="busy" :disabled="!canAttach" @click="attach" /></div></template>
    </UModal>
    <UModal :open="!!removing" title="Retirar spec de interface" description="O link sai da intenção; o registro de quem anexou continua no histórico." @update:open="(v: boolean) => { if (!v) removing = undefined; }">
      <template #body><UTextarea v-model="reason" :rows="2" autoresize placeholder="Motivo" class="w-full" /></template>
      <template #footer><div class="flex w-full justify-end gap-2"><UButton label="Cancelar" color="neutral" variant="ghost" @click="removing = undefined" /><UButton color="error" label="Retirar" :loading="busy" :disabled="!reason.trim()" @click="remove" /></div></template>
    </UModal>
  </UCard>
</template>

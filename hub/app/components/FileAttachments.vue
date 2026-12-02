<script setup lang="ts">
// Files attached to an intent or a meeting: prints, documents of the client, slides, recordings.
// The content goes to the hub's storage (MinIO / S3); the log keeps who attached what and when.
// Images show as thumbnails; every file opens through the hub, which checks who may see it.
export interface FileRef { id: string; name: string; mime?: string; size?: number; by: string; at: string }

const props = withDefaults(defineProps<{
  files: FileRef[];
  kind: 'intent' | 'meeting';
  targetId: string;
  /** Takes new files. */
  editable?: boolean;
  /** Shows "Retirar" (team only: the tool remove_file). */
  removable?: boolean;
  /** Without the card around it, inside another section. */
  bare?: boolean;
  title?: string;
  hint?: string;
}>(), { editable: true, removable: true, bare: false, title: 'Arquivos', hint: '' });
const emit = defineEmits<{ changed: [] }>();
const toast = useToast();
const { call, busy } = useCall();
const project = useProjectSlug();

const href = (f: FileRef, download = false) => `/api/files/${encodeURIComponent(f.id)}?${new URLSearchParams({ ...(project.value ? { project: project.value } : {}), ...(download ? { download: '1' } : {}) })}`;
const isImage = (f: FileRef) => /^image\/(png|jpeg|gif|webp)$/i.test(f.mime ?? '');
function icon(f: FileRef) {
  const t = f.mime ?? '';
  if (t.startsWith('image/')) return 'i-lucide-file-image';
  if (t === 'application/pdf') return 'i-lucide-file-text';
  if (t.startsWith('audio/')) return 'i-lucide-file-audio';
  if (t.startsWith('video/')) return 'i-lucide-file-video';
  if (/sheet|excel|csv/.test(t)) return 'i-lucide-file-spreadsheet';
  if (/zip|compressed|tar/.test(t)) return 'i-lucide-file-archive';
  return 'i-lucide-file';
}
function size(bytes?: number) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const input = ref<HTMLInputElement>();
const uploading = ref(false);
const dragging = ref(false);
async function upload(list: FileList | File[] | null | undefined) {
  const chosen = [...(list ?? [])];
  if (!chosen.length || uploading.value) return;
  const body = new FormData();
  body.append('kind', props.kind);
  body.append('id', props.targetId);
  for (const f of chosen) body.append('file', f, f.name);
  uploading.value = true;
  try {
    const r = await $fetch<{ ok: boolean; text: string }>('/api/files', { method: 'POST', body });
    toast.add({ title: 'Registrado no hub', description: r.text.split('\n')[0], color: 'success', icon: 'i-lucide-paperclip', duration: 4000 });
    emit('changed');
  } catch (err: any) {
    toast.add({ title: 'O hub recusou o arquivo', description: err?.data?.statusMessage ?? err?.statusMessage ?? err?.message, color: 'error', icon: 'i-lucide-shield-alert', duration: 9000 });
  } finally {
    uploading.value = false;
    if (input.value) input.value.value = '';
  }
}
function onDrop(e: DragEvent) {
  dragging.value = false;
  if (props.editable) upload(e.dataTransfer?.files);
}

const removing = ref<FileRef>();
const reason = ref('');
async function remove() {
  const r = await call('remove_file', { file: removing.value!.id, reason: reason.value });
  if (r.ok) { removing.value = undefined; reason.value = ''; emit('changed'); }
}
</script>

<template>
  <component :is="bare ? 'div' : 'section'" :class="bare ? '' : 'rounded-lg border border-default'">
    <div class="flex items-center justify-between gap-3" :class="bare ? 'mb-2' : 'border-b border-default px-4 py-3'">
      <div class="min-w-0">
        <p :class="bare ? 'flex items-center gap-2 text-sm font-medium text-highlighted' : 'font-medium text-highlighted'">
          <UIcon v-if="bare" name="i-lucide-paperclip" class="size-4 text-primary" />{{ title }}
          <span v-if="files.length" class="num ml-1 text-xs font-normal text-muted">{{ files.length }}</span>
        </p>
        <p v-if="hint && !bare" class="text-xs text-muted">{{ hint }}</p>
      </div>
      <UButton v-if="editable" size="sm" color="neutral" variant="outline" icon="i-lucide-paperclip" :label="uploading ? 'Enviando…' : 'Anexar arquivo'" :loading="uploading" @click="input?.click()" />
      <input ref="input" type="file" multiple class="sr-only" tabindex="-1" aria-hidden="true" @change="upload(($event.target as HTMLInputElement).files)">
    </div>

    <div
      :class="bare ? '' : 'p-4'"
      @dragover.prevent="editable && (dragging = true)"
      @dragleave.prevent="dragging = false"
      @drop.prevent="onDrop"
    >
      <ul v-if="files.length" class="grid gap-2 sm:grid-cols-2">
        <li v-for="f in files" :key="f.id" class="group flex min-w-0 items-center gap-3 rounded-md border border-default p-2">
          <a :href="href(f)" target="_blank" rel="noopener" class="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded bg-elevated" :aria-label="`Abrir ${f.name}`">
            <img v-if="isImage(f)" :src="href(f)" :alt="f.name" loading="lazy" class="size-full object-cover">
            <UIcon v-else :name="icon(f)" class="size-6 text-muted" />
          </a>
          <div class="min-w-0 flex-1">
            <a :href="href(f)" target="_blank" rel="noopener" class="block truncate text-sm font-medium hover:text-primary hover:underline" :title="f.name">{{ f.name }}</a>
            <p class="truncate text-xs text-muted">{{ size(f.size) }} · {{ f.by }} · {{ formatDate(f.at, true) }}</p>
          </div>
          <div class="flex shrink-0">
            <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-download" :to="href(f, true)" external :aria-label="`Baixar ${f.name}`" />
            <UButton v-if="removable && editable" size="xs" color="error" variant="ghost" icon="i-lucide-trash-2" :aria-label="`Retirar ${f.name}`" @click="removing = f" />
          </div>
        </li>
      </ul>
      <button
        v-if="editable"
        type="button"
        class="mt-2 flex w-full items-center justify-center gap-2 rounded-md border border-dashed px-3 py-4 text-sm transition"
        :class="dragging ? 'border-primary bg-primary/5 text-primary' : 'border-default text-dimmed hover:border-primary/60 hover:text-muted'"
        :disabled="uploading"
        @click="input?.click()"
      >
        <UIcon name="i-lucide-upload" class="size-4" />
        {{ dragging ? 'Solte para anexar' : files.length ? 'Arraste mais arquivos para cá' : 'Arraste arquivos para cá ou clique para escolher' }}
      </button>
      <p v-else-if="!files.length" class="text-sm text-dimmed">Nenhum arquivo anexado.</p>
    </div>

    <UModal :open="!!removing" title="Retirar arquivo" description="O arquivo sai da lista; o registro de quem anexou continua no histórico." @update:open="(v: boolean) => { if (!v) removing = undefined; }">
      <template #body><UTextarea v-model="reason" :rows="2" autoresize placeholder="Motivo" class="w-full" /></template>
      <template #footer><div class="flex w-full justify-end gap-2"><UButton label="Cancelar" color="neutral" variant="ghost" @click="removing = undefined" /><UButton color="error" label="Retirar" :loading="busy" :disabled="!reason.trim()" @click="remove" /></div></template>
    </UModal>
  </component>
</template>

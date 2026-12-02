<script setup lang="ts">
import type { FileRef } from '~/components/FileAttachments.vue';

interface ClientView {
  name: string;
  today: string;
  intents: { id: string; title: string; status: string; approved: boolean; files: FileRef[]; takesFiles: boolean; created?: string; accepted?: string; draft?: 'confirm' | 'confirmed' | 'preparing'; confirmedBefore?: boolean; sections: Record<string, string> }[];
  questions: { id: string; question: string; options?: string[]; intent?: string; at: string }[];
  history: HubEvent[];
}
const { data, refresh } = await useFetch<ClientView>('/api/client');
const { call, busy } = useCall();

const toAccept = computed(() => (data.value?.intents ?? []).filter((i) => i.status === 'verifying' && i.approved));
const toConfirm = computed(() => (data.value?.intents ?? []).filter((i) => i.draft === 'confirm'));
const inProgress = computed(() => (data.value?.intents ?? []).filter((i) => (i.status === 'draft' && i.draft !== 'confirm') || ['ready', 'building'].includes(i.status) || (i.status === 'verifying' && !i.approved)));
const openFiles = ref<string>();
const DRAFT_STATUS: Record<string, string> = { confirmed: 'Confirmado, esperando a fila', preparing: 'O time está escrevendo os exemplos' };
const done = computed(() => (data.value?.intents ?? []).filter((i) => i.status === 'accepted'));

const CLIENT_STATUS: Record<string, string> = { draft: 'Esperando sua confirmação', ready: 'Na fila', building: 'Em construção', verifying: 'Em verificação pelo time', accepted: 'Aceito' };

async function act(tool: string, args: Record<string, unknown>) {
  const r = await call(tool, args);
  if (r.ok) await refresh();
  return r;
}
const answers = reactive<Record<string, string>>({});
const corrections = reactive<Record<string, string>>({});
const rejection = reactive<Record<string, string>>({});
const showReject = ref<string>();
const showNew = ref(false);
const req = reactive({ title: '', problem: '', examples: [] as string[] });
async function newRequest() {
  const r = await act('new_request', { ...req, examples: req.examples.length ? req.examples : undefined });
  if (r.ok) { Object.assign(req, { title: '', problem: '', examples: [] }); showNew.value = false; }
}
</script>

<template>
  <UDashboardPanel id="cliente">
    <template #header>
      <UDashboardNavbar :title="`Olá, ${data?.name ?? ''}`">
        <template #leading><UDashboardSidebarCollapse /></template>
        <template #right><UButton data-tour="novo-pedido" icon="i-lucide-plus" label="Novo pedido" @click="showNew = true" /></template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div v-if="data" class="mx-auto max-w-4xl space-y-6">
        <p class="text-sm text-muted">Aqui você aceita entregas, confirma pedidos e responde dúvidas do time, sem esperar a próxima Conversa. O mesmo canal funciona pelo seu assistente de IA (página Tokens de IA).</p>

        <section v-if="toAccept.length" class="space-y-3">
          <h2 class="flex items-center gap-2 font-semibold text-highlighted"><UIcon name="i-lucide-handshake" class="text-primary" />Esperando seu aceite</h2>
          <UCard v-for="i in toAccept" :key="i.id">
            <template #header><p class="font-medium">{{ i.title }} <span class="font-mono text-xs text-dimmed">{{ i.id }}</span></p></template>
            <div class="space-y-3">
              <div v-if="i.sections['Como ver']"><p class="text-xs font-medium uppercase text-dimmed">Como ver</p><TextBlock :text="i.sections['Como ver']" /></div>
              <div><p class="text-xs font-medium uppercase text-dimmed">O que foi combinado</p><TextBlock :text="i.sections['Exemplos de aceite']" /></div>
            </div>
            <template #footer>
              <div class="flex flex-wrap gap-2">
                <UButton icon="i-lucide-check" label="Aceitar" color="success" :loading="busy" @click="act('accept_delivery', { id: i.id })" />
                <UButton icon="i-lucide-x" label="Recusar" color="error" variant="soft" @click="showReject = i.id" />
              </div>
            </template>
          </UCard>
        </section>

        <section v-if="data.questions.length" class="space-y-3">
          <h2 class="flex items-center gap-2 font-semibold text-highlighted"><UIcon name="i-lucide-circle-help" class="text-warning" />Dúvidas do time</h2>
          <UCard v-for="q in data.questions" :key="q.id">
            <p class="text-sm font-medium">{{ q.question }}</p>
            <p v-if="q.intent" class="text-xs text-dimmed">sobre {{ q.intent }}</p>
            <div class="mt-3 flex flex-col gap-2 sm:flex-row">
              <UInput v-model="answers[q.id]" placeholder="Sua resposta" class="flex-1" />
              <UButton label="Responder" :disabled="!answers[q.id]" :loading="busy" @click="act('answer', { question_id: q.id, answer: answers[q.id] })" />
            </div>
          </UCard>
        </section>

        <section v-if="toConfirm.length" class="space-y-3">
          <h2 class="flex items-center gap-2 font-semibold text-highlighted"><UIcon name="i-lucide-user-check" class="text-primary" />Confirme o que entendemos</h2>
          <UCard v-for="i in toConfirm" :key="i.id">
            <template #header><p class="font-medium">{{ i.title }} <span class="font-mono text-xs text-dimmed">{{ i.id }}</span></p></template>
            <TextBlock :text="i.sections.Problema" />
            <p v-if="i.confirmedBefore" class="mt-3 text-sm text-warning">Você já tinha confirmado este pedido, mas o time mudou os exemplos depois. Confira a versão nova.</p>
            <p class="mt-3 text-xs font-medium uppercase text-dimmed">Exemplos de aceite</p>
            <TextBlock :text="i.sections['Exemplos de aceite']" />
            <template #footer>
              <div class="flex flex-col gap-2 sm:flex-row">
                <UButton icon="i-lucide-check" label="Está certo" :loading="busy" @click="act('confirm_request', { id: i.id, ok: true })" />
                <UInput v-model="corrections[i.id]" placeholder="Ou diga o que corrigir" class="flex-1" />
                <UButton color="warning" variant="soft" label="Pedir correção" :disabled="!corrections[i.id]" @click="act('confirm_request', { id: i.id, ok: false, correction: corrections[i.id] })" />
              </div>
            </template>
          </UCard>
        </section>

        <section class="space-y-3">
          <h2 class="font-semibold text-highlighted">Seus pedidos</h2>
          <div class="divide-y divide-default rounded-lg border border-default">
            <div v-for="i in [...inProgress, ...done]" :key="i.id" class="p-3">
              <div class="flex items-center gap-3">
                <UIcon :name="STATUS[i.status]?.icon ?? 'i-lucide-dot'" class="size-4 text-primary" />
                <p class="min-w-0 flex-1 truncate text-sm">{{ i.title }} <span class="font-mono text-xs text-dimmed">{{ i.id }}</span></p>
                <UButton v-if="i.files.length || i.takesFiles" size="xs" color="neutral" variant="ghost" icon="i-lucide-paperclip" :label="i.files.length ? String(i.files.length) : 'Anexar'" :aria-expanded="openFiles === i.id" :aria-label="`Arquivos de ${i.title}`" @click="openFiles = openFiles === i.id ? undefined : i.id" />
                <UBadge :label="(i.draft && DRAFT_STATUS[i.draft]) || CLIENT_STATUS[i.status] || i.status" :color="STATUS[i.status]?.color" variant="subtle" size="sm" />
              </div>
              <FileAttachments v-if="openFiles === i.id" kind="intent" :target-id="i.id" :files="i.files" :editable="i.takesFiles" :removable="false" bare title="Arquivos do pedido" class="mt-3 pl-7" @changed="refresh" />
            </div>
            <p v-if="!inProgress.length && !done.length" class="p-4 text-center text-sm text-dimmed">Nada em andamento.</p>
          </div>
        </section>
      </div>

      <UModal :open="!!showReject" title="Recusar entrega" description="Diga o que não está como combinado; o item volta para a fila." @update:open="(v: boolean) => { if (!v) showReject = undefined }">
        <template #body><UTextarea v-model="rejection[showReject ?? '']" :rows="3" autoresize class="w-full" /></template>
        <template #footer><div class="flex w-full justify-end gap-2"><UButton label="Cancelar" color="neutral" variant="ghost" @click="showReject = undefined" /><UButton color="error" label="Recusar" :loading="busy" :disabled="!rejection[showReject ?? '']" @click="act('reject_delivery', { id: showReject, reason: rejection[showReject!] }).then((r) => { if (r.ok) showReject = undefined })" /></div></template>
      </UModal>
      <UModal v-model:open="showNew" title="Novo pedido" description="O time transforma o pedido em intenção e confirma com você os exemplos.">
        <template #body>
          <div class="space-y-3">
            <UFormField label="O que você precisa" required><UInput v-model="req.title" class="w-full" /></UFormField>
            <UFormField label="Por quê" required help="Quem precisa e o que acontece se não for feito."><UTextarea v-model="req.problem" :rows="3" autoresize class="w-full" /></UFormField>
            <UFormField label="Exemplos (opcional)" help="Um por linha: dado..., quando..., então..."><ListInput v-model="req.examples" :rows="2" /></UFormField>
          </div>
        </template>
        <template #footer><div class="flex w-full justify-end gap-2"><UButton label="Cancelar" color="neutral" variant="ghost" @click="showNew = false" /><UButton label="Enviar pedido" :loading="busy" @click="newRequest" /></div></template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>

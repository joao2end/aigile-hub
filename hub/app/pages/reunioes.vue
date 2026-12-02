<script setup lang="ts">
// Meetings outside the rites: what was discussed and what came out of each one. The page reads the
// shared state (the transcripts stay on the server until someone opens one) and acts through the
// same tools as the assistant: record_meeting and close_action. The outputs of a transcript are
// extracted in the chat, where the person confirms the list before anything is recorded.
import type { FileRef } from '~/components/FileAttachments.vue';

const { data: state, refresh } = await useHubState();
const { me } = useMe();
const { call, busy } = useCall();
const route = useRoute();
const agentDraft = useAgentDraft();
const { reset: newChat } = useAgentChat();

const same = (a?: string, b?: string) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
const events = computed(() => state.value?.events ?? []);
const answers = computed(() => new Map(events.value.filter((e) => e.type === 'answer').map((e) => [e.question as string, e])));
const closed = computed(() => new Map(events.value.filter((e) => e.type === 'action_done').map((e) => [e.action as string, e])));
const intentsById = computed(() => new Map((state.value?.intents ?? []).map((i) => [i.id, i])));

/** A meeting with what it produced and the state each output has now. */
interface MeetingView extends HubEvent {
  decisions: HubEvent[];
  questions: (HubEvent & { answer?: HubEvent })[];
  actions: (HubEvent & { done?: HubEvent })[];
  intents: Intent[];
  files: FileRef[];
}

const removedFiles = computed(() => new Set(events.value.filter((e) => e.type === 'file_removed').map((e) => e.file)));
const meetings = computed<MeetingView[]>(() => events.value.filter((e) => e.type === 'meeting').map((m): MeetingView => {
  const of = (type: string) => events.value.filter((e) => e.type === type && e.meeting === m.meeting);
  return {
    ...m,
    decisions: of('decision'),
    questions: of('question').map((q) => ({ ...q, answer: answers.value.get(q.id) })),
    actions: of('action').map((a) => ({ ...a, done: closed.value.get(a.id) })),
    intents: of('intent_created').map((e) => intentsById.value.get(e.intent)).filter((i): i is Intent => Boolean(i)),
    files: of('file').filter((f) => !removedFiles.value.has(f.id)).map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.size, by: f.by, at: f.at })),
  };
}).sort((a, b) => String(b.held_on).localeCompare(String(a.held_on)) || b.at.localeCompare(a.at)));

const pending = computed(() => events.value.filter((e) => e.type === 'action' && !closed.value.has(e.id))
  .sort((a, b) => String(a.due ?? '9999').localeCompare(String(b.due ?? '9999'))));
const overdue = (a: HubEvent) => Boolean(a.due) && a.due < (state.value?.today ?? '');
const outputCount = (m: MeetingView) => m.decisions.length + m.questions.length + m.actions.length + m.intents.length;

const KIND: Record<string, { label: string; icon: string }> = {
  in_person: { label: 'Presencial', icon: 'i-lucide-users' },
  online: { label: 'Online', icon: 'i-lucide-video' },
};

// One meeting open at a time; ?m=M-003 opens it (links from "Para você" and from the check-in).
const open = ref<string | null>(typeof route.query.m === 'string' ? route.query.m.toUpperCase() : null);
watchEffect(() => { if (!open.value && meetings.value.length === 1) open.value = meetings.value[0]!.meeting; });

const transcript = reactive({ open: false, meeting: '', title: '', text: '', source: '', loading: false });
async function showTranscript(m: HubEvent) {
  Object.assign(transcript, { open: true, meeting: m.meeting, title: m.title, text: '', source: '', loading: true });
  try {
    const r = await $fetch<{ transcript: string; source: string }>(`/api/meetings/${encodeURIComponent(m.meeting)}`);
    Object.assign(transcript, { text: r.transcript, source: r.source });
  } catch {
    transcript.text = 'Não foi possível ler a transcrição.';
  } finally {
    transcript.loading = false;
  }
}

/** Hands the meeting to a new conversation in the chat: the assistant follows the `meeting` playbook and asks before recording. */
async function extract(m: HubEvent) {
  newChat();
  agentDraft.value = m.transcript_chars
    ? `Siga o roteiro meeting para a reunião ${m.meeting}: leia a transcrição e me proponha as decisões, as dúvidas, as pendências e as intenções, cada uma com o trecho que a sustenta. Só registre depois que eu confirmar.`
    : `Siga o roteiro meeting para acrescentar saídas à reunião ${m.meeting}. Ela não tem transcrição: vou contar o que foi decidido e o que ficou pendente.`;
  await navigateTo('/assistente');
}

async function closeAction(a: HubEvent) {
  const r = await call('close_action', { id: a.id });
  if (r.ok) await refresh();
}

// ---------- recording a meeting ----------
const showNew = ref(false);
const blank = () => ({ title: '', date: state.value?.today ?? '', kind: 'online', people: [] as string[], others: '', summary: '', transcript: '', source: '', consent: false });
const form = reactive(blank());
const peopleItems = computed(() => (state.value?.people ?? []).map((p) => p.name));
const participants = computed(() => [...new Set([...form.people, ...form.others.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)])]);
const hasTranscript = computed(() => Boolean(form.transcript.trim()));
const canSave = computed(() => form.title.trim() && form.summary.trim() && participants.value.length >= 2 && (!hasTranscript.value || form.consent));
function openNew() {
  Object.assign(form, blank(), { people: me.value?.person ? [me.value.person.name] : [] });
  showNew.value = true;
}
async function save() {
  const r = await call('record_meeting', {
    title: form.title.trim(), date: form.date || undefined, kind: form.kind, participants: participants.value, summary: form.summary.trim(),
    ...(hasTranscript.value ? { transcript: form.transcript, transcript_source: form.source.trim() || undefined } : {}),
  });
  if (!r.ok) return;
  showNew.value = false;
  await refresh();
  open.value = /Reunião (M-\d+)/.exec(r.text)?.[1] ?? open.value;
}
</script>

<template>
  <UDashboardPanel id="reunioes">
    <template #header>
      <UDashboardNavbar title="Reuniões">
        <template #leading><UDashboardSidebarCollapse /></template>
        <template #right><UButton icon="i-lucide-plus" label="Registrar reunião" data-tour="nova-reuniao" @click="openNew" /></template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <PageIntro text="Conversas sobre o projeto fora dos ritos, presenciais ou online. Cada uma entra na memória do time com o que foi discutido e com o que saiu dela: decisões, dúvidas, pendências e intenções." />

      <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div class="space-y-4">
          <section v-for="m in meetings" :key="m.id" class="surface p-5" :aria-labelledby="`reuniao-${m.meeting}`">
            <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <div class="min-w-0">
                <h2 :id="`reuniao-${m.meeting}`" class="text-base font-semibold text-highlighted"><span class="num mr-2 font-mono text-xs font-normal text-dimmed">{{ m.meeting }}</span>{{ m.title }}</h2>
                <p class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  <span class="inline-flex items-center gap-1"><UIcon :name="KIND[m.kind]?.icon ?? 'i-lucide-users'" class="size-3.5" />{{ KIND[m.kind]?.label ?? m.kind }}</span>
                  <span aria-hidden="true">·</span><span>{{ formatDate(m.held_on) }}</span>
                  <span aria-hidden="true">·</span><span>{{ (m.participants ?? []).join(', ') }}</span>
                </p>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <UBadge v-if="m.files.length" :label="m.files.length === 1 ? '1 arquivo' : `${m.files.length} arquivos`" icon="i-lucide-paperclip" size="sm" variant="soft" color="neutral" />
                <UBadge v-if="m.transcript_chars" label="Com transcrição" icon="i-lucide-file-text" size="sm" variant="soft" color="neutral" />
              </div>
            </div>

            <p class="mt-3 max-w-3xl text-sm text-default">{{ m.summary }}</p>

            <dl class="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              <div v-for="c in [{ n: m.decisions.length, one: 'decisão', many: 'decisões' }, { n: m.questions.length, one: 'dúvida', many: 'dúvidas' }, { n: m.actions.length, one: 'pendência', many: 'pendências' }, { n: m.intents.length, one: 'intenção', many: 'intenções' }]" :key="c.one" class="flex items-baseline gap-1.5">
                <dd class="num font-semibold" :class="c.n ? 'text-highlighted' : 'text-dimmed'">{{ c.n }}</dd>
                <dt class="text-muted">{{ c.n === 1 ? c.one : c.many }}</dt>
              </div>
            </dl>

            <div v-if="open === m.meeting" class="mt-4 space-y-5 border-t border-default pt-4">
              <div v-if="m.decisions.length">
                <h3 class="flex items-center gap-2 text-sm font-medium text-highlighted"><UIcon name="i-lucide-gavel" class="size-4 text-primary" />Decisões</h3>
                <ul class="mt-2 space-y-3 text-sm">
                  <li v-for="d in m.decisions" :key="d.id">
                    <p><span class="font-medium text-highlighted">{{ d.title }}:</span> {{ d.decision }}<span v-if="d.why" class="text-muted"> (porque {{ d.why }})</span></p>
                    <p class="text-xs text-muted">Decidido por {{ d.by }}<span v-if="d.recorded_by"> · registrado por {{ d.recorded_by }}</span><span v-if="d.intent"> · <NuxtLink :to="`/intencoes/${d.intent}`" class="text-primary hover:underline">{{ d.intent }}</NuxtLink></span></p>
                    <blockquote v-if="d.quote" class="mt-1 border-l-2 border-default pl-3 text-xs text-muted">“{{ d.quote }}”</blockquote>
                  </li>
                </ul>
              </div>

              <div v-if="m.questions.length">
                <h3 class="flex items-center gap-2 text-sm font-medium text-highlighted"><UIcon name="i-lucide-circle-help" class="size-4 text-primary" />Dúvidas</h3>
                <ul class="mt-2 space-y-3 text-sm">
                  <li v-for="q in m.questions" :key="q.id">
                    <p>{{ q.question }} <UBadge :label="q.answer ? 'Respondida' : 'Aberta'" size="sm" variant="soft" :color="q.answer ? 'success' : 'warning'" class="ml-1 align-middle" /></p>
                    <p class="text-xs text-muted">Para {{ q.to }}<span v-if="q.answer"> · {{ q.answer.by }} respondeu: {{ q.answer.answer }}</span></p>
                    <blockquote v-if="q.quote" class="mt-1 border-l-2 border-default pl-3 text-xs text-muted">“{{ q.quote }}”</blockquote>
                  </li>
                </ul>
              </div>

              <div v-if="m.actions.length">
                <h3 class="flex items-center gap-2 text-sm font-medium text-highlighted"><UIcon name="i-lucide-list-checks" class="size-4 text-primary" />Pendências</h3>
                <ul class="mt-2 space-y-3 text-sm">
                  <li v-for="a in m.actions" :key="a.id" class="flex items-start justify-between gap-3">
                    <div class="min-w-0">
                      <p :class="a.done ? 'text-muted line-through' : ''">{{ a.what }}</p>
                      <p class="text-xs text-muted">{{ a.owner }}<span v-if="a.due"> · até {{ formatDate(a.due) }}</span><span v-if="a.done"> · feita em {{ formatDate(a.done.at) }} por {{ a.done.by }}<template v-if="a.done.note">: {{ a.done.note }}</template></span><span v-else-if="overdue(a)" class="text-error"> · vencida</span></p>
                      <blockquote v-if="a.quote" class="mt-1 border-l-2 border-default pl-3 text-xs text-muted">“{{ a.quote }}”</blockquote>
                    </div>
                    <UButton v-if="!a.done" size="xs" color="neutral" variant="outline" icon="i-lucide-check" label="Marcar como feita" :loading="busy" class="shrink-0" @click="closeAction(a)" />
                  </li>
                </ul>
              </div>

              <div v-if="m.intents.length">
                <h3 class="flex items-center gap-2 text-sm font-medium text-highlighted"><UIcon name="i-lucide-lightbulb" class="size-4 text-primary" />Intenções</h3>
                <ul class="mt-2 space-y-2 text-sm">
                  <li v-for="i in m.intents" :key="i.id" class="flex flex-wrap items-center gap-2">
                    <NuxtLink :to="`/intencoes/${i.id}`" class="text-primary hover:underline"><span class="num font-mono text-xs">{{ i.id }}</span> {{ i.title }}</NuxtLink>
                    <UBadge :label="statusText(i)" size="sm" variant="soft" :color="STATUS[i.status]?.color ?? 'neutral'" />
                    <span class="text-xs text-muted">pedido por {{ i.requested_by }}</span>
                  </li>
                </ul>
              </div>

              <FileAttachments kind="meeting" :target-id="m.meeting" :files="m.files" bare title="Arquivos da reunião" @changed="refresh" />

              <p v-if="!outputCount(m)" class="text-sm text-muted">Só o resumo{{ m.transcript_chars ? ' e a transcrição entraram' : ' entrou' }} na memória. As decisões, dúvidas, pendências e intenções ainda não foram registradas.</p>
            </div>

            <div class="mt-4 flex flex-wrap items-center gap-2">
              <UButton size="sm" color="neutral" variant="ghost" :icon="open === m.meeting ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" :label="open === m.meeting ? 'Recolher' : 'Ver o que saiu dela'" :aria-expanded="open === m.meeting" @click="open = open === m.meeting ? null : m.meeting" />
              <UButton v-if="m.transcript_chars" size="sm" color="neutral" variant="ghost" icon="i-lucide-file-text" label="Ler a transcrição" @click="showTranscript(m)" />
              <UButton size="sm" :variant="outputCount(m) ? 'ghost' : 'solid'" :color="outputCount(m) ? 'neutral' : 'primary'" icon="i-lucide-wand-sparkles" :label="m.transcript_chars ? 'Extrair saídas com o Assistente' : 'Acrescentar saídas pelo Assistente'" class="sm:ml-auto" @click="extract(m)" />
            </div>
            <p class="mt-2 text-xs text-dimmed">Registrada por {{ m.by }} em {{ formatDate(m.at, true) }} · <span class="font-mono">{{ m.id }}</span></p>
          </section>

          <UEmpty v-if="!meetings.length" icon="i-lucide-users" title="Nenhuma reunião registrada"
            description="Quando o time ou o cliente conversar sobre o projeto fora dos ritos, registre aqui o que foi discutido. Com a transcrição, o Assistente propõe as saídas e você confirma."
            :actions="[{ label: 'Registrar reunião', icon: 'i-lucide-plus', onClick: openNew }]" />
        </div>

        <aside class="space-y-4">
          <section class="surface p-5" aria-labelledby="pendencias">
            <div class="flex items-baseline justify-between gap-3">
              <h2 id="pendencias" class="text-base font-semibold text-highlighted">Pendências abertas</h2>
              <span class="num text-sm text-muted">{{ pending.length }}</span>
            </div>
            <ul v-if="pending.length" class="mt-3 divide-y divide-default text-sm">
              <li v-for="a in pending" :key="a.id" class="flex items-start gap-2 py-2.5">
                <div class="min-w-0 flex-1">
                  <p>{{ a.what }}</p>
                  <p class="text-xs text-muted"><span :class="same(a.owner, me?.person?.name) ? 'font-medium text-highlighted' : ''">{{ a.owner }}</span><span v-if="a.due" :class="overdue(a) ? 'text-error' : ''"> · até {{ formatDate(a.due) }}<template v-if="overdue(a)"> (vencida)</template></span><span v-if="a.meeting"> · <button type="button" class="text-primary hover:underline" @click="open = a.meeting">{{ a.meeting }}</button></span></p>
                </div>
                <UTooltip text="Marcar como feita"><UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-check" aria-label="Marcar como feita" :loading="busy" @click="closeAction(a)" /></UTooltip>
              </li>
            </ul>
            <p v-else class="mt-3 text-sm text-muted">Nenhuma pendência em aberto.</p>
            <p class="mt-3 text-xs text-dimmed">Cada pessoa vê as suas no check-in e na visão do trabalho.</p>
          </section>

          <section class="surface p-5 text-sm" aria-labelledby="como-funciona">
            <h2 id="como-funciona" class="text-base font-semibold text-highlighted">Como funciona</h2>
            <ol class="mt-3 list-decimal space-y-2 pl-4 text-muted marker:text-dimmed">
              <li>Registre a reunião com o resumo. Se ela foi gravada, cole a transcrição.</li>
              <li>O Assistente lê o texto e propõe decisões, dúvidas, pendências e intenções, cada uma com o trecho em que foi dita.</li>
              <li>Você confirma ou corrige. Só então o hub grava.</li>
            </ol>
            <p class="mt-3 text-xs text-dimmed">O hub recusa trecho que não está na transcrição e decisão de quem não estava na reunião. Intenção nascida aqui entra em rascunho, como qualquer outra.</p>
          </section>
        </aside>
      </div>

      <UModal v-model:open="showNew" title="Registrar reunião" description="Uma conversa sobre o projeto fora dos ritos." :ui="{ content: 'sm:max-w-2xl' }">
        <template #body>
          <div class="space-y-4">
            <UFormField label="Assunto" required><UInput v-model="form.title" class="w-full" placeholder="Ex.: Prazo de cancelamento" /></UFormField>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Dia"><UInput v-model="form.date" type="date" :max="state?.today" class="w-full" /></UFormField>
              <UFormField label="Como foi"><USelect v-model="form.kind" :items="[{ label: 'Online', value: 'online' }, { label: 'Presencial', value: 'in_person' }]" class="w-full" /></UFormField>
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Quem participou" required help="Pelo menos duas pessoas."><USelectMenu v-model="form.people" multiple :items="peopleItems" placeholder="Pessoas do hub" class="w-full" /></UFormField>
              <UFormField label="Outras pessoas" help="Quem não está no hub, separadas por vírgula."><UInput v-model="form.others" class="w-full" placeholder="Ex.: Paulo (jurídico)" /></UFormField>
            </div>
            <UFormField label="O que foi discutido" required help="De duas a cinco frases: o contexto de que alguém que não estava precisa.">
              <UTextarea v-model="form.summary" :rows="3" autoresize :maxrows="10" class="w-full" />
            </UFormField>
            <UFormField label="Transcrição" help="Opcional. O texto como o gravador entregou; ele fica guardado como fonte do que for registrado.">
              <UTextarea v-model="form.transcript" :rows="5" :maxrows="14" autoresize class="w-full font-mono text-xs" placeholder="Cole aqui o texto da reunião" />
            </UFormField>
            <template v-if="hasTranscript">
              <UFormField label="De onde veio o texto"><UInput v-model="form.source" class="w-full" placeholder="Ex.: transcrição automática da chamada" /></UFormField>
              <UCheckbox v-model="form.consent" label="Quem participou foi avisado de que a reunião era gravada" />
            </template>
            <p class="text-xs text-muted">As decisões, dúvidas, pendências e intenções entram depois, pelo Assistente: ele propõe a lista e você confirma antes de gravar.</p>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancelar" color="neutral" variant="ghost" @click="showNew = false" />
            <UButton label="Registrar" icon="i-lucide-save" :loading="busy" :disabled="!canSave" @click="save" />
          </div>
        </template>
      </UModal>

      <UModal v-model:open="transcript.open" :title="`Transcrição de ${transcript.meeting}`" :description="transcript.title" :ui="{ content: 'sm:max-w-3xl' }">
        <template #body>
          <p v-if="transcript.loading" class="flex items-center gap-2 text-sm text-muted"><UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />Lendo a transcrição…</p>
          <template v-else>
            <p v-if="transcript.source" class="mb-3 text-xs text-muted">Origem: {{ transcript.source }}</p>
            <pre class="max-h-[60vh] overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-elevated/50 p-3 font-mono text-xs leading-relaxed text-default">{{ transcript.text }}</pre>
          </template>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>

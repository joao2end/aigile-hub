<script setup lang="ts">
interface Version { intentId: string; version: number; data: Intent; savedBy: string | null; via: string; at: string }
interface Link { id: number; repo: string; kind: string; ref: string; sha: string | null; title: string | null; url: string | null; state: string | null; author: string | null; at: string }
interface Design { id: string; at: string; by: string; intent: string; label: string; url: string; kind: string; file_key: string; node_id: string; embed: string }
interface Attached { id: string; name: string; mime?: string; size?: number; by: string; at: string }
interface Detail { intent: Intent; versions: Version[]; links: Link[]; events: HubEvent[]; designs: Design[]; files: Attached[]; queuePosition: number }

const route = useRoute();
const id = computed(() => String(route.params.id).toUpperCase());
const { data, refresh, error } = await useFetch<Detail>(() => `/api/intents/${id.value}`);
const { data: state, refresh: refreshState } = await useHubState();
const { me } = useMe();
const { call, busy } = useCall();

const intent = computed(() => data.value?.intent);
const same = (a?: string, b?: string) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
const isOwner = computed(() => same(intent.value?.owner, me.value?.person?.name));
const stageIndex = computed(() => {
  const s = intent.value ? stageOf(intent.value) : 'intencao';
  const i = STAGES.findIndex((x) => x.key === s);
  return intent.value?.status === 'accepted' ? STAGES.length : Math.max(i, 0);
});
const stepper = STAGES.map((s) => ({ title: s.label, description: s.hint, icon: s.icon }));
const questions = computed(() => (state.value?.openQuestions ?? []).filter((q) => q.intent === id.value));
const people = computed(() => (state.value?.people ?? []).map((p) => p.name));
const touchesUi = computed(() => intent.value?.ui === 'yes');
const missingSpec = computed(() => touchesUi.value && !data.value?.designs.length);
const refreshAll = () => Promise.all([refresh(), refreshState()]);

async function run(tool: string, args: Record<string, unknown>) {
  const r = await call(tool, { id: id.value, ...args });
  if (r.ok) await Promise.all([refresh(), refreshState()]);
  return r;
}

// --- forms ---
const reason = ref('');
const override = ref('');
const evidence = ref('');
const demo = ref('');
const showDrop = ref(false);
const showBack = ref(false);
const showEdit = ref(false);
const showQuestion = ref(false);
const needsOverride = ref(false);

async function pull() {
  const r = await run('set_status', { status: 'building', ...(override.value ? { override_reason: override.value } : {}) });
  needsOverride.value = !r.ok && /terminar antes de começar/.test(r.text);
}
async function toVerify() {
  await run('set_status', { status: 'verifying', evidence: evidence.value || undefined, demo: demo.value || undefined });
}
async function drop() {
  const r = await run('set_status', { status: 'dropped', reason: reason.value });
  if (r.ok) { showDrop.value = false; reason.value = ''; }
}
async function back() {
  const r = await run('set_status', { status: 'building', reason: reason.value });
  if (r.ok) { showBack.value = false; reason.value = ''; }
}

const edit = reactive({ title: '', problem: '', examples: [] as string[], out_of_scope: [] as string[], risk: 'low', ui: '', reason: '' });
const listOf = (s?: string) => String(s ?? '').split('\n').map((l) => l.replace(/^\s*(\d+[.)]|[-*])\s+/, '').trim()).filter(Boolean);
function openEdit() {
  const i = intent.value!;
  Object.assign(edit, { title: i.title, problem: i.sections.Problema ?? '', examples: listOf(i.sections['Exemplos de aceite']), out_of_scope: listOf(i.sections['Fora do escopo']).filter((x) => x !== '(nada informado)'), risk: i.risk ?? 'low', ui: i.ui ?? '', reason: '' });
  showEdit.value = true;
}
async function saveEdit() {
  const i = intent.value!;
  const changedExamples = edit.examples.join('\n') !== listOf(i.sections['Exemplos de aceite']).join('\n');
  const r = await run('update_intent', {
    title: edit.title !== i.title ? edit.title : undefined,
    problem: edit.problem !== (i.sections.Problema ?? '') ? edit.problem : undefined,
    examples: changedExamples ? edit.examples : undefined,
    out_of_scope: edit.out_of_scope,
    risk: edit.risk !== i.risk ? edit.risk : undefined,
    ui: edit.ui && edit.ui !== (i.ui ?? '') ? edit.ui : undefined,
    reason: edit.reason || undefined,
  });
  if (r.ok) showEdit.value = false;
}

const question = reactive({ question: '', to: '' });
async function ask() {
  const r = await call('open_question', { question: question.question, to: question.to, intent: id.value });
  if (r.ok) { showQuestion.value = false; question.question = ''; await Promise.all([refresh(), refreshState()]); }
}

// --- versions ---
const selected = ref<number>();
const current = computed(() => data.value?.versions.find((v) => v.version === selected.value) ?? data.value?.versions.at(-1));
function changesOf(v: Version) {
  const prev = data.value?.versions.find((x) => x.version === v.version - 1)?.data;
  if (!prev) return ['criada'];
  const out: string[] = [];
  const a = prev as Record<string, any>, b = v.data as Record<string, any>;
  for (const k of ['status', 'title', 'owner', 'approved_by', 'risk', 'ui', 'started', 'accepted', 'reopened']) if (String(a[k] ?? '') !== String(b[k] ?? '')) out.push(`${k}: ${a[k] || '—'} → ${b[k] || '—'}`);
  const names = new Set([...Object.keys(prev.sections ?? {}), ...Object.keys(v.data.sections ?? {})]);
  for (const n of names) if ((prev.sections?.[n] ?? '') !== (v.data.sections?.[n] ?? '')) out.push(`seção ${n} alterada`);
  return out.length ? out : ['sem mudança visível'];
}
const VIA: Record<string, string> = { mcp: 'assistente de IA', agent: 'assistente do hub', ui: 'interface', system: 'importação', webhook: 'GitHub', test: 'teste' };

const tabs = [
  { label: 'Texto', slot: 'texto' as const, icon: 'i-lucide-file-text' },
  { label: 'Versões', slot: 'versoes' as const, icon: 'i-lucide-history' },
  { label: 'Registros', slot: 'registros' as const, icon: 'i-lucide-list' },
  { label: 'GitHub', slot: 'github' as const, icon: 'i-simple-icons-github' },
];
const SECTION_ORDER = ['Problema', 'Exemplos de aceite', 'Fora do escopo', 'Evidência', 'Como ver', 'Recusas'];
const sections = computed(() => {
  const s = intent.value?.sections ?? {};
  return [...SECTION_ORDER.filter((k) => k in s), ...Object.keys(s).filter((k) => !SECTION_ORDER.includes(k))].map((k) => ({ name: k, text: s[k] }));
});
const UI_OPTIONS = [{ label: 'Sim: precisa de spec de interface', value: 'yes' }, { label: 'Não', value: 'no' }];
const RISKS = [{ label: 'Baixo', value: 'low' }, { label: 'Médio', value: 'medium' }, { label: 'Alto', value: 'high' }];
const linkIcon = (k: string) => (k === 'pr' ? 'i-lucide-git-pull-request' : k === 'commit' ? 'i-lucide-git-commit-horizontal' : 'i-lucide-circle-check-big');
const linkColor = (s: string | null) => (s === 'success' || s === 'merged' ? 'success' : s === 'failure' || s === 'cancelled' || s === 'timed_out' ? 'error' : s === 'closed' ? 'neutral' : 'info');
</script>

<template>
  <UDashboardPanel id="intencao">
    <template #header>
      <UDashboardNavbar :title="intent ? `${intent.id} · ${intent.title}` : id">
        <template #leading>
          <UDashboardSidebarCollapse />
          <UButton icon="i-lucide-arrow-left" color="neutral" variant="ghost" to="/" aria-label="Voltar ao laço" />
        </template>
        <template #right>
          <UBadge v-if="intent" :color="STATUS[intent.status]?.color" :icon="STATUS[intent.status]?.icon" variant="subtle" :label="statusText(intent)" />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="error.statusMessage ?? 'Não encontrada'" />
      <div v-if="intent && data" class="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div class="min-w-0 space-y-6">
          <UStepper :model-value="stageIndex" :items="stepper" disabled size="sm" class="w-full" />

          <div class="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
            <span>Pedido por <b class="text-default">{{ intent.requested_by || '—' }}</b></span>
            <span>Responsável <b class="text-default">{{ intent.owner || '—' }}</b></span>
            <span>Aprovado por <b class="text-default">{{ intent.approved_by || '—' }}</b></span>
            <span>Risco <b :class="intent.risk === 'high' ? 'text-error' : 'text-default'">{{ intent.risk }}</b></span>
            <span>Criada {{ formatDate(intent.created) }}</span>
            <span v-if="intent.started">Iniciada {{ formatDate(intent.started) }}</span>
            <span v-if="intent.accepted">Aceita {{ formatDate(intent.accepted) }}</span>
            <span v-if="data.queuePosition >= 0">#{{ data.queuePosition + 1 }} na fila</span>
          </div>

          <UTabs :items="tabs" variant="link" class="w-full">
            <template #texto>
              <div class="space-y-4 pt-2">
                <UCard v-for="s in sections" :key="s.name" :ui="{ header: 'py-3', body: 'py-4' }">
                  <template #header><p class="font-medium text-highlighted">{{ s.name }}</p></template>
                  <TextBlock :text="s.text" />
                </UCard>
                <DesignRefs :intent-id="intent.id" :designs="data.designs" :touches-ui="touchesUi" :editable="!['accepted', 'dropped'].includes(intent.status)" @changed="refreshAll" />
                <FileAttachments kind="intent" :target-id="intent.id" :files="data.files" :editable="!['accepted', 'dropped'].includes(intent.status)" title="Arquivos" hint="Prints do problema, documentos do cliente, planilhas, gravações. Quem pediu vê os arquivos da intenção no canal dele." @changed="refreshAll" />
              </div>
            </template>

            <template #versoes>
              <div class="grid gap-4 pt-2 lg:grid-cols-[16rem_1fr]">
                <ul class="space-y-1">
                  <li v-for="v in [...data.versions].reverse()" :key="v.version">
                    <button type="button" class="w-full rounded-md px-3 py-2 text-left text-sm transition hover:bg-elevated" :class="current?.version === v.version ? 'bg-elevated ring-1 ring-primary/40' : ''" @click="selected = v.version">
                      <span class="font-medium">Versão {{ v.version }}</span>
                      <span class="block text-xs text-muted">{{ formatDate(v.at, true) }} · {{ v.savedBy ?? '—' }} · {{ VIA[v.via] ?? v.via }}</span>
                    </button>
                  </li>
                </ul>
                <UCard v-if="current">
                  <template #header>
                    <p class="font-medium text-highlighted">Versão {{ current.version }} · {{ STATUS[current.data.status]?.label }}</p>
                    <p class="text-xs text-muted">O histórico de versões só cresce: o banco recusa alterar ou apagar uma versão gravada.</p>
                  </template>
                  <ul class="mb-4 space-y-1 text-sm">
                    <li v-for="(c, n) in changesOf(current)" :key="n" class="flex gap-2"><UIcon name="i-lucide-diff" class="mt-0.5 size-4 text-primary shrink-0" />{{ c }}</li>
                  </ul>
                  <div class="space-y-3">
                    <div v-for="(text, name) in current.data.sections" :key="name">
                      <p class="text-xs font-medium uppercase tracking-wide text-dimmed">{{ name }}</p>
                      <TextBlock :text="text" />
                    </div>
                  </div>
                </UCard>
              </div>
            </template>

            <template #registros>
              <UTimeline v-if="data.events.length" :items="[...data.events].reverse().map((e) => ({ date: formatDate(e.at, true), title: `${EVENT_LABEL[e.type]?.label ?? e.type} · ${e.by}`, description: describeEvent(e), icon: EVENT_LABEL[e.type]?.icon ?? 'i-lucide-dot' }))" class="pt-4" size="xs" />
              <p v-else class="pt-4 text-sm text-dimmed">Nenhum registro ligado a esta intenção.</p>
            </template>

            <template #github>
              <div class="space-y-2 pt-2">
                <a v-for="l in data.links" :key="l.id" :href="l.url ?? undefined" target="_blank" rel="noopener" class="flex items-start gap-3 rounded-lg border border-default p-3 hover:border-primary/60">
                  <UIcon :name="linkIcon(l.kind)" class="mt-0.5 size-4 shrink-0" />
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-sm font-medium">{{ l.kind === 'pr' ? `#${l.ref} ` : '' }}{{ l.title }}</p>
                    <p class="text-xs text-muted">{{ l.repo }} · {{ l.author ?? '—' }} · {{ formatDate(l.at, true) }}{{ l.sha ? ` · ${l.sha.slice(0, 7)}` : '' }}</p>
                  </div>
                  <UBadge v-if="l.state" :label="l.state" :color="linkColor(l.state)" variant="subtle" size="sm" />
                </a>
                <UEmpty v-if="!data.links.length" icon="i-simple-icons-github" title="Nada do GitHub ainda" description="Pull requests, commits e checagens aparecem aqui quando o webhook do repositório cita o id da intenção no ramo, no título do pull request ou no commit." />
              </div>
            </template>
          </UTabs>
        </div>

        <aside class="space-y-4">
          <UCard>
            <template #header><p class="font-medium text-highlighted">Próximo passo</p></template>
            <div class="space-y-3 text-sm">
              <template v-if="intent.status === 'draft'">
                <p class="text-muted">Para ficar pronta: pelo menos dois exemplos de aceite, nenhuma dúvida aberta e, se mexe na interface, uma spec de interface.</p>
                <UAlert v-if="missingSpec" color="warning" variant="subtle" icon="i-lucide-layout-template" title="Falta spec de interface" description="Anexe o link do frame ou do protótipo na aba Texto." />
                <UAlert v-if="questions.length" color="warning" variant="subtle" icon="i-lucide-circle-help" :title="`${questions.length} dúvida(s) aberta(s)`" :description="questions.map((q) => q.question).join(' · ')" />
                <UButton block icon="i-lucide-circle-check" label="Confirmar: pronta para construir" :loading="busy" @click="run('set_status', { status: 'ready' })" />
              </template>
              <template v-else-if="intent.status === 'ready'">
                <p class="text-muted">Puxar torna você responsável. Regra: terminar antes de começar.</p>
                <UFormField v-if="needsOverride" label="Motivo da exceção" help="Há item esperando verificação. Se precisar começar mesmo assim, explique; fica registrado como decisão.">
                  <UTextarea v-model="override" :rows="2" autoresize class="w-full" />
                </UFormField>
                <UButton block icon="i-lucide-hammer" label="Puxar para construção" :loading="busy" @click="pull" />
              </template>
              <template v-else-if="intent.status === 'building'">
                <p v-if="!isOwner" class="text-muted">{{ intent.owner }} está construindo.</p>
                <template v-else>
                  <UFormField label="Evidência" help="Qual teste cobre cada exemplo, o comando, o resultado e o que não foi verificado.">
                    <UTextarea v-model="evidence" :rows="4" autoresize :placeholder="intent.sections['Evidência'] || ''" class="w-full" />
                  </UFormField>
                  <UFormField label="Como ver" help="Onde e como o cliente vê o resultado.">
                    <UTextarea v-model="demo" :rows="2" autoresize class="w-full" />
                  </UFormField>
                  <UButton block icon="i-lucide-flask-conical" label="Enviar para verificação" :loading="busy" @click="toVerify" />
                </template>
                <UButton block color="neutral" variant="outline" icon="i-simple-icons-github" label="Coletar evidência do GitHub" :loading="busy" @click="run('collect_evidence', {})" />
              </template>
              <template v-else-if="intent.status === 'verifying' && !intent.approved_by">
                <p v-if="isOwner" class="text-muted">Esperando a verificação de outra pessoa. O responsável não aprova o próprio trabalho.</p>
                <template v-else>
                  <p class="text-muted">Leia a evidência e o código. Aprovar é uma decisão sua.</p>
                  <UButton block icon="i-lucide-thumbs-up" label="Aprovar" :loading="busy" @click="run('approve', {})" />
                  <UButton block color="warning" variant="soft" icon="i-lucide-undo-2" label="Voltar para construção" @click="showBack = true" />
                </template>
              </template>
              <template v-else-if="intent.status === 'verifying'">
                <p class="text-muted">Aprovada por {{ intent.approved_by }}. Falta o aceite de {{ intent.requested_by }}, pelo canal do cliente ou na Conversa.</p>
              </template>
              <template v-else>
                <p class="text-muted">{{ intent.status === 'accepted' ? `Aceita em ${formatDate(intent.accepted)}.` : 'Descartada.' }}</p>
              </template>
            </div>
          </UCard>

          <UCard v-if="!['accepted', 'dropped'].includes(intent.status)">
            <div class="grid gap-2">
              <UButton block color="neutral" variant="outline" icon="i-lucide-pencil" label="Editar texto" @click="openEdit" />
              <UButton block color="neutral" variant="outline" icon="i-lucide-circle-help" label="Abrir dúvida" @click="showQuestion = true" />
              <UButton block color="error" variant="ghost" icon="i-lucide-circle-x" label="Descartar" @click="showDrop = true" />
            </div>
          </UCard>
        </aside>
      </div>

      <UModal v-model:open="showDrop" title="Descartar intenção" description="O motivo fica registrado como decisão.">
        <template #body><UTextarea v-model="reason" :rows="3" autoresize placeholder="Motivo" class="w-full" /></template>
        <template #footer><div class="flex w-full justify-end gap-2"><UButton label="Cancelar" color="neutral" variant="ghost" @click="showDrop = false" /><UButton color="error" label="Descartar" :loading="busy" @click="drop" /></div></template>
      </UModal>
      <UModal v-model:open="showBack" title="Voltar para construção" description="O achado da verificação fica registrado como decisão.">
        <template #body><UTextarea v-model="reason" :rows="3" autoresize placeholder="O que foi encontrado" class="w-full" /></template>
        <template #footer><div class="flex w-full justify-end gap-2"><UButton label="Cancelar" color="neutral" variant="ghost" @click="showBack = false" /><UButton color="warning" label="Voltar" :loading="busy" @click="back" /></div></template>
      </UModal>
      <UModal v-model:open="showQuestion" title="Abrir dúvida" description="Enquanto houver dúvida aberta, a intenção não fica pronta.">
        <template #body>
          <div class="space-y-3">
            <UFormField label="Pergunta" required><UTextarea v-model="question.question" :rows="2" autoresize class="w-full" /></UFormField>
            <UFormField label="Para quem" required help="Para o cliente, use o nome dele ou &quot;cliente&quot;."><UInputMenu v-model="question.to" :items="[...people, 'cliente']" create-item class="w-full" @create="(v: string) => (question.to = v)" /></UFormField>
          </div>
        </template>
        <template #footer><div class="flex w-full justify-end gap-2"><UButton label="Cancelar" color="neutral" variant="ghost" @click="showQuestion = false" /><UButton label="Abrir" :loading="busy" @click="ask" /></div></template>
      </UModal>
      <UModal v-model:open="showEdit" title="Editar intenção" :ui="{ content: 'sm:max-w-2xl' }">
        <template #body>
          <div class="space-y-3">
            <UFormField label="Título"><UInput v-model="edit.title" class="w-full" /></UFormField>
            <UFormField label="Risco"><USelect v-model="edit.risk" :items="RISKS" class="w-full" /></UFormField>
            <UFormField label="Mexe na interface?" help="Se sim, a intenção só fica pronta com uma spec de interface (frame do Figma ou protótipo)."><USelect v-model="edit.ui" :items="UI_OPTIONS" placeholder="Não informado" class="w-full" /></UFormField>
            <UFormField label="Problema"><UTextarea v-model="edit.problem" :rows="3" autoresize class="w-full" /></UFormField>
            <UFormField label="Exemplos de aceite" help="Um por linha."><ListInput v-model="edit.examples" :rows="4" /></UFormField>
            <UFormField label="Fora do escopo" help="Um por linha."><ListInput v-model="edit.out_of_scope" :rows="2" /></UFormField>
            <UFormField v-if="['building', 'verifying'].includes(intent?.status ?? '')" label="Motivo da mudança de exemplos" help="Durante a construção, exemplos só mudam com motivo registrado."><UInput v-model="edit.reason" class="w-full" /></UFormField>
          </div>
        </template>
        <template #footer><div class="flex w-full justify-end gap-2"><UButton label="Cancelar" color="neutral" variant="ghost" @click="showEdit = false" /><UButton label="Salvar" :loading="busy" @click="saveEdit" /></div></template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>

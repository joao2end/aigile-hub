<script setup lang="ts">
const { me } = useMe();
const { data, refresh, status } = await useHubState();
const showNew = ref(false);

const me_ = computed(() => me.value?.person?.name ?? '');
const same = (a?: string, b?: string) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

const questionsBy = computed(() => {
  const m = new Map<string, number>();
  for (const q of data.value?.openQuestions ?? []) if (q.intent) m.set(q.intent, (m.get(q.intent) ?? 0) + 1);
  return m;
});
const linksBy = computed(() => {
  const m = new Map<string, number>();
  for (const l of data.value?.links ?? []) if (l.kind === 'pr') m.set(l.intentId, (m.get(l.intentId) ?? 0) + 1);
  return m;
});
const position = (id: string) => data.value?.queue.ordered.indexOf(id) ?? -1;

const thisWeek = computed(() => {
  const d = new Date(`${data.value?.today ?? '2000-01-01'}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
});

const stages = computed(() => {
  const intents = data.value?.intents ?? [];
  const order = (i: Intent) => { const n = position(i.id); return n < 0 ? 1e6 : n; };
  const rank: Record<string, number> = { ready: 0, draft: 1 };
  return STAGES.map((s) => {
    let items = intents.filter((i) => stageOf(i) === s.key);
    if (s.key === 'aceite') items = items.filter((i) => i.status !== 'accepted' || (i.accepted ?? '') >= thisWeek.value);
    if (s.key === 'intencao') items = items.sort((a, b) => (rank[a.status]! - rank[b.status]!) || order(a) - order(b));
    return { ...s, items };
  });
});

const forYou = computed(() => {
  const intents = data.value?.intents ?? [];
  const items: { icon: string; text: string; to?: string; color: string }[] = [];
  for (const i of intents) {
    if (i.status === 'verifying' && !i.approved_by && !same(i.owner, me_.value)) items.push({ icon: 'i-lucide-search-check', text: `Verificar ${i.id} ${i.title} (de ${i.owner})`, to: `/intencoes/${i.id}`, color: 'text-secondary' });
  }
  for (const i of intents) if (i.status === 'building' && same(i.owner, me_.value)) items.push({ icon: 'i-lucide-hammer', text: `Você está construindo ${i.id} ${i.title}`, to: `/intencoes/${i.id}`, color: 'text-warning' });
  for (const q of data.value?.openQuestions ?? []) if (same(q.to, me_.value)) items.push({ icon: 'i-lucide-circle-help', text: `Responder: ${q.question}`, to: q.intent ? `/intencoes/${q.intent}` : '/historico', color: 'text-warning' });
  // Pending actions that came out of a meeting and are mine.
  const closed = new Set((data.value?.events ?? []).filter((e) => e.type === 'action_done').map((e) => e.action));
  for (const a of data.value?.events ?? []) if (a.type === 'action' && !closed.has(a.id) && same(a.owner, me_.value)) items.push({ icon: 'i-lucide-list-checks', text: `Pendência: ${a.what}${a.due ? ` (até ${formatDate(a.due)})` : ''}`, to: a.meeting ? `/reunioes?m=${a.meeting}` : '/reunioes', color: 'text-warning' });
  return items;
});

const blockers = computed(() => {
  const last = new Map<string, HubEvent>();
  for (const e of data.value?.events ?? []) if (e.type === 'checkin') last.set(e.by.toLowerCase(), e);
  return [...last.values()].flatMap((c) => (c.blockers ?? []).map((b: string) => ({ by: c.by, text: b, help: c.help_from })));
});

const stats = computed(() => {
  const i = data.value?.intents ?? [];
  const f = data.value?.metrics.forecast;
  return [
    { label: 'Em construção', value: i.filter((x) => x.status === 'building').length },
    { label: 'Esperando verificação', value: i.filter((x) => x.status === 'verifying' && !x.approved_by).length },
    { label: 'Esperando aceite do cliente', value: i.filter((x) => x.status === 'verifying' && x.approved_by).length },
  ];
});
const forecast = computed(() => data.value?.metrics.forecast ?? null);
const total = computed(() => stages.value.reduce((n, s) => n + s.items.length, 0));
const clients = computed(() => (data.value?.people ?? []).filter((p) => p.role === 'client').map((p) => p.name));
</script>


<template>
  <UDashboardPanel id="laco">
    <template #header>
      <UDashboardNavbar title="Quadro do laço">
        <template #leading><UDashboardSidebarCollapse /></template>
        <template #right>
          <UTooltip text="Atualizar"><UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" aria-label="Atualizar" :loading="status === 'pending'" @click="refresh()" /></UTooltip>
          <UButton icon="i-lucide-plus" label="Nova intenção" @click="showNew = true" />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div v-if="data" class="space-y-8">
        <!-- What needs me now + the loop in numbers -->
        <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section class="surface p-5" aria-labelledby="para-voce">
            <div class="flex items-baseline justify-between gap-3">
              <h2 id="para-voce" class="text-base font-semibold text-highlighted">Para você agora</h2>
              <span v-if="forYou.length" class="num text-sm text-muted">{{ forYou.length }} {{ forYou.length === 1 ? 'item' : 'itens' }}</span>
            </div>
            <ul v-if="forYou.length" class="mt-3 divide-y divide-default">
              <li v-for="(f, n) in forYou" :key="n">
                <NuxtLink :to="f.to" class="group -mx-2 flex items-start gap-3 rounded-md px-2 py-2.5 text-sm transition-colors duration-150 hover:bg-elevated/60 focus-visible:outline-2 focus-visible:outline-primary">
                  <UIcon :name="f.icon" :class="['mt-0.5 size-4 shrink-0', f.color]" />
                  <span class="min-w-0 flex-1 text-default">{{ f.text }}</span>
                  <UIcon name="i-lucide-arrow-right" class="mt-0.5 size-4 shrink-0 text-dimmed transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-primary" />
                </NuxtLink>
              </li>
            </ul>
            <div v-else class="mt-3 flex items-center gap-3 rounded-md bg-elevated/50 px-3 py-4 text-sm text-muted">
              <UIcon name="i-lucide-circle-check" class="size-5 text-success" />
              Nada esperando por você. Pegue a próxima intenção pronta da fila ou crie uma nova.
            </div>
            <p v-if="forYou.some((f) => f.icon === 'i-lucide-search-check')" class="mt-3 text-xs text-muted">Termine antes de começar: há item esperando verificação.</p>

            <div v-if="blockers.length" class="mt-5 border-t border-default pt-4">
              <h3 class="flex items-center gap-2 text-sm font-medium text-highlighted"><UIcon name="i-lucide-octagon-alert" class="size-4 text-error" />Bloqueios do último check-in</h3>
              <ul class="mt-2 space-y-1.5 text-sm">
                <li v-for="(b, n) in blockers" :key="n"><span class="font-medium text-highlighted">{{ b.by }}:</span> {{ b.text }}<span v-if="b.help" class="text-muted"> · precisa de {{ b.help }}</span></li>
              </ul>
            </div>
          </section>

          <section class="surface p-5" aria-labelledby="numeros">
            <h2 id="numeros" class="text-base font-semibold text-highlighted">O laço em números</h2>
            <dl class="mt-3 divide-y divide-default text-sm">
              <div v-for="s in stats" :key="s.label" class="flex items-baseline justify-between gap-3 py-2">
                <dt class="text-muted">{{ s.label }}</dt>
                <dd class="num font-semibold text-highlighted">{{ s.value }}</dd>
              </div>
            </dl>
            <div class="mt-4 rounded-md bg-primary/8 px-3 py-3">
              <p class="text-xs text-muted">Previsão de entrega por semana</p>
              <p class="num mt-0.5 text-2xl font-semibold tracking-tight text-highlighted">{{ forecast ? `${forecast.min}–${forecast.max}` : '—' }} <span class="text-sm font-normal text-muted">{{ forecast ? 'itens' : '' }}</span></p>
              <p class="mt-0.5 text-xs text-muted">{{ forecast ? `Faixa das últimas ${forecast.weeks} semanas` : 'Aparece depois da primeira semana com item aceito' }}</p>
            </div>
          </section>
        </div>

        <!-- The loop: four steps, each one a column -->
        <section aria-labelledby="laco-titulo">
          <div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="laco-titulo" class="text-base font-semibold text-highlighted">Onde cada intenção está</h2>
            <p class="text-xs text-muted">Cada intenção anda da esquerda para a direita. Uma recusa volta para a construção.</p>
          </div>

          <ol class="grid gap-x-4 gap-y-6 md:grid-cols-2 xl:grid-cols-4">
            <li v-for="(s, n) in stages" :key="s.key" class="flex min-w-0 flex-col">
              <header class="relative mb-3">
                <!-- connector to the next step -->
                <span v-if="n < stages.length - 1" class="absolute left-9 right-[-1rem] top-3.5 hidden h-px bg-(--ui-border-accented) xl:block" aria-hidden="true" />
                <div class="relative flex items-center gap-2.5">
                  <span class="num relative inline-flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ring-4 ring-(--ui-bg)"
                    :class="s.items.length ? 'bg-primary text-inverted' : 'bg-elevated text-muted'">{{ n + 1 }}</span>
                  <h3 class="font-semibold text-highlighted">{{ s.label }}</h3>
                  <span class="num rounded-full bg-elevated px-2 text-xs leading-5 text-muted" :aria-label="`${s.items.length} intenções`">{{ s.items.length }}</span>
                </div>
                <p class="mt-1.5 pl-[2.375rem] text-xs leading-relaxed text-muted">{{ s.hint }}</p>
              </header>
              <div class="flex flex-1 flex-col gap-2 rounded-[var(--radius-card)] bg-elevated/40 p-2">
                <IntentCard v-for="i in s.items" :key="i.id" :intent="i" :questions="questionsBy.get(i.id)" :position="i.status === 'ready' ? position(i.id) : undefined" :links="linksBy.get(i.id)" />
                <div v-if="!s.items.length" class="flex flex-1 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-default px-3 py-8 text-center">
                  <UIcon :name="s.icon" class="size-5 text-dimmed" />
                  <p class="text-sm text-muted">Nenhuma intenção neste passo</p>
                  <UButton v-if="s.key === 'intencao'" size="xs" variant="link" label="Criar intenção" @click="showNew = true" />
                </div>
              </div>
            </li>
          </ol>

          <p class="mt-4 flex items-start gap-1.5 text-xs text-dimmed">
            <UIcon name="i-lucide-info" class="mt-px size-3.5 shrink-0" />
            Visão de estudo. Ninguém arrasta cartões: cada passo é registrado por quem age, pela IA ou pelas ferramentas do hub. {{ total }} {{ total === 1 ? 'intenção' : 'intenções' }} no laço.
          </p>
        </section>
      </div>

      <div v-else class="space-y-8" aria-busy="true">
        <div class="grid gap-4 lg:grid-cols-[1fr_20rem]"><USkeleton class="h-48" /><USkeleton class="h-48" /></div>
        <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-4"><USkeleton v-for="n in 4" :key="n" class="h-64" /></div>
      </div>

      <NewIntentModal v-model:open="showNew" :clients="clients" @created="refresh()" />
    </template>
  </UDashboardPanel>
</template>

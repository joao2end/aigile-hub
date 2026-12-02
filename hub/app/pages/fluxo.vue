<script setup lang="ts">
const { data: state } = await useHubState();
const num = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? '—' : x.toFixed(d).replace('.', ','));

const weeks = computed(() => state.value?.metrics.weeks ?? []);
const maxAccepted = computed(() => Math.max(1, ...weeks.value.map((w) => w.accepted)));
const wip = computed(() => (state.value?.intents ?? []).filter((i) => ['building', 'verifying'].includes(i.status)).length);
const channel = computed(() => {
  const ev = (state.value?.events ?? []).filter((e) => e.channel === 'client');
  const count = (t: string) => ev.filter((e) => e.type === t).length;
  return [
    { label: 'Respostas do cliente', value: count('answer'), icon: 'i-lucide-message-circle-reply' },
    { label: 'Confirmações de pedido', value: count('client_confirmation'), icon: 'i-lucide-user-check' },
    { label: 'Aceites e recusas', value: count('client_decision'), icon: 'i-lucide-handshake' },
    { label: 'Pedidos novos', value: count('intent_created'), icon: 'i-lucide-inbox' },
    { label: 'Dias com uso do canal', value: new Set(ev.map((e) => e.at.slice(0, 10))).size, icon: 'i-lucide-calendar-days' },
  ];
});
// ---------- how each number came out (shown in the tooltips) ----------
const day = (s: string) => new Date(`${s}T00:00:00Z`);
function workdays(a: string, b: string) {
  let n = 0;
  for (const d = day(a); d < day(b); d.setUTCDate(d.getUTCDate() + 1)) if (![5, 6].includes(d.getUTCDay())) n++;
  return n; // counts the day after each step: Mon→Tue 1, Fri→Mon 1
}
const weekOfDate = (s: string) => { const d = day(s); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const acceptedIn = (week: string) => (state.value?.intents ?? []).filter((i) => i.accepted && weekOfDate(i.accepted) === week);
const lastWeek = computed(() => weeks.value.at(-1));
const lastWeekItems = computed(() => (lastWeek.value ? acceptedIn(lastWeek.value.week) : []));
const inProgress = computed(() => (state.value?.intents ?? []).filter((i) => ['building', 'verifying'].includes(i.status)));
/** The items behind the last week's average, with the workdays of each. */
const explained = (key: string) => lastWeekItems.value
  .filter((i) => (key === 'lead' ? i.created : i.started))
  .map((i) => ({ id: i.id, days: workdays((key === 'lead' ? i.created : i.started)!, i.accepted!) }));
const pct = (x: number) => `${Math.round(x * 100)}%`;
const shortDate = (s: string) => formatDate(s);

const forecast = computed(() => state.value?.metrics.forecast ?? null);
const kpis = computed(() => {
  const f = forecast.value;
  return [
    { key: 'forecast', label: 'Previsão por semana', value: f ? (f.min === f.max ? String(f.min) : `${f.min}–${f.max}`) : '—', hint: f ? (f.weeks === 1 ? 'itens, última semana completa' : `itens, últimas ${f.weeks} semanas completas`) : 'sem semana com item aceito' },
    { key: 'wip', label: 'Em andamento agora', value: String(wip.value), hint: 'em construção ou verificação' },
    { key: 'lead', label: 'Do pedido ao aceite', value: num(lastWeek.value?.leadTime), hint: 'dias úteis, média da última semana' },
    { key: 'loop', label: 'Tempo no laço', value: num(lastWeek.value?.loopTime), hint: 'dias úteis do início ao aceite' },
  ];
});

const ready = computed(() => state.value?.metrics.whenReady ?? { basis: null, items: [] });
const PCTS = [
  { key: 'p50', label: '50%', hint: 'metade das simulações' },
  { key: 'p85', label: '85%', hint: 'a data para combinar' },
  { key: 'p95', label: '95%', hint: 'quase certo' },
] as const;
const trials = computed(() => (ready.value.basis?.trials ?? 10000).toLocaleString('pt-BR'));
const rows = computed(() => [...(state.value?.intents ?? [])].sort((a, b) => b.id.localeCompare(a.id, 'en', { numeric: true })));
const columns = [
  { accessorKey: 'id', header: 'Id' },
  { accessorKey: 'title', header: 'Intenção' },
  { accessorKey: 'status', header: 'Estado' },
  { accessorKey: 'created', header: 'Criada' },
  { accessorKey: 'started', header: 'Iniciada' },
  { accessorKey: 'accepted', header: 'Aceita' },
  { accessorKey: 'reopened', header: 'Recusas' },
];
</script>

<template>
  <UDashboardPanel id="fluxo">
    <template #header>
      <UDashboardNavbar title="Fluxo e previsão">
        <template #leading><UDashboardSidebarCollapse /></template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div v-if="state" class="space-y-6">
        <PageIntro text="Quanto o time entrega, quanto tempo leva e quando cada item deve ficar pronto. Tudo sai das datas reais das intenções, sem pontos de história. Passe o mouse sobre um número para ver a conta." />
        <dl class="surface grid grid-cols-2 lg:grid-cols-4 lg:divide-x divide-default">
          <div v-for="k in kpis" :key="k.key" class="p-4 sm:px-5">
            <dt class="flex items-center gap-1 text-xs text-muted">
              {{ k.label }}
              <HowTip :label="`Como chegou em ${k.label}`">
                <template #how>
                  <template v-if="k.key === 'forecast'">
                    <template v-if="forecast">
                      <p>{{ forecast.weeks === 1 ? 'Itens aceitos na última semana completa' : `Itens aceitos em cada uma das últimas ${forecast.weeks} semanas completas` }} (de segunda a domingo):</p>
                      <p class="num">{{ forecast.counts.map((c) => `semana de ${shortDate(c.week)}: ${c.accepted}`).join(' · ') }}</p>
                      <p v-if="forecast.weeks > 1">A faixa vai da pior à melhor dessas semanas: {{ forecast.min }} e {{ forecast.max }}.</p>
                      <p v-else>Com uma semana só, a faixa é esse número; ela se abre conforme o histórico cresce (até 4 semanas).</p>
                      <p>Semana sem nenhum aceite conta 0; a semana atual, ainda aberta, fica de fora.</p>
                    </template>
                    <p v-else>Aparece depois da primeira semana com item aceito pelo cliente.</p>
                  </template>
                  <template v-else-if="k.key === 'wip'">
                    <p>Intenções com estado "em construção" ou "em verificação" agora:</p>
                    <p>{{ inProgress.length ? inProgress.map((i) => i.id).join(', ') : 'nenhuma' }}</p>
                  </template>
                  <template v-else>
                    <template v-if="explained(k.key).length && lastWeek">
                      <p>Itens aceitos na semana de {{ shortDate(lastWeek.week) }}, em dias úteis {{ k.key === 'lead' ? 'da criação ao aceite' : 'do início da construção ao aceite' }}:</p>
                      <p v-for="e in explained(k.key)" :key="e.id" class="num">{{ e.id }}: {{ e.days }}</p>
                      <p>Média = {{ explained(k.key).map((e) => e.days).join(' + ') }} ÷ {{ explained(k.key).length }} = {{ k.value }}. Dia útil é de segunda a sexta.</p>
                    </template>
                    <p v-else>Sem item aceito ainda.</p>
                  </template>
                </template>
              </HowTip>
            </dt>
            <dd class="num mt-1 text-2xl font-semibold tracking-tight text-highlighted">{{ k.value }}</dd>
            <dd class="mt-0.5 text-xs text-dimmed">{{ k.hint }}</dd>
          </div>
        </dl>

        <UCard>
          <template #header>
            <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p class="flex items-center gap-1 font-medium text-highlighted">
                Quando fica pronto
                <HowTip label="Como a previsão de data é feita">
                  <template #how>
                    <p>Simulação de Monte Carlo sobre a vazão diária real do time.</p>
                    <p>1. Conta quantos itens o cliente aceitou em cada dia útil recente (até 30), inclusive os dias com zero.</p>
                    <p>2. Em cada uma das {{ trials }} simulações, sorteia dias desse histórico, um após o outro, e soma os aceites até terminar a lista.</p>
                    <p>3. Anota em que dia útil cada item terminou. A coluna 85% é o dia em que 85% das simulações já tinham terminado aquele item.</p>
                    <p>A ordem é: o que espera verificação ou aceite, o que está em construção e depois a fila priorizada. O item na posição N fica pronto quando N itens forem aceitos.</p>
                  </template>
                </HowTip>
              </p>
              <p v-if="ready.basis" class="text-xs text-muted">
                Base: {{ ready.basis.days }} dias úteis ({{ shortDate(ready.basis.from) }} a {{ shortDate(ready.basis.to) }}),
                {{ ready.basis.accepted }} {{ ready.basis.accepted === 1 ? 'item aceito' : 'itens aceitos' }},
                {{ ready.basis.zeroDays }} dias sem aceite · média {{ num(ready.basis.mean, 2) }} por dia
              </p>
            </div>
          </template>
          <div v-if="ready.items.length" class="-mx-4 overflow-x-auto sm:mx-0">
            <table class="w-full min-w-[36rem] text-left text-sm">
              <thead class="text-xs text-muted">
                <tr class="border-b border-default">
                  <th class="w-10 py-2 pl-4 pr-2 font-normal sm:pl-0">#</th>
                  <th class="py-2 pr-3 font-normal">Intenção</th>
                  <th v-for="p in PCTS" :key="p.key" class="py-2 pr-3 text-right font-normal">
                    <span :class="p.key === 'p85' ? 'font-medium text-highlighted' : ''">{{ p.label }}</span>
                    <span class="block text-[0.7rem] text-dimmed">{{ p.hint }}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="i in ready.items" :key="i.id" class="border-b border-default last:border-0">
                  <td class="num py-2 pl-4 pr-2 text-dimmed sm:pl-0">{{ i.position }}</td>
                  <td class="py-2 pr-3">
                    <NuxtLink :to="`/intencoes/${i.id}`" class="font-mono text-primary hover:underline">{{ i.id }}</NuxtLink>
                    <span class="ml-2">{{ i.title }}</span>
                    <UBadge class="ml-2" :color="STATUS[i.status]?.color" variant="subtle" size="sm" :label="STATUS[i.status]?.label ?? i.status" />
                  </td>
                  <td v-for="p in PCTS" :key="p.key" class="num py-2 pr-3 text-right whitespace-nowrap" :class="p.key === 'p85' ? 'font-medium text-highlighted' : 'text-muted'">
                    <HowTip :label="`Como chegou na data de ${p.label} para ${i.id}`">
                      {{ i[p.key] ? shortDate(i[p.key]!.date) : 'mais de um ano' }}
                      <template #how>
                        <template v-if="i[p.key]">
                          <p>Em {{ p.label }} das {{ trials }} simulações, {{ i.position === 1 ? 'o primeiro item estava aceito' : `os ${i.position} primeiros itens (até este) estavam aceitos` }} em até {{ i[p.key]!.days }} {{ i[p.key]!.days === 1 ? 'dia útil' : 'dias úteis' }}.</p>
                          <p>Contando a partir do próximo dia útil: {{ i[p.key]!.days }} {{ i[p.key]!.days === 1 ? 'dia útil' : 'dias úteis' }} depois de hoje cai em {{ shortDate(i[p.key]!.date) }}</p>
                        </template>
                        <p v-else>Em menos de {{ p.label }} das simulações o item terminou em até um ano (260 dias úteis) no ritmo atual.</p>
                      </template>
                    </HowTip>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else-if="!ready.basis || !ready.basis.accepted" class="text-sm text-dimmed">Aparece depois que o cliente aceitar o primeiro item: sem vazão medida, não há o que simular.</p>
          <p v-else class="text-sm text-dimmed">Nada em andamento nem na fila priorizada.</p>
          <p class="mt-3 text-xs text-dimmed">É uma previsão a partir do ritmo observado, não uma promessa. Ela muda a cada item aceito e a cada mudança na fila.</p>
        </UCard>

        <UCard>
          <template #header><p class="font-medium text-highlighted">Itens aceitos por semana</p></template>
          <div v-if="weeks.length" class="space-y-2">
            <div v-for="w in weeks" :key="w.week" class="grid grid-cols-[6rem_1fr_auto] items-center gap-3 text-sm">
              <span class="text-muted">{{ formatDate(w.week) }}</span>
              <HowTip class="!flex w-full" :label="`Itens aceitos na semana de ${formatDate(w.week)}`">
                <div class="h-6 w-full rounded bg-elevated"><div class="num flex h-6 items-center rounded bg-primary/70 px-2 text-xs font-medium text-inverted transition-[width] duration-300" :style="{ width: `${Math.max(8, (w.accepted / maxAccepted) * 100)}%` }">{{ w.accepted }}</div></div>
                <template #how>
                  <p>Aceitos pelo cliente de {{ formatDate(w.week) }} até o domingo seguinte:</p>
                  <p v-for="i in acceptedIn(w.week)" :key="i.id">{{ i.id }} · {{ formatDate(i.accepted!) }}{{ Number(i.reopened) > 0 ? ` · recusado ${i.reopened}×` : '' }}</p>
                </template>
              </HowTip>
              <HowTip :label="`Tempos da semana de ${formatDate(w.week)}`">
                <span class="text-xs text-dimmed whitespace-nowrap">pedido→aceite {{ num(w.leadTime) }} · retrabalho {{ Math.round((w.rework ?? 0) * 100) }}%</span>
                <template #how>
                  <p>Pedido→aceite: média dos dias úteis da criação ao aceite dos itens desta semana = {{ num(w.leadTime) }}.</p>
                  <p>Retrabalho: itens que o cliente recusou ao menos uma vez antes de aceitar ÷ itens aceitos = {{ acceptedIn(w.week).filter((i) => Number(i.reopened) > 0).length }} ÷ {{ w.accepted }} = {{ pct(w.rework ?? 0) }}.</p>
                </template>
              </HowTip>
            </div>
          </div>
          <p v-else class="text-sm text-dimmed">Ainda não há semana com item aceito.</p>
        </UCard>

        <UCard>
          <template #header><p class="font-medium text-highlighted">Canal do cliente</p></template>
          <p class="mb-3 text-xs text-muted">O que o cliente fez pelo canal dele, sem passar pelo time.</p>
          <dl class="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-5">
            <div v-for="c in channel" :key="c.label" class="min-w-0">
              <dt class="flex items-center gap-1.5 text-xs text-muted"><UIcon :name="c.icon" class="size-3.5 shrink-0" /><span class="truncate">{{ c.label }}</span></dt>
              <dd class="num mt-0.5 text-lg font-semibold text-highlighted">{{ c.value }}</dd>
            </div>
          </dl>
        </UCard>

        <UCard :ui="{ body: 'p-0 sm:p-0' }">
          <template #header><p class="font-medium text-highlighted">Todas as intenções</p></template>
          <UTable :data="rows" :columns="columns" class="w-full">
            <template #id-cell="{ row }"><NuxtLink :to="`/intencoes/${row.original.id}`" class="font-mono text-primary hover:underline">{{ row.original.id }}</NuxtLink></template>
            <template #status-cell="{ row }"><UBadge :color="STATUS[row.original.status]?.color" variant="subtle" size="sm" :label="statusText(row.original)" /></template>
            <template #created-cell="{ row }">{{ formatDate(row.original.created) }}</template>
            <template #started-cell="{ row }">{{ row.original.started ? formatDate(row.original.started) : '—' }}</template>
            <template #accepted-cell="{ row }">{{ row.original.accepted ? formatDate(row.original.accepted) : '—' }}</template>
          </UTable>
        </UCard>
      </div>
    </template>
  </UDashboardPanel>
</template>

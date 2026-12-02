<script setup lang="ts">
const { data: state, refresh } = await useHubState();
const { me } = useMe();
const { call, busy } = useCall();

const byDay = (type: string) => {
  const m = new Map<string, HubEvent[]>();
  for (const e of [...(state.value?.events ?? [])].reverse()) if (e.type === type) m.set(e.at.slice(0, 10), [...(m.get(e.at.slice(0, 10)) ?? []), e]);
  return [...m.entries()];
};
const checkins = computed(() => byDay('checkin'));

// How each blocker went, read only from the person's own check-ins: how many check-ins in a row it
// has been there, and whether it was gone in the next one. No absences and no clock times are
// shown: the check-in is not a presence record.
type BlockerTrack = { text: string; streak: number; state: 'open' | 'gone' };
const blockerKey = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');
const blockerTracks = computed(() => {
  const tracks = new Map<string, BlockerTrack[]>();
  const byPerson = new Map<string, HubEvent[]>();
  for (const e of state.value?.events ?? []) if (e.type === 'checkin') byPerson.set(e.by, [...(byPerson.get(e.by) ?? []), e]);
  for (const list of byPerson.values()) {
    list.forEach((c, n) => {
      const keysOf = (x?: HubEvent) => new Set<string>((x?.blockers ?? []).map(blockerKey));
      const next = list[n + 1];
      tracks.set(c.id, (c.blockers ?? []).map((text: string) => {
        let streak = 1;
        for (let k = n - 1; k >= 0 && keysOf(list[k]).has(blockerKey(text)); k--) streak++;
        return { text, streak, state: next && !keysOf(next).has(blockerKey(text)) ? 'gone' : 'open' };
      }));
    });
  }
  return tracks;
});
const functionOf = (name: string) => state.value?.people.find((p) => p.name === name)?.function;
const openBlockers = computed(() => {
  const latest = new Map<string, HubEvent>();
  for (const e of state.value?.events ?? []) if (e.type === 'checkin') latest.set(e.by, e);
  return [...latest.values()].flatMap((c) => (blockerTracks.value.get(c.id) ?? []).map((t) => ({ ...t, by: c.by, helpFrom: c.help_from as string | undefined })));
});
const conversations = computed(() => [...(state.value?.events ?? [])].filter((e) => e.type === 'client_conversation').reverse());
const harnessChanges = computed(() => [...(state.value?.events ?? [])].filter((e) => e.type === 'harness_change').reverse());

const checkin = reactive({ did: '', next: '', blockers: [] as string[], help_from: '' });
const showCheckin = ref(false);
async function sendCheckin() {
  const r = await call('checkin', { ...checkin, help_from: checkin.help_from || undefined });
  if (r.ok) { Object.assign(checkin, { did: '', next: '', blockers: [], help_from: '' }); showCheckin.value = false; await refresh(); }
}
const brief = ref('');
async function loadBrief() {
  const r = await call('client_brief', {}, { quiet: true });
  brief.value = r.text;
}
// Editing by hand goes through the same update_harness tool as the assistant: a new version and
// a harness_change event, with the signed-in person as author.
const harnessEdit = reactive({ open: false, preview: false, text: '', why: '' });
function editHarness() {
  Object.assign(harnessEdit, { open: true, preview: false, text: state.value?.harness ?? '', why: '' });
}
const harnessDirty = computed(() => harnessEdit.text.trim() !== (state.value?.harness ?? '').trim());
async function saveHarness() {
  const r = await call('update_harness', { text: harnessEdit.text, why: harnessEdit.why.trim() });
  if (r.ok) { harnessEdit.open = false; await refresh(); }
}
const tabs = [
  { label: 'Check-in diário', slot: 'checkin' as const, icon: 'i-lucide-sun' },
  { label: 'Conversa com o cliente', slot: 'conversa' as const, icon: 'i-lucide-messages-square' },
  { label: 'Harness', slot: 'harness' as const, icon: 'i-lucide-wrench' },
];
</script>

<template>
  <UDashboardPanel id="ritos">
    <template #header>
      <UDashboardNavbar title="Ritos">
        <template #leading><UDashboardSidebarCollapse /></template>
        <template #right><UButton icon="i-lucide-sun" label="Fazer meu check-in" @click="showCheckin = true" /></template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <PageIntro text="Os encontros do time: o check-in diário de cada pessoa com a IA, a conversa com o cliente e a revisão do harness." />
      <UTabs :items="tabs" variant="link" class="w-full">
        <template #checkin>
          <p class="py-3 text-sm text-muted">Cada pessoa com a IA, uns minutos por dia: o que fez, o que vem, o que bloqueia. Ninguém conduz uma reunião.</p>
          <div v-if="openBlockers.length" class="mb-6 rounded-lg border border-error/30 bg-error/5 p-3 text-sm">
            <p class="mb-2 font-medium text-highlighted"><UIcon name="i-lucide-octagon-alert" class="mr-1 size-4 align-[-3px] text-error" />Bloqueios no último check-in de cada pessoa</p>
            <ul class="space-y-1">
              <li v-for="(b, n) in openBlockers" :key="n">
                <span class="font-medium">{{ b.by }}</span>: {{ b.text }}
                <span v-if="b.helpFrom" class="text-muted"> · precisa de {{ b.helpFrom }}</span>
                <UBadge v-if="b.streak > 1" color="error" variant="subtle" size="sm" class="ml-1">{{ b.streak }} check-ins seguidos</UBadge>
              </li>
            </ul>
          </div>
          <ol class="space-y-8">
            <li v-for="[day, list] in checkins" :key="day">
              <p class="mb-3 text-xs font-medium uppercase tracking-wide text-dimmed">{{ formatDate(day) }}</p>
              <ol class="relative ml-3 space-y-5 border-l border-default pl-6">
                <li v-for="c in list" :key="c.id" class="relative text-sm">
                  <span class="absolute -left-[37px] top-0 flex size-6 items-center justify-center rounded-full bg-elevated text-xs font-semibold text-highlighted ring-4 ring-(--ui-bg)">{{ c.by.slice(0, 1) }}</span>
                  <p><span class="font-medium text-highlighted">{{ c.by }}</span><span v-if="functionOf(c.by)" class="text-muted"> · {{ functionOf(c.by) }}</span></p>
                  <p v-if="c.did" class="mt-1"><span class="text-muted">Fez:</span> {{ c.did }}</p>
                  <p v-if="c.next"><span class="text-muted">Próximo:</span> {{ c.next }}</p>
                  <ul v-if="blockerTracks.get(c.id)?.length" class="mt-1 space-y-0.5">
                    <li v-for="(b, n) in blockerTracks.get(c.id)" :key="n" :class="b.state === 'gone' ? 'text-muted' : 'text-error'">
                      <UIcon :name="b.state === 'gone' ? 'i-lucide-circle-check' : 'i-lucide-octagon-alert'" class="mr-1 size-3.5 align-[-2px]" />{{ b.text }}<span v-if="c.help_from" class="text-muted"> · precisa de {{ c.help_from }}</span>
                      <span v-if="b.streak > 1" class="text-muted"> · {{ b.streak }}º check-in seguido</span>
                      <span v-if="b.state === 'gone'" class="text-muted"> · saiu no check-in seguinte</span>
                    </li>
                  </ul>
                </li>
              </ol>
            </li>
          </ol>
          <UEmpty v-if="!checkins.length" icon="i-lucide-sun" title="Nenhum check-in ainda" />
        </template>

        <template #conversa>
          <div class="grid gap-4 py-3 lg:grid-cols-2">
            <UCard>
              <template #header>
                <div class="flex items-center justify-between gap-2">
                  <p class="font-medium text-highlighted">Pauta da próxima Conversa</p>
                  <UButton size="sm" icon="i-lucide-wand-sparkles" label="Preparar" :loading="busy" @click="loadBrief" />
                </div>
              </template>
              <TextBlock v-if="brief" :text="brief" />
              <p v-else class="text-sm text-muted">O hub monta a pauta: o que espera aceite, as dúvidas para o cliente e os pedidos novos.</p>
            </UCard>
            <UCard>
              <template #header><p class="font-medium text-highlighted">Conversas registradas</p></template>
              <ul class="space-y-3 text-sm">
                <li v-for="c in conversations" :key="c.id"><b>{{ formatDate(c.at) }}</b> · {{ c.by }}<br><span class="text-muted">{{ describeEvent(c) }}</span></li>
              </ul>
              <p v-if="!conversations.length" class="text-sm text-dimmed">Nenhuma Conversa registrada.</p>
            </UCard>
          </div>
        </template>

        <template #harness>
          <div class="max-w-3xl space-y-1.5 py-3 text-sm text-muted">
            <p><b class="font-medium text-highlighted">O que é o harness.</b> É tudo o que cerca os agentes de IA do time: o contexto que eles recebem, as regras de ouro que seguem e as checagens que barram um erro (testes, lint, verificação). Não é código do produto; é o que faz a IA errar menos nele.</p>
            <p><b class="font-medium text-highlighted">Como ele muda.</b> Quando uma falha se repete, o time muda o harness em vez de pedir mais atenção às pessoas. Na Revisão do harness (semanal, 30 min) escolhe-se uma falha, registra-se uma mudança com dono e métrica, e na data marcada confere-se pelo número se funcionou. O Guardião do harness mantém o texto curto e atual; cada gravação vira uma versão nova, que não se apaga.</p>
          </div>
          <div class="grid gap-4 pb-3 lg:grid-cols-[1fr_20rem]">
            <UCard>
              <template #header>
                <div class="flex items-center justify-between gap-2">
                  <p class="font-medium text-highlighted">Harness atual</p>
                  <UButton v-if="!harnessEdit.open" size="sm" color="neutral" variant="outline" icon="i-lucide-pencil" label="Editar" @click="editHarness" />
                </div>
              </template>
              <div v-if="harnessEdit.open" class="space-y-3">
                <UFormField label="Texto do harness" help="Markdown. O texto inteiro, começando pelo título (# ...).">
                  <template #hint>
                    <UButton size="xs" color="neutral" variant="link" :icon="harnessEdit.preview ? 'i-lucide-pencil' : 'i-lucide-eye'" :label="harnessEdit.preview ? 'Voltar a editar' : 'Pré-visualizar'" @click="harnessEdit.preview = !harnessEdit.preview" />
                  </template>
                  <div v-if="harnessEdit.preview" class="max-h-[36rem] overflow-y-auto rounded-md border border-default p-3"><TextBlock :text="harnessEdit.text" /></div>
                  <UTextarea v-else v-model="harnessEdit.text" :rows="18" autoresize :maxrows="40" class="w-full font-mono text-sm" />
                </UFormField>
                <UFormField label="O que mudou e por quê" required help="Fica no histórico de mudanças.">
                  <UInput v-model="harnessEdit.why" class="w-full" placeholder="Ex.: nova regra de ouro sobre testes de contrato" />
                </UFormField>
                <div class="flex justify-end gap-2">
                  <UButton label="Cancelar" color="neutral" variant="ghost" @click="harnessEdit.open = false" />
                  <UButton label="Gravar nova versão" icon="i-lucide-save" :loading="busy" :disabled="!harnessDirty || !harnessEdit.why.trim()" @click="saveHarness" />
                </div>
              </div>
              <TextBlock v-else :text="state?.harness" />
            </UCard>
            <UCard>
              <template #header><p class="font-medium text-highlighted">Mudanças</p></template>
              <ul class="space-y-3 text-sm">
                <li v-for="h in harnessChanges" :key="h.id"><b>{{ formatDate(h.at) }}</b> · {{ h.by }}<br><span class="text-muted">{{ describeEvent(h) }}</span><span v-if="h.metric && h.metric !== '-'" class="block text-xs text-dimmed">métrica: {{ h.metric }} = {{ h.value_now }} · rever em {{ h.check_on }}</span></li>
              </ul>
              <p v-if="!harnessChanges.length" class="text-sm text-dimmed">Nenhuma mudança registrada.</p>
            </UCard>
          </div>
        </template>
      </UTabs>

      <UModal v-model:open="showCheckin" :title="`Check-in de ${me?.person?.name}`">
        <template #body>
          <div class="space-y-3">
            <UFormField label="O que fez" required><UTextarea v-model="checkin.did" :rows="2" autoresize class="w-full" /></UFormField>
            <UFormField label="O que vem agora" required><UTextarea v-model="checkin.next" :rows="2" autoresize class="w-full" /></UFormField>
            <UFormField label="Bloqueios" help="Um por linha."><ListInput v-model="checkin.blockers" :rows="2" /></UFormField>
            <UFormField label="Precisa de quem"><USelect v-model="checkin.help_from" :items="(state?.people ?? []).filter((p) => p.role === 'team').map((p) => p.name)" class="w-full" /></UFormField>
          </div>
        </template>
        <template #footer><div class="flex w-full justify-end gap-2"><UButton label="Cancelar" color="neutral" variant="ghost" @click="showCheckin = false" /><UButton label="Registrar" :loading="busy" @click="sendCheckin" /></div></template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>

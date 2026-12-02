<script setup lang="ts">
// Welcome on first visit, then a floating card that walks through the hub, highlighting each area.
const { me } = useMe();
const route = useRoute();
const { active, step, steps, current, welcome, seen, start, stop, go } = useHubTour();
const isClient = computed(() => me.value?.person?.role === 'client');
const last = computed(() => step.value === steps.value.length - 1);

function clearHighlight() {
  document.querySelectorAll('.tour-target').forEach((e) => e.classList.remove('tour-target'));
}
// Step and route change together on navigation; only the latest run may highlight.
let run = 0;
async function highlight() {
  const mine = ++run;
  clearHighlight();
  const s = current.value;
  if (!active.value || !s || route.path !== s.to) return;
  await nextTick();
  await new Promise((r) => setTimeout(r, 120));
  if (mine !== run) return;
  // Without a target, the step points at its menu item (navigation links only, not the logo).
  const candidates = [...document.querySelectorAll(s.target ?? `a[data-slot="link"][href="${s.to}"]`)];
  const el = candidates.find((e) => (e as HTMLElement).offsetParent !== null);
  if (!el) return;
  el.classList.add('tour-target');
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
watch([active, step, () => route.path], highlight);

function next() { last.value ? stop() : go(step.value + 1); }
function onKey(e: KeyboardEvent) {
  if (!active.value) return;
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (e.key === 'Escape') stop();
  else if (e.key === 'ArrowRight') next();
  else if (e.key === 'ArrowLeft' && step.value > 0) go(step.value - 1);
}

onMounted(() => {
  window.addEventListener('keydown', onKey);
  if (me.value?.person?.role && !seen() && !active.value) welcome.value = true;
});
onBeforeUnmount(() => { window.removeEventListener('keydown', onKey); clearHighlight(); });
watch(active, (on) => { if (!on) clearHighlight(); });

function readFirst() {
  stop();
  navigateTo('/sobre');
}
</script>

<template>
  <!-- First visit -->
  <UModal v-model:open="welcome" :dismissible="false" :ui="{ content: 'max-w-md' }">
    <template #content>
      <div class="p-6">
        <span class="inline-flex size-10 items-center justify-center rounded-[11px] bg-primary text-inverted shadow-sm"><UIcon name="i-lucide-repeat-2" class="size-5" /></span>
        <h2 class="mt-4 text-xl font-semibold tracking-tight text-highlighted">Boas-vindas ao hub, {{ me?.person?.name?.split(' ')[0] }}</h2>
        <p class="mt-2 text-sm leading-relaxed text-muted">
          <template v-if="isClient">Aqui você acompanha seus pedidos, responde ao time e aceita entregas, sem esperar reunião.</template>
          <template v-else>Aqui fica tudo o que o time decide e constrói com a IA: intenções, verificações, decisões e o que depende de você.</template>
          Quer um tour rápido? São {{ steps.length }} passos, cerca de um minuto.
        </p>
        <div class="mt-6 flex flex-col gap-2">
          <UButton icon="i-lucide-map" label="Fazer o tour" block size="lg" @click="start()" />
          <UButton icon="i-lucide-book-open" label="Antes, ler o que é o Aigile" color="neutral" variant="outline" block @click="readFirst()" />
          <UButton label="Agora não" color="neutral" variant="ghost" block @click="stop()" />
        </div>
        <p class="mt-3 text-center text-xs text-dimmed">Você pode fazer o tour depois pelo menu do seu nome.</p>
      </div>
    </template>
  </UModal>

  <!-- Step card -->
  <Transition enter-from-class="opacity-0 translate-y-2" leave-to-class="opacity-0 translate-y-2" enter-active-class="transition duration-200 ease-out" leave-active-class="transition duration-150 ease-in">
    <div v-if="active && current" role="dialog" aria-live="polite" :aria-label="`Tour, passo ${step + 1} de ${steps.length}`"
      class="fixed inset-x-3 bottom-3 z-50 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[22rem]">
      <div class="surface overflow-hidden ring-1 ring-primary/25">
        <div class="h-1 bg-elevated"><div class="h-full bg-primary transition-[width] duration-300" :style="{ width: `${((step + 1) / steps.length) * 100}%` }" /></div>
        <div class="p-4">
          <div class="flex items-start gap-3">
            <span class="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><UIcon :name="current.icon" class="size-[18px]" /></span>
            <div class="min-w-0 flex-1">
              <p class="num text-xs text-muted">Passo {{ step + 1 }} de {{ steps.length }}</p>
              <h2 class="font-semibold text-highlighted">{{ current.title }}</h2>
            </div>
            <UButton icon="i-lucide-x" size="xs" color="neutral" variant="ghost" aria-label="Fechar o tour" @click="stop()" />
          </div>
          <p class="mt-2 text-sm leading-relaxed text-muted">{{ current.text }}</p>
          <div class="mt-4 flex items-center justify-between gap-2">
            <UButton v-if="step > 0" icon="i-lucide-arrow-left" label="Voltar" size="sm" color="neutral" variant="ghost" @click="go(step - 1)" />
            <span v-else />
            <UButton :label="last ? 'Concluir' : 'Próximo'" :trailing-icon="last ? 'i-lucide-check' : 'i-lucide-arrow-right'" size="sm" @click="next()" />
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style>
.tour-target {
  position: relative;
  z-index: 1;
  border-radius: var(--radius-card);
  outline: 2px solid var(--ui-primary);
  outline-offset: 4px;
  box-shadow: 0 0 0 8px color-mix(in oklab, var(--ui-primary) 14%, transparent);
  transition: outline-color 0.2s, box-shadow 0.2s;
}
</style>

<script setup lang="ts">
import type { DropdownMenuItem, NavigationMenuItem } from '@nuxt/ui';

const { me } = useMe();
const route = useRoute();
const person = computed(() => me.value?.person);
const isClient = computed(() => person.value?.role === 'client');
const hasProject = computed(() => Boolean(me.value?.project && person.value?.role));
const canManage = computed(() => Boolean(person.value?.isAdmin || person.value?.manager));
const { start: startTour } = useHubTour();
const { connected } = useLive();

const items = computed<NavigationMenuItem[][]>(() => {
  const foot: NavigationMenuItem[] = [
    { label: 'O que é o Aigile', icon: 'i-lucide-book-open', to: '/sobre' },
    ...(hasProject.value ? [{ label: 'Tokens de IA', icon: 'i-lucide-key-round', to: '/tokens' }] : []),
    ...(hasProject.value && canManage.value ? [{ label: 'Projeto e pessoas', icon: 'i-lucide-settings-2', to: '/projeto' }] : []),
  ];
  if (!hasProject.value) return [[{ label: 'Projetos', icon: 'i-lucide-folders', to: '/projetos' }, { label: 'Minha conta', icon: 'i-lucide-circle-user', to: '/conta' }], foot];
  if (isClient.value) {
    return [[
      { label: 'Meus pedidos', icon: 'i-lucide-inbox', to: '/cliente' },
      { label: 'Assistente de IA', icon: 'i-lucide-messages-square', to: '/assistente' },
    ], foot];
  }
  return [[
    { label: 'Trabalho', type: 'label' },
    { label: 'Quadro do laço', icon: 'i-lucide-kanban', to: '/' },
    { label: 'Assistente de IA', icon: 'i-lucide-messages-square', to: '/assistente' },
    { label: 'Ritos do time', icon: 'i-lucide-calendar-check', to: '/ritos' },
    { label: 'Reuniões', icon: 'i-lucide-users', to: '/reunioes' },
    { label: 'Acompanhar', type: 'label' },
    { label: 'Fluxo e previsão', icon: 'i-lucide-chart-line', to: '/fluxo' },
    { label: 'Histórico', icon: 'i-lucide-history', to: '/historico' },
    { label: 'Ferramentas', type: 'label' },
    { label: 'Agir pelo hub', icon: 'i-lucide-square-terminal', to: '/agir' },
  ], foot];
});

// The projects of this account; choosing one opens it in this browser.
const projectMenu = computed<DropdownMenuItem[][]>(() => [
  [{ label: 'Seus projetos', type: 'label' as const }, ...(me.value?.projects ?? []).map((p) => ({
    label: p.name,
    icon: p.slug === me.value?.project?.slug ? 'i-lucide-check' : p.role === 'client' ? 'i-lucide-briefcase' : 'i-lucide-folder',
    onSelect: () => { if (p.slug !== me.value?.project?.slug) openProject(p.slug); },
  }))],
  [{ label: person.value?.isAdmin ? 'Todos os projetos e novo projeto' : 'Todos os projetos', icon: 'i-lucide-folders', to: '/projetos' }],
]);

async function logout() {
  await $fetch('/api/auth/logout', { method: 'POST' });
  me.value = null;
  await navigateTo('/entrar');
}

const userMenu = computed(() => [[
  { label: person.value?.name ?? '', type: 'label' as const },
  { label: person.value?.function ?? (person.value?.isAdmin ? 'Administra o hub' : 'Sem projeto ainda'), icon: 'i-lucide-id-card', disabled: true },
], [
  { label: 'Minha conta', icon: 'i-lucide-circle-user', to: '/conta' },
  ...(hasProject.value ? [{ label: 'Fazer o tour', icon: 'i-lucide-map', onSelect: () => startTour() }] : []),
  { label: 'O que é o Aigile', icon: 'i-lucide-book-open', to: '/sobre' },
], [
  { label: 'Sair', icon: 'i-lucide-log-out', onSelect: logout },
]]);
</script>

<template>
  <UDashboardGroup unit="rem">
    <UDashboardSidebar id="main" collapsible resizable :default-size="16" class="bg-elevated/40" :ui="{ footer: 'lg:border-t lg:border-default', header: 'h-16' }">
      <template #header="{ collapsed }">
        <UDropdownMenu :items="projectMenu" :content="{ align: 'start', collisionPadding: 12 }" :ui="{ content: 'min-w-60' }">
          <button type="button" class="flex w-full min-w-0 items-center gap-2.5 rounded-md text-left focus-visible:outline-2 focus-visible:outline-primary" :aria-label="`Projeto aberto: ${me?.project?.name ?? 'nenhum'}. Trocar de projeto`">
            <span class="relative inline-flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-primary text-inverted shadow-sm">
              <UIcon name="i-lucide-repeat-2" class="size-[18px]" />
              <span v-if="hasProject" class="absolute -right-0.5 -top-0.5 size-2.5 rounded-full ring-2 ring-(--ui-bg-elevated)" :class="connected ? 'bg-success' : 'bg-(--ui-border-accented)'" />
            </span>
            <span v-if="!collapsed" class="min-w-0 flex-1 leading-tight">
              <span class="block truncate text-sm font-semibold text-highlighted">{{ me?.project?.name ?? me?.hub ?? 'Hub Aigile' }}</span>
              <span class="block truncate text-xs text-muted">{{ !hasProject ? 'Nenhum projeto aberto' : `${isClient ? 'Área do cliente' : 'Área do time'} · ${connected ? 'ao vivo' : 'reconectando'}` }}</span>
            </span>
            <UIcon v-if="!collapsed" name="i-lucide-chevrons-up-down" class="size-4 shrink-0 text-dimmed" />
          </button>
        </UDropdownMenu>
      </template>

      <template #default="{ collapsed }">
        <UNavigationMenu :collapsed="collapsed" :items="items[0]" orientation="vertical" tooltip popover />
        <UNavigationMenu v-if="items[1]" :collapsed="collapsed" :items="items[1]" orientation="vertical" tooltip class="mt-auto" />
      </template>

      <template #footer="{ collapsed }">
        <UDropdownMenu :items="userMenu" :content="{ align: 'center', collisionPadding: 12 }" :ui="{ content: collapsed ? 'w-48' : 'w-(--reka-dropdown-menu-trigger-width)' }">
          <UButton
            :avatar="{ alt: person?.name, size: 'xs' }"
            :label="collapsed ? undefined : person?.name"
            :trailing-icon="collapsed ? undefined : 'i-lucide-chevrons-up-down'"
            color="neutral" variant="ghost" block :square="collapsed" class="data-[state=open]:bg-elevated"
          />
        </UDropdownMenu>
        <UColorModeButton v-if="!collapsed" color="neutral" variant="ghost" />
      </template>
    </UDashboardSidebar>

    <slot :key="route.path" />
    <TourGuide />
  </UDashboardGroup>
</template>

<script setup lang="ts">
// The projects of this hub that the account reaches, and, for whoever administers the hub, the
// form that registers a new one.
interface ProjectRow { slug: string; name: string; repositories: number; member: boolean; role: 'team' | 'client' | null; function: string | null; manager: boolean }

const { me } = useMe();
const { data, refresh } = await useFetch<{ projects: ProjectRow[]; canCreate: boolean }>('/api/projects');
const projects = computed(() => data.value?.projects ?? []);
const current = computed(() => me.value?.project?.slug);

const open = ref(false);
const busy = ref(false);
const error = ref('');
const FUNCTIONS = ['Dono da intenção', 'Construtor', 'Guardião do harness', 'Dono da intenção · Guardião do harness', 'Construtor · Guardião do harness'];
const form = reactive({ name: '', repositories: '', function: FUNCTIONS[0]! });

async function create() {
  error.value = '';
  busy.value = true;
  try {
    const repositories = form.repositories.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    const created = await $fetch<{ slug: string }>('/api/projects', { method: 'POST', body: { name: form.name, repositories, function: form.function } });
    // Straight to the project's settings: the next step is inviting people.
    openProject(created.slug, '/projeto');
  } catch (err: any) {
    error.value = err?.data?.statusMessage ?? err?.message;
    busy.value = false;
  }
}

watch(open, (on) => { if (on) Object.assign(form, { name: '', repositories: '', function: FUNCTIONS[0] }); error.value = ''; });
onMounted(() => { void refresh(); });
</script>

<template>
  <UDashboardPanel id="projetos">
    <template #header>
      <UDashboardNavbar title="Projetos">
        <template #leading><UDashboardSidebarCollapse /></template>
        <template #right>
          <UButton v-if="data?.canCreate" icon="i-lucide-plus" label="Novo projeto" @click="open = true" />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <PageIntro text="Cada projeto tem a própria fila, intenções, harness, registros, repositórios e pessoas. Uma conta pode estar em vários, com um papel em cada um." />

      <div v-if="projects.length" class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <div v-for="p in projects" :key="p.slug" class="surface flex flex-col gap-3 p-4">
          <div class="flex items-start gap-3">
            <span class="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><UIcon :name="p.role === 'client' ? 'i-lucide-briefcase' : 'i-lucide-folder'" class="size-5" /></span>
            <div class="min-w-0 flex-1">
              <h2 class="truncate font-semibold text-highlighted">{{ p.name }}</h2>
              <p class="text-xs text-muted">{{ p.member ? (p.role === 'client' ? 'Você é cliente' : p.function) : 'Você administra, sem participar' }} · {{ p.repositories }} {{ p.repositories === 1 ? 'repositório' : 'repositórios' }}</p>
            </div>
            <UBadge v-if="p.slug === current" label="aberto" color="primary" variant="subtle" size="sm" />
          </div>
          <div class="mt-auto flex flex-wrap gap-2">
            <UButton v-if="p.member && p.slug !== current" size="sm" icon="i-lucide-arrow-right" label="Abrir" @click="openProject(p.slug)" />
            <UButton v-else-if="p.member" size="sm" color="neutral" variant="soft" icon="i-lucide-arrow-right" label="Ir para o projeto" :to="p.role === 'client' ? '/cliente' : '/'" />
            <UButton v-if="p.manager" size="sm" color="neutral" variant="ghost" icon="i-lucide-settings-2" label="Projeto e pessoas" :to="{ path: '/projeto', query: { p: p.slug } }" />
          </div>
        </div>
      </div>

      <div v-else class="mx-auto mt-10 max-w-md text-center">
        <span class="inline-flex size-12 items-center justify-center rounded-xl bg-elevated text-muted"><UIcon name="i-lucide-folders" class="size-6" /></span>
        <template v-if="data?.canCreate">
          <h2 class="mt-4 text-lg font-semibold text-highlighted">Crie o seu primeiro projeto</h2>
          <p class="mt-1 text-sm text-muted">Você passa a administrá-lo: dá o nome, liga os repositórios do GitHub, informa as chaves do projeto e convida o time e o cliente. Para entrar num projeto que já existe, use o link de convite de quem o administra.</p>
          <UButton class="mt-4" icon="i-lucide-plus" label="Novo projeto" @click="open = true" />
        </template>
        <template v-else>
          <h2 class="mt-4 text-lg font-semibold text-highlighted">Você ainda não está em nenhum projeto</h2>
          <p class="mt-1 text-sm text-muted">Sua conta existe, mas ninguém a colocou num projeto. Peça a quem administra o projeto um convite para {{ me?.person?.email ?? 'a sua conta' }}.</p>
        </template>
      </div>

      <UModal v-model:open="open" title="Novo projeto" description="Um projeto reúne um time, um cliente e os repositórios de um produto.">
        <template #body>
          <form id="novo-projeto" class="space-y-4" @submit.prevent="create">
            <UFormField label="Nome do projeto" required>
              <UInput v-model="form.name" placeholder="Loja online" required maxlength="80" autofocus class="w-full" />
            </UFormField>
            <UFormField label="Repositórios no GitHub" help="Um por linha, no formato dono/repositorio. Pode ficar vazio e ser preenchido depois.">
              <UTextarea v-model="form.repositories" :rows="3" placeholder="empresa/loja-web&#10;empresa/loja-api" class="w-full font-mono text-sm" />
            </UFormField>
            <UFormField label="Sua função no projeto" help="Você entra no time e administra o projeto. Dá para mudar depois.">
              <USelect v-model="form.function" :items="FUNCTIONS" class="w-full" />
            </UFormField>
            <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" />
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton color="neutral" variant="ghost" label="Cancelar" @click="open = false" />
            <UButton type="submit" form="novo-projeto" :loading="busy" label="Criar projeto" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
// The person's account: how they sign in and the password. For whoever administers the hub, also
// every account of the hub.
interface AccountRow { id: number; name: string; email: string | null; githubLogin: string | null; isAdmin: boolean; active: boolean; hasPassword: boolean; hasGoogle: boolean; projects: string[] }

const { me, refresh: refreshMe } = useMe();
const toast = useToast();
const person = computed(() => me.value?.person);
const fail = (err: any) => toast.add({ title: 'O hub recusou', description: err?.data?.statusMessage ?? err?.message, color: 'error', icon: 'i-lucide-shield-alert', duration: 8000 });

// A sign-in that came back with a refusal (Google or GitHub already connected elsewhere) says so here.
onMounted(async () => {
  await refreshMe();
  if (me.value?.notice) toast.add({ title: 'Não foi possível conectar', description: me.value.notice, color: 'error', duration: 9000 });
});

const password = reactive({ current: '', next: '' });
const saving = ref(false);
async function savePassword() {
  saving.value = true;
  try {
    await $fetch('/api/auth/password', { method: 'POST', body: { current: password.current, next: password.next } });
    Object.assign(password, { current: '', next: '' });
    toast.add({ title: 'Senha salva', description: 'As outras sessões desta conta foram encerradas.', color: 'success', icon: 'i-lucide-check' });
    await refreshMe();
  } catch (err) { fail(err); } finally { saving.value = false; }
}

const isAdmin = computed(() => Boolean(person.value?.isAdmin));
const { data: accounts, refresh } = await useFetch<AccountRow[]>('/api/admin/people', { immediate: isAdmin.value, default: () => [] });
const resetLink = ref<{ name: string; link: string; hours: number } | null>(null);

async function update(a: AccountRow, change: { active?: boolean; isAdmin?: boolean }) {
  if (change.active === false && !confirm(`Desativar a conta de ${a.name}? Ela deixa de entrar no hub e os tokens de IA dela param. O histórico fica.`)) return;
  try {
    await $fetch(`/api/admin/people/${a.id}`, { method: 'PATCH', body: change });
  } catch (err) { fail(err); }
  await refresh();
}
async function makeReset(a: AccountRow) {
  try {
    const r = await $fetch<{ link: string; hours: number }>(`/api/admin/people/${a.id}/reset`, { method: 'POST' });
    resetLink.value = { name: a.name, ...r };
  } catch (err) { fail(err); }
}
async function copy(text: string) {
  await navigator.clipboard.writeText(text);
  toast.add({ title: 'Copiado', icon: 'i-lucide-copy', duration: 1500 });
}
</script>

<template>
  <UDashboardPanel id="conta">
    <template #header>
      <UDashboardNavbar title="Minha conta">
        <template #leading><UDashboardSidebarCollapse /></template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="mx-auto max-w-3xl space-y-6">
        <UCard>
          <template #header><p class="font-medium text-highlighted">Você no hub</p></template>
          <dl class="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[10rem_1fr]">
            <dt class="text-muted">Nome nos registros</dt>
            <dd class="text-highlighted">{{ person?.name }} <span class="text-xs text-dimmed">· não muda, porque identifica você no histórico</span></dd>
            <dt class="text-muted">E-mail</dt>
            <dd>{{ person?.email ?? 'sem e-mail' }}</dd>
            <dt class="text-muted">Projetos</dt>
            <dd>
              <span v-if="!me?.projects.length" class="text-muted">nenhum ainda</span>
              <span v-for="p in me?.projects ?? []" :key="p.slug" class="mr-2 inline-flex items-center gap-1"><UBadge :label="p.name" color="neutral" variant="subtle" /><span class="text-xs text-muted">{{ p.role === 'client' ? 'Cliente' : p.function }}</span></span>
            </dd>
            <dt v-if="person?.isAdmin" class="text-muted">Administração</dt>
            <dd v-if="person?.isAdmin">Você administra este hub: cadastra projetos e cuida das contas.</dd>
          </dl>
        </UCard>

        <UCard>
          <template #header><p class="font-medium text-highlighted">Como você entra</p></template>
          <ul class="divide-y divide-default text-sm">
            <li class="flex items-center gap-3 py-2.5">
              <UIcon name="i-lucide-key-round" class="size-4 text-muted" />
              <span class="flex-1">E-mail e senha</span>
              <UBadge :label="person?.hasPassword ? 'ativo' : 'sem senha'" :color="person?.hasPassword ? 'success' : 'neutral'" variant="subtle" />
            </li>
            <li v-if="me?.login.google || person?.hasGoogle" class="flex items-center gap-3 py-2.5">
              <UIcon name="i-simple-icons-google" class="size-4 text-muted" />
              <span class="flex-1">Google</span>
              <UBadge v-if="person?.hasGoogle" label="conectado" color="success" variant="subtle" />
              <UButton v-else size="sm" color="neutral" variant="soft" to="/api/auth/google" external label="Conectar" />
            </li>
            <li v-if="me?.login.github || person?.github" class="flex items-center gap-3 py-2.5">
              <UIcon name="i-simple-icons-github" class="size-4 text-muted" />
              <span class="flex-1">GitHub<span v-if="person?.github" class="text-muted"> · {{ person.github }}</span></span>
              <UBadge v-if="person?.github" label="conectado" color="success" variant="subtle" />
              <UButton v-else-if="me?.login.github" size="sm" color="neutral" variant="soft" to="/api/auth/github" external label="Conectar" />
            </li>
          </ul>
          <form v-if="person?.email" class="mt-4 grid gap-3 border-t border-default pt-4 sm:grid-cols-2" @submit.prevent="savePassword">
            <UFormField v-if="person.hasPassword" label="Senha atual" required><UInput v-model="password.current" type="password" autocomplete="current-password" required class="w-full" /></UFormField>
            <UFormField :label="person.hasPassword ? 'Nova senha' : 'Criar uma senha'" required help="Pelo menos 10 caracteres."><UInput v-model="password.next" type="password" autocomplete="new-password" required minlength="10" class="w-full" /></UFormField>
            <div class="sm:col-span-2"><UButton type="submit" :loading="saving" icon="i-lucide-save" :label="person.hasPassword ? 'Trocar a senha' : 'Salvar a senha'" /></div>
          </form>
        </UCard>

        <UCard v-if="isAdmin" :ui="{ body: 'p-0 sm:p-0' }">
          <template #header>
            <p class="font-medium text-highlighted">Contas do hub</p>
            <p class="text-sm text-muted">Todas as pessoas com conta, em qualquer projeto. Para pôr alguém num projeto, use a página Projeto e pessoas do projeto.</p>
          </template>
          <div v-if="resetLink" class="space-y-2 border-b border-default p-4">
            <UAlert color="warning" variant="subtle" icon="i-lucide-eye" :title="`Link de nova senha para ${resetLink.name}. Copie agora: não aparece de novo. Vale ${resetLink.hours} horas e uma vez só.`" />
            <div class="flex items-center gap-2 rounded-md bg-elevated p-2 font-mono text-xs">
              <span class="min-w-0 flex-1 break-all">{{ resetLink.link }}</span>
              <UButton icon="i-lucide-copy" color="neutral" variant="ghost" aria-label="Copiar o link" @click="copy(resetLink.link)" />
            </div>
          </div>
          <ul class="divide-y divide-default">
            <li v-for="a in accounts" :key="a.id" class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium" :class="a.active ? 'text-highlighted' : 'text-dimmed line-through'">{{ a.name }}</p>
                <p class="truncate text-xs text-muted">{{ a.email ?? (a.githubLogin ? `GitHub: ${a.githubLogin}` : 'sem e-mail') }} · {{ a.projects.length ? a.projects.join(', ') : 'em nenhum projeto' }}</p>
              </div>
              <USwitch :model-value="a.isAdmin" :disabled="!a.active" label="Administra" size="sm" @update:model-value="(v: boolean) => update(a, { isAdmin: v })" />
              <UButton v-if="a.active && a.email" size="sm" color="neutral" variant="ghost" icon="i-lucide-key-round" label="Link de nova senha" @click="makeReset(a)" />
              <UButton v-if="a.active" size="sm" color="error" variant="ghost" icon="i-lucide-user-x" :aria-label="`Desativar a conta de ${a.name}`" @click="update(a, { active: false })" />
              <UButton v-else size="sm" color="neutral" variant="ghost" icon="i-lucide-undo-2" label="Reativar" @click="update(a, { active: true })" />
            </li>
          </ul>
        </UCard>
      </div>
    </template>
  </UDashboardPanel>
</template>

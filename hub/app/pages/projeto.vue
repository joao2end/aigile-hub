<script setup lang="ts">
// Settings of one project, for whoever administers it: name and repositories, its own keys
// (ProjectIntegrations), the GitHub webhook, the people and their invitations. ?p=<slug> opens a project other than the one this browser has open.
interface Member { id: number; name: string; email: string | null; githubLogin: string | null; role: 'team' | 'client'; function: string; manager: boolean; active: boolean }
interface Invite { id: number; email: string | null; role: 'team' | 'client'; function: string | null; manager: boolean; createdBy: string; expiresAt: string }
interface Settings {
  slug: string; name: string; repositories: { id: string; github: string; branch?: string }[];
  webhook: { url: string; secret: string; events: string[] }; members: Member[]; invites: Invite[];
}

const { me, refresh: refreshMe } = useMe();
const route = useRoute();
const toast = useToast();
const slug = computed(() => String(route.query.p ?? me.value?.project?.slug ?? ''));
const { data, refresh, error: loadError } = await useFetch<Settings>(() => `/api/projects/${slug.value}`);
const api = (path = '') => `/api/projects/${slug.value}${path}`;
const fail = (err: any) => toast.add({ title: 'O hub recusou', description: err?.data?.statusMessage ?? err?.message, color: 'error', icon: 'i-lucide-shield-alert', duration: 8000 });
const copy = async (text: string, what = 'Copiado') => { await navigator.clipboard.writeText(text); toast.add({ title: what, icon: 'i-lucide-copy', duration: 1500 }); };

// ---------- name and repositories ----------
const general = reactive({ name: '', repositories: [] as { github: string; branch: string }[] });
watch(data, (d) => {
  if (!d) return;
  general.name = d.name;
  general.repositories = d.repositories.map((r) => ({ github: r.github, branch: r.branch ?? '' }));
}, { immediate: true });
const saving = ref(false);
async function saveGeneral() {
  saving.value = true;
  try {
    await $fetch(api(), { method: 'PATCH', body: { name: general.name, repositories: general.repositories.filter((r) => r.github.trim()) } });
    toast.add({ title: 'Projeto salvo', color: 'success', icon: 'i-lucide-check' });
    await Promise.all([refresh(), refreshMe()]);
  } catch (err) { fail(err); } finally { saving.value = false; }
}

// ---------- webhook ----------
const showSecret = ref(false);
async function rotateSecret() {
  if (!confirm('Gerar um segredo novo? Os webhooks já criados no GitHub param de funcionar até você trocar o segredo neles.')) return;
  try {
    await $fetch(api(), { method: 'PATCH', body: { rotateWebhookSecret: true } });
    await refresh();
    showSecret.value = true;
  } catch (err) { fail(err); }
}

// ---------- people ----------
const FUNCTIONS = ['Dono da intenção', 'Construtor', 'Guardião do harness', 'Dono da intenção · Guardião do harness', 'Construtor · Guardião do harness'];
const ROLES = [{ label: 'Time', value: 'team' }, { label: 'Cliente', value: 'client' }];
const members = computed(() => (data.value?.members ?? []).filter((m) => m.active));
const former = computed(() => (data.value?.members ?? []).filter((m) => !m.active));

async function updateMember(m: Member, change: Partial<Pick<Member, 'role' | 'function' | 'manager' | 'active'>>) {
  if (change.role === 'client') Object.assign(change, { function: 'Cliente', manager: false });
  if (change.role === 'team' && m.role === 'client') Object.assign(change, { function: 'Construtor' });
  try {
    await $fetch(api(`/members/${m.id}`), { method: 'PATCH', body: change });
    await Promise.all([refresh(), refreshMe()]);
  } catch (err) { fail(err); await refresh(); }
}
async function remove(m: Member) {
  if (!confirm(`Tirar ${m.name} do projeto? O que ${m.name} registrou continua no histórico; o acesso e os tokens de IA param de funcionar aqui.`)) return;
  await updateMember(m, { active: false });
}

const invite = reactive({ email: '', role: 'team' as 'team' | 'client', function: FUNCTIONS[1]!, manager: false });
const inviting = ref(false);
const lastLink = ref<{ link: string; days: number; email: string } | null>(null);
async function sendInvite() {
  inviting.value = true;
  lastLink.value = null;
  try {
    const r = await $fetch<{ added?: string; link?: string; days?: number }>(api('/members'), { method: 'POST', body: { email: invite.email, role: invite.role, function: invite.role === 'client' ? 'Cliente' : invite.function, manager: invite.manager } });
    if (r.added) toast.add({ title: `${r.added} entrou no projeto`, description: 'A conta já existia no hub, então não precisou de convite.', color: 'success', icon: 'i-lucide-user-check' });
    else lastLink.value = { link: r.link!, days: r.days!, email: invite.email };
    invite.email = '';
    await refresh();
  } catch (err) { fail(err); } finally { inviting.value = false; }
}
async function cancelInvite(i: Invite) {
  try {
    await $fetch(api(`/invites/${i.id}`), { method: 'DELETE' });
    await refresh();
  } catch (err) { fail(err); }
}
</script>

<template>
  <UDashboardPanel id="projeto">
    <template #header>
      <UDashboardNavbar :title="data ? `Projeto ${data.name}` : 'Projeto'">
        <template #leading><UDashboardSidebarCollapse /></template>
        <template #right><UButton color="neutral" variant="ghost" icon="i-lucide-folders" label="Todos os projetos" to="/projetos" /></template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UAlert v-if="loadError" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="(loadError.data as any)?.statusMessage ?? 'Projeto não encontrado.'" />
      <div v-else-if="data" class="mx-auto max-w-3xl space-y-6">
        <PageIntro text="O que este projeto é para o hub: de quais repositórios ele lê o código, com quais chaves, e quem pode entrar. As mudanças valem na hora, sem reiniciar nada." />

        <UCard>
          <template #header><p class="font-medium text-highlighted">Nome e repositórios</p></template>
          <form class="space-y-4" @submit.prevent="saveGeneral">
            <UFormField label="Nome do projeto" required><UInput v-model="general.name" required maxlength="80" class="w-full sm:w-96" /></UFormField>
            <UFormField label="Repositórios no GitHub" help="O hub só lê: código, pull requests e checagens. Uma intenção se liga ao código pelo id dela (I-007) no nome do ramo, no título do pull request ou na mensagem do commit.">
              <div class="space-y-2">
                <div v-for="(r, n) in general.repositories" :key="n" class="flex gap-2">
                  <UInput v-model="r.github" placeholder="dono/repositorio" class="flex-1 font-mono" :aria-label="`Repositório ${n + 1}`" />
                  <UInput v-model="r.branch" placeholder="ramo (main)" class="w-36 font-mono" :aria-label="`Ramo do repositório ${n + 1}`" />
                  <UButton color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="`Tirar o repositório ${n + 1}`" @click="general.repositories.splice(n, 1)" />
                </div>
                <UButton size="sm" color="neutral" variant="soft" icon="i-lucide-plus" label="Adicionar repositório" @click="general.repositories.push({ github: '', branch: '' })" />
              </div>
            </UFormField>
            <UButton type="submit" :loading="saving" icon="i-lucide-save" label="Salvar" />
          </form>
        </UCard>

        <ProjectIntegrations :slug="data.slug" :has-repositories="data.repositories.length > 0" />

        <UCard>
          <template #header><p class="font-medium text-highlighted">Webhook do GitHub</p></template>
          <div class="space-y-3 text-sm">
            <p class="text-muted">Em cada repositório do projeto, crie um webhook (Settings → Webhooks) com os valores abaixo. Assim cada pull request, commit e checagem aparece na intenção na hora.</p>
            <dl class="space-y-2">
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center">
                <dt class="w-36 shrink-0 text-muted">Payload URL</dt>
                <dd class="flex min-w-0 flex-1 items-center gap-1 rounded-md bg-elevated px-2 py-1 font-mono text-xs"><span class="min-w-0 flex-1 break-all">{{ data.webhook.url }}</span><UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-copy" aria-label="Copiar o endereço" @click="copy(data.webhook.url)" /></dd>
              </div>
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center">
                <dt class="w-36 shrink-0 text-muted">Content type</dt>
                <dd class="font-mono text-xs">application/json</dd>
              </div>
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center">
                <dt class="w-36 shrink-0 text-muted">Secret</dt>
                <dd class="flex min-w-0 flex-1 items-center gap-1 rounded-md bg-elevated px-2 py-1 font-mono text-xs">
                  <span class="min-w-0 flex-1 break-all">{{ showSecret ? data.webhook.secret : '•'.repeat(32) }}</span>
                  <UButton size="xs" color="neutral" variant="ghost" :icon="showSecret ? 'i-lucide-eye-off' : 'i-lucide-eye'" :aria-label="showSecret ? 'Esconder o segredo' : 'Mostrar o segredo'" @click="showSecret = !showSecret" />
                  <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-copy" aria-label="Copiar o segredo" @click="copy(data.webhook.secret)" />
                </dd>
              </div>
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center">
                <dt class="w-36 shrink-0 text-muted">Eventos</dt>
                <dd>Pull requests, Pushes, Check runs e Check suites</dd>
              </div>
            </dl>
            <UButton size="sm" color="neutral" variant="soft" icon="i-lucide-refresh-cw" label="Gerar segredo novo" @click="rotateSecret" />
          </div>
        </UCard>

        <UCard :ui="{ body: 'p-0 sm:p-0' }">
          <template #header>
            <p class="font-medium text-highlighted">Pessoas</p>
            <p class="text-sm text-muted">O acesso decide o que a pessoa alcança: o time vê tudo do projeto; o cliente só o canal dele. Quem administra o projeto altera esta página.</p>
          </template>
          <ul class="divide-y divide-default">
            <li v-for="m in members" :key="m.id" class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-highlighted">{{ m.name }}</p>
                <p class="truncate text-xs text-muted">{{ m.email ?? (m.githubLogin ? `GitHub: ${m.githubLogin}` : 'sem e-mail') }}</p>
              </div>
              <USelect :model-value="m.role" :items="ROLES" size="sm" class="w-28" :aria-label="`Acesso de ${m.name}`" @update:model-value="(v: any) => updateMember(m, { role: v })" />
              <USelect v-if="m.role === 'team'" :model-value="m.function" :items="FUNCTIONS.includes(m.function) ? FUNCTIONS : [m.function, ...FUNCTIONS]" size="sm" class="w-56" :aria-label="`Função de ${m.name}`" @update:model-value="(v: any) => updateMember(m, { function: v })" />
              <span v-else class="hidden w-56 sm:block" />
              <USwitch :model-value="m.manager" :disabled="m.role !== 'team'" label="Administra" size="sm" @update:model-value="(v: boolean) => updateMember(m, { manager: v })" />
              <UButton size="sm" color="error" variant="ghost" icon="i-lucide-user-minus" :aria-label="`Tirar ${m.name} do projeto`" @click="remove(m)" />
            </li>
            <li v-if="!members.length" class="px-4 py-6 text-center text-sm text-dimmed">Ninguém no projeto ainda. Convide a primeira pessoa abaixo.</li>
            <li v-for="m in former" :key="m.id" class="flex items-center gap-3 px-4 py-2 text-sm text-dimmed">
              <span class="min-w-0 flex-1 truncate line-through">{{ m.name }}</span>
              <span class="text-xs">saiu do projeto</span>
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-undo-2" label="Trazer de volta" @click="updateMember(m, { active: true })" />
            </li>
          </ul>
        </UCard>

        <UCard>
          <template #header>
            <p class="font-medium text-highlighted">Convidar</p>
            <p class="text-sm text-muted">Quem já tem conta no hub entra na hora. Para os demais o hub gera um link de uso único, que você envia pelo canal que o time já usa. O hub não manda e-mail.</p>
          </template>
          <form class="grid gap-3 sm:grid-cols-2" @submit.prevent="sendInvite">
            <UFormField label="E-mail" help="Com o e-mail, o convite só serve para essa pessoa, e quem entra com Google nem precisa do link." class="sm:col-span-2">
              <UInput v-model="invite.email" type="email" placeholder="pessoa@empresa.com" class="w-full" />
            </UFormField>
            <UFormField label="Acesso"><USelect v-model="invite.role" :items="ROLES" class="w-full" /></UFormField>
            <UFormField v-if="invite.role === 'team'" label="Função"><USelect v-model="invite.function" :items="FUNCTIONS" class="w-full" /></UFormField>
            <div class="flex items-center justify-between gap-3 sm:col-span-2">
              <USwitch v-model="invite.manager" :disabled="invite.role !== 'team'" label="Também administra o projeto" />
              <UButton type="submit" :loading="inviting" icon="i-lucide-user-plus" label="Convidar" />
            </div>
          </form>
          <div v-if="lastLink" class="mt-4 space-y-2">
            <UAlert color="warning" variant="subtle" icon="i-lucide-eye" :title="`Copie agora: o link não aparece de novo. Vale ${lastLink.days} dias e uma vez só.`" />
            <div class="flex items-center gap-2 rounded-md bg-elevated p-2 font-mono text-xs">
              <span class="min-w-0 flex-1 break-all">{{ lastLink.link }}</span>
              <UButton icon="i-lucide-copy" color="neutral" variant="ghost" aria-label="Copiar o link do convite" @click="copy(lastLink.link, 'Link copiado')" />
            </div>
          </div>
          <ul v-if="data.invites.length" class="mt-4 divide-y divide-default rounded-lg border border-default">
            <li v-for="i in data.invites" :key="i.id" class="flex items-center gap-3 px-3 py-2 text-sm">
              <UIcon name="i-lucide-mail" class="size-4 shrink-0 text-muted" />
              <span class="min-w-0 flex-1 truncate">{{ i.email ?? 'link sem e-mail' }} <span class="text-muted">· {{ i.role === 'client' ? 'Cliente' : i.function }}{{ i.manager ? ' · administra' : '' }} · até {{ formatDate(i.expiresAt) }}</span></span>
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" label="Cancelar" @click="cancelInvite(i)" />
            </li>
          </ul>
        </UCard>

        <UCard>
          <template #header><p class="font-medium text-highlighted">Ligar a IA de cada pessoa</p></template>
          <p class="text-sm text-muted">Cada pessoa cria o próprio token na página <NuxtLink to="/tokens" class="text-primary hover:underline">Tokens de IA</NuxtLink> e cola a configuração no Claude Code, no Cursor ou em outro cliente MCP da máquina dela. O token vale só para este projeto e age em nome de quem o criou.</p>
        </UCard>
      </div>
    </template>
  </UDashboardPanel>
</template>

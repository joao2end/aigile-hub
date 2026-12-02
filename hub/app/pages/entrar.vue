<script setup lang="ts">
// The way in: sign in, create the hub's first account, accept an invitation or set a new password.
definePageMeta({ layout: false });

interface LinkInfo { kind: 'invite' | 'reset'; project?: string; role?: 'team' | 'client'; function?: string; email?: string | null; by?: string; name?: string }

const { me, refresh } = useMe();
const route = useRoute();
const toast = useToast();

const inviteToken = computed(() => String(route.query.convite ?? ''));
const resetToken = computed(() => String(route.query.redefinir ?? ''));
const link = ref<LinkInfo | null>(null);
const linkError = ref('');
const signedIn = computed(() => me.value?.person ?? null);

type Mode = 'setup' | 'login' | 'register' | 'reset';
const mode = ref<Mode>('login');
const form = reactive({ name: '', email: '', password: '', setupToken: '' });
const busy = ref(false);
const error = ref('');
const chosen = ref<string>();

onMounted(async () => {
  const token = resetToken.value || inviteToken.value;
  if (token) {
    try {
      link.value = await $fetch<LinkInfo>(`/api/invites/${encodeURIComponent(token)}`);
      if (link.value.email) form.email = link.value.email;
    } catch (err: any) {
      linkError.value = err?.data?.statusMessage ?? 'Este link não vale mais.';
    }
  }
  const wantsAccount = route.query.conta === 'nova' && me.value?.login.signup === 'open';
  const setup = me.value?.setup === true || (me.value?.setup === 'on-request' && route.query.instalar !== undefined);
  mode.value = setup ? 'setup' : link.value?.kind === 'reset' ? 'reset' : link.value?.kind === 'invite' || wantsAccount ? 'register' : 'login';
});

const title = computed(() => ({
  setup: 'Criar a conta de quem administra o hub',
  login: 'Entrar',
  register: 'Criar sua conta',
  reset: 'Definir uma nova senha',
}[mode.value]));
const googleUrl = computed(() => `/api/auth/google${inviteToken.value && link.value?.kind === 'invite' ? `?convite=${encodeURIComponent(inviteToken.value)}` : ''}`);
const canRegister = computed(() => link.value?.kind === 'invite' || me.value?.login.signup === 'open');
const roleText = computed(() => (link.value?.role === 'client' ? 'cliente' : `parte do time (${link.value?.function})`));

async function finish() {
  await refresh();
  // Someone who already had an account and came through an invitation joins the project now.
  if (link.value?.kind === 'invite' && mode.value === 'login') await accept();
  else await navigateTo('/');
}

async function accept() {
  busy.value = true;
  try {
    const r = await $fetch<{ project: string; role: string }>('/api/invites/accept', { method: 'POST', body: { token: inviteToken.value } });
    openProject(r.project);
  } catch (err: any) {
    error.value = err?.data?.statusMessage ?? err?.message;
    busy.value = false;
  }
}

async function submit() {
  error.value = '';
  busy.value = true;
  try {
    if (mode.value === 'setup') await $fetch('/api/auth/setup', { method: 'POST', body: { name: form.name, email: form.email, password: form.password, setupToken: form.setupToken } });
    else if (mode.value === 'register') await $fetch('/api/auth/register', { method: 'POST', body: { name: form.name, email: form.email, password: form.password, invite: inviteToken.value || undefined } });
    else if (mode.value === 'reset') await $fetch('/api/auth/reset', { method: 'POST', body: { token: resetToken.value, password: form.password } });
    else await $fetch('/api/auth/login', { method: 'POST', body: { email: form.email, password: form.password } });
    await finish();
  } catch (err: any) {
    error.value = err?.data?.statusMessage ?? err?.message ?? 'Não foi possível continuar.';
  } finally {
    busy.value = false;
  }
}

const team = computed(() => me.value?.login.devPeople.filter((p) => p.role === 'team') ?? []);
const clients = computed(() => me.value?.login.devPeople.filter((p) => p.role === 'client') ?? []);
const iconOf = (fn: string) => (fn.startsWith('Dono da intenção') ? 'i-lucide-list-ordered' : fn.includes('Guardião') ? 'i-lucide-shield-check' : 'i-lucide-hammer');

async function devLogin(name: string) {
  chosen.value = name;
  try {
    await $fetch('/api/auth/dev', { method: 'POST', body: { name } });
    await refresh();
    await navigateTo('/');
  } catch (err: any) {
    toast.add({ title: 'Não foi possível entrar', description: err?.data?.statusMessage ?? err?.message, color: 'error' });
    chosen.value = undefined;
  }
}
</script>

<template>
  <div class="min-h-dvh flex items-center justify-center bg-default px-4 py-10">
    <div class="w-full max-w-md space-y-6">
      <div class="text-center space-y-2">
        <span class="inline-flex size-12 items-center justify-center rounded-xl bg-primary text-inverted">
          <UIcon name="i-lucide-repeat-2" class="size-7" />
        </span>
        <h1 class="text-2xl font-semibold text-highlighted">{{ me?.hub ?? 'Hub Aigile' }}</h1>
        <p class="text-muted text-sm">O hub guarda a fila, o laço de cada intenção e a memória do time. As pessoas decidem; a IA registra e consulta.</p>
      </div>

      <UAlert v-if="me?.notice" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="me.notice" />
      <UAlert v-if="linkError" color="warning" variant="subtle" icon="i-lucide-link-2-off" :description="linkError" />
      <UAlert v-if="mode === 'setup'" color="primary" variant="subtle" icon="i-lucide-sparkles" title="Este hub acabou de ser instalado"
        :description="me?.login.signup === 'open'
          ? 'Esta conta administra o servidor: vê as contas e pode ajudar qualquer projeto. Cada projeto continua com os próprios administradores.'
          : 'A primeira conta administra o hub: cadastra os projetos e convida as pessoas. Depois dela, só entra quem for convidado.'" />
      <UAlert v-else-if="link?.kind === 'invite'" color="primary" variant="subtle" icon="i-lucide-mail-open" :title="`Convite para o projeto ${link.project}`"
        :description="`${link.by} convidou você como ${roleText}.${link.email ? ` O convite é para ${link.email}.` : ''}`" />
      <UAlert v-else-if="mode === 'register' && me?.login.signup === 'open'" color="primary" variant="subtle" icon="i-lucide-folder-plus" title="Uma conta, quantos projetos quiser"
        description="Depois de criar a conta, crie um projeto e você passa a administrá-lo: configura as chaves dele e convida o time e o cliente. Para entrar num projeto que já existe, use o link de convite que quem o administra lhe enviar." />
      <UAlert v-else-if="link?.kind === 'reset'" color="primary" variant="subtle" icon="i-lucide-key-round" :title="`Nova senha para ${link.name}`" :description="`A conta entra com ${link.email}. O link vale uma vez.`" />

      <UCard v-if="signedIn && link?.kind === 'invite'">
        <div class="space-y-4">
          <p class="text-sm text-muted">Você está no hub como <b class="text-highlighted">{{ signedIn.name }}</b>.</p>
          <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" />
          <UButton block size="lg" icon="i-lucide-log-in" :loading="busy" :label="`Entrar no projeto ${link.project}`" @click="accept" />
        </div>
      </UCard>

      <UCard v-else>
        <div class="space-y-4">
          <h2 class="text-base font-semibold text-highlighted">{{ title }}</h2>

          <template v-if="mode !== 'setup' && mode !== 'reset' && (me?.login.google || me?.login.github)">
            <div class="space-y-2">
              <UButton v-if="me?.login.google" :to="googleUrl" external block size="lg" icon="i-simple-icons-google" :label="mode === 'register' ? 'Criar conta com Google' : 'Entrar com Google'" color="neutral" variant="outline" />
              <UButton v-if="me?.login.github && mode === 'login'" to="/api/auth/github" external block size="lg" icon="i-simple-icons-github" label="Entrar com GitHub" color="neutral" variant="outline" />
            </div>
            <USeparator label="ou com e-mail e senha" />
          </template>

          <form class="space-y-3" @submit.prevent="submit">
            <UFormField v-if="mode === 'setup' || mode === 'register'" label="Seu nome" required help="É como você aparece em todos os registros do hub. Não muda depois.">
              <UInput v-model="form.name" autocomplete="name" placeholder="Aline" required maxlength="60" class="w-full" />
            </UFormField>
            <UFormField v-if="mode !== 'reset'" label="E-mail" required>
              <UInput v-model="form.email" type="email" autocomplete="email" placeholder="voce@empresa.com" required :disabled="mode === 'register' && Boolean(link?.email)" class="w-full" />
            </UFormField>
            <UFormField :label="mode === 'reset' ? 'Nova senha' : 'Senha'" required :help="mode === 'login' ? undefined : 'Pelo menos 10 caracteres. Uma frase serve.'">
              <UInput v-model="form.password" type="password" :autocomplete="mode === 'login' ? 'current-password' : 'new-password'" required :minlength="mode === 'login' ? undefined : 10" class="w-full" />
            </UFormField>
            <UFormField v-if="mode === 'setup' && me?.setupToken" label="Código de instalação" required help="O valor de AIGILE_SETUP_TOKEN, definido por quem instalou o servidor.">
              <UInput v-model="form.setupToken" type="password" autocomplete="off" required class="w-full" />
            </UFormField>
            <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" />
            <UButton type="submit" block size="lg" :loading="busy" :label="mode === 'setup' ? 'Criar conta e começar' : mode === 'register' ? 'Criar conta' : mode === 'reset' ? 'Salvar senha e entrar' : 'Entrar'" />
          </form>

          <div v-if="mode === 'login' && canRegister" class="text-center text-sm text-muted">
            Ainda não tem conta? <UButton variant="link" class="p-0" label="Criar conta" @click="mode = 'register'; error = ''" />
          </div>
          <div v-else-if="mode === 'register'" class="text-center text-sm text-muted">
            Já tem conta neste hub? <UButton variant="link" class="p-0" label="Entrar" @click="mode = 'login'; error = ''" />
          </div>
          <p v-else-if="mode === 'login'" class="text-center text-xs text-dimmed">Este hub cria conta por convite. Esqueceu a senha? Peça um link de nova senha a quem administra o hub.</p>

          <template v-if="me?.login.dev && mode === 'login'">
            <USeparator :label="me.login.demo ? 'ou entre como alguém do exemplo' : 'ou, só nesta máquina'" />
            <div class="space-y-3">
              <p v-if="me.login.demo" class="text-sm text-muted">Demonstração pública: escolha quem você é. Os dados são de um time fictício e voltam ao estado inicial todo dia.</p>
              <p v-else class="text-sm text-muted">Login de desenvolvimento: escolha quem você é.</p>
              <div v-if="team.length" class="space-y-2">
                <p class="text-xs font-medium uppercase tracking-wide text-dimmed">Time</p>
                <div class="grid grid-cols-2 gap-2">
                  <UButton v-for="p in team" :key="p.name" :loading="chosen === p.name" :icon="iconOf(p.function)" color="neutral" variant="outline" block class="justify-start text-left" @click="devLogin(p.name)">
                    <span class="min-w-0">
                      <span class="block truncate">{{ p.name }}</span>
                      <span class="block text-xs leading-snug font-normal text-muted">{{ p.function }}</span>
                    </span>
                  </UButton>
                </div>
              </div>
              <div v-if="clients.length" class="space-y-2">
                <p class="text-xs font-medium uppercase tracking-wide text-dimmed">Cliente</p>
                <div class="grid grid-cols-2 gap-2">
                  <UButton v-for="p in clients" :key="p.name" :loading="chosen === p.name" icon="i-lucide-briefcase" color="neutral" variant="outline" block class="justify-start text-left" @click="devLogin(p.name)">
                    <span class="min-w-0">
                      <span class="block truncate">{{ p.name }}</span>
                      <span class="block text-xs leading-snug font-normal text-muted">{{ p.function }}</span>
                    </span>
                  </UButton>
                </div>
              </div>
            </div>
          </template>
        </div>
      </UCard>
      <p class="text-center text-xs text-dimmed">Este hub é uma sugestão de implementação do Aigile. Cada time pode montar o seu. <a href="/guia" class="text-primary underline underline-offset-2">Como ele funciona e como instalar</a></p>
    </div>
  </div>
</template>

<script setup lang="ts">
// The project's own keys, for whoever administers it: the GitHub token the repository tools read
// with and the Anthropic key the project's chat uses. The server checks each one with the service,
// keeps it sealed and only ever sends back a hint of the last characters.
const props = defineProps<{ slug: string; hasRepositories: boolean }>();
type Name = 'github_token' | 'anthropic_api_key';
interface Info { enabled: boolean; set: Partial<Record<Name, { hint: string; updatedBy: string; updatedAt: string }>>; serverGithub: boolean }

const toast = useToast();
const { data, refresh } = await useFetch<Info>(() => `/api/projects/${props.slug}/integrations`, { default: () => ({ enabled: false, set: {}, serverGithub: false }) });

const ITEMS: { name: Name; title: string; icon: string; placeholder: string; text: string; how: string }[] = [
  {
    name: 'github_token', title: 'GitHub', icon: 'i-simple-icons-github', placeholder: 'github_pat_...',
    text: 'Token só de leitura com que o hub lê código, pull requests e checagens dos repositórios deste projeto.',
    how: 'No GitHub: Settings › Developer settings › Fine-grained tokens. Dê acesso só aos repositórios do projeto, com leitura de Contents, Pull requests e Checks.',
  },
  {
    name: 'anthropic_api_key', title: 'Claude (Anthropic)', icon: 'i-lucide-sparkles', placeholder: 'sk-ant-...',
    text: 'Chave da API com que o assistente do hub responde a todas as pessoas do projeto, aqui no navegador. O consumo é cobrado na conta da Anthropic dona da chave.',
    how: 'Em console.anthropic.com, em API Keys. Quem preferir pode usar a própria chave na página do assistente.',
  },
];

const values = reactive<Record<Name, string>>({ github_token: '', anthropic_api_key: '' });
const busy = ref<Name | null>(null);
const errors = reactive<Partial<Record<Name, string>>>({});

async function save(name: Name, value: string | null) {
  busy.value = name;
  errors[name] = '';
  try {
    await $fetch(`/api/projects/${props.slug}/integrations`, { method: 'PUT', body: { name, value } });
    values[name] = '';
    await refresh();
    toast.add({ title: value ? 'Chave salva no projeto' : 'Chave apagada do projeto', color: 'success', icon: 'i-lucide-check' });
  } catch (err: any) {
    errors[name] = err?.data?.statusMessage ?? 'Não foi possível salvar.';
  } finally {
    busy.value = null;
  }
}
async function remove(name: Name, title: string) {
  if (!confirm(`Apagar a chave de ${title} deste projeto? O hub deixa de usá-la na hora.`)) return;
  await save(name, null);
}
</script>

<template>
  <UCard :ui="{ body: 'p-0 sm:p-0' }">
    <template #header>
      <p class="font-medium text-highlighted">Integrações do projeto</p>
      <p class="text-sm text-muted">As chaves valem só para este projeto. Ficam cifradas no servidor (AES-256-GCM), presas a este projeto, e nunca voltam para o navegador: aqui aparece só o final delas.</p>
    </template>
    <UAlert v-if="!data.enabled" class="m-4" color="warning" variant="subtle" icon="i-lucide-lock" title="Este servidor não guarda chaves"
      description="Falta AIGILE_SECRET_KEY no ambiente do servidor. Quem instalou o hub precisa defini-la." />
    <ul v-else class="divide-y divide-default">
      <li v-for="item in ITEMS" :key="item.name" class="space-y-3 px-4 py-4 sm:px-6">
        <div class="flex items-start gap-3">
          <span class="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-elevated text-default"><UIcon :name="item.icon" class="size-4" /></span>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-highlighted">{{ item.title }}</p>
            <p class="text-sm text-muted">{{ item.text }}</p>
          </div>
        </div>
        <div v-if="data.set[item.name]" class="flex flex-wrap items-center gap-3 text-sm">
          <span class="inline-flex items-center gap-1.5"><UIcon name="i-lucide-check" class="size-4 text-success" /><code class="text-xs">{{ data.set[item.name]!.hint }}</code></span>
          <span class="text-xs text-dimmed">por {{ data.set[item.name]!.updatedBy }} em {{ formatDate(data.set[item.name]!.updatedAt) }}</span>
          <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-trash-2" label="Apagar" :loading="busy === item.name" @click="remove(item.name, item.title)" />
        </div>
        <form class="space-y-2" @submit.prevent="save(item.name, values[item.name])">
          <div class="flex flex-col gap-2 sm:flex-row">
            <UInput v-model="values[item.name]" type="password" autocomplete="off" :placeholder="data.set[item.name] ? 'Trocar por outra…' : item.placeholder" class="flex-1" :aria-label="`Chave de ${item.title}`" />
            <UButton type="submit" icon="i-lucide-lock" :label="data.set[item.name] ? 'Trocar' : 'Salvar com segurança'" :loading="busy === item.name" :disabled="!values[item.name].trim()" />
          </div>
          <p class="text-xs text-dimmed">{{ item.how }} O hub confere a chave antes de guardar.</p>
          <p v-if="item.name === 'github_token' && !data.set.github_token && hasRepositories" class="text-xs text-warning">
            {{ data.serverGithub ? 'Sem token próprio, o projeto usa o token do servidor.' : 'Sem token, o hub só lê repositórios públicos, com o limite baixo de consultas do GitHub.' }}
          </p>
          <UAlert v-if="errors[item.name]" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="errors[item.name]" />
        </form>
      </li>
    </ul>
  </UCard>
</template>

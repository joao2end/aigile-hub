<script setup lang="ts">
// The two ways to talk to the hub with AI when the chat has no model: the person's own assistant
// over MCP (Claude Code, Cursor, any MCP client), or this chat with their own Anthropic key, which
// the server keeps sealed and never sends back to the browser.
const emit = defineEmits<{ changed: [] }>();
const { me } = useMe();
const toast = useToast();
const { data: keyInfo, refresh } = await useFetch<{ enabled: boolean; hint: string | null }>('/api/account/anthropic-key', { default: () => ({ enabled: false, hint: null }) });

const origin = computed(() => (import.meta.client ? window.location.origin : ''));
const serverName = computed(() => `aigile-${me.value?.project?.slug ?? 'hub'}`);
const claudeCommand = computed(() => `claude mcp add --transport http ${serverName.value} ${origin.value}/mcp --header "Authorization: Bearer <seu token>"`);
const snippet = computed(() => JSON.stringify({ mcpServers: { [serverName.value]: { type: 'http', url: `${origin.value}/mcp`, headers: { Authorization: 'Bearer <seu token>' } } } }, null, 2));
const tab = ref('claude');
const tabs = [{ label: 'Claude Code', value: 'claude' }, { label: 'Cursor, Claude Desktop e outros', value: 'json' }];

const key = ref('');
const busy = ref(false);
const error = ref('');

async function copy(text: string) {
  await navigator.clipboard.writeText(text);
  toast.add({ title: 'Copiado', icon: 'i-lucide-copy', duration: 1500 });
}
async function save() {
  busy.value = true;
  error.value = '';
  try {
    await $fetch('/api/account/anthropic-key', { method: 'PUT', body: { key: key.value } });
    key.value = '';
    await refresh();
    toast.add({ title: 'Chave salva', description: 'O assistente já pode usar a sua chave.', color: 'success', icon: 'i-lucide-check' });
    emit('changed');
  } catch (err: any) {
    error.value = err?.data?.statusMessage ?? 'Não foi possível salvar a chave.';
  } finally {
    busy.value = false;
  }
}
async function remove() {
  busy.value = true;
  try {
    await $fetch('/api/account/anthropic-key', { method: 'DELETE' });
    await refresh();
    toast.add({ title: 'Chave apagada do hub', color: 'success', icon: 'i-lucide-check' });
    emit('changed');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
    <section class="surface p-5">
      <div class="flex items-start gap-3">
        <span class="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><UIcon name="i-lucide-plug" class="size-5" /></span>
        <div class="min-w-0">
          <h3 class="font-semibold text-highlighted">No seu assistente, pelo MCP</h3>
          <p class="mt-1 text-sm text-muted">Claude Code, Cursor, Claude Desktop, Codex ou qualquer cliente MCP falam com o hub em seu nome, com as mesmas ferramentas deste chat. O uso do modelo fica na sua assinatura ou conta.</p>
        </div>
      </div>
      <ol class="mt-4 space-y-3 text-sm text-default">
        <li><b>1.</b> Crie um token na página <ULink to="/tokens" class="text-primary underline underline-offset-2">Tokens de IA</ULink>. Ele aparece uma vez e vale para o projeto aberto.</li>
        <li>
          <b>2.</b> Ligue o assistente, trocando <code class="text-xs">&lt;seu token&gt;</code> pelo token criado:
          <UTabs v-model="tab" :items="tabs" :content="false" size="xs" class="mt-2" />
          <div class="relative mt-2">
            <pre class="overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-inverted/95 p-3 pr-12 text-xs leading-relaxed text-inverted">{{ tab === 'claude' ? claudeCommand : snippet }}</pre>
            <UButton class="absolute right-2 top-2" size="xs" color="neutral" variant="soft" icon="i-lucide-copy" aria-label="Copiar" @click="copy(tab === 'claude' ? claudeCommand : snippet)" />
          </div>
          <p class="mt-1.5 text-xs text-dimmed">{{ tab === 'claude' ? 'Rode na pasta do repositório do projeto.' : 'No Cursor, em .cursor/mcp.json; no Claude Desktop, em Configurações › Desenvolvedor; nos outros, na configuração de servidores MCP.' }}</p>
        </li>
        <li><b>3.</b> Peça "como está o time?" para conferir.</li>
      </ol>
    </section>

    <section class="surface p-5">
      <div class="flex items-start gap-3">
        <span class="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><UIcon name="i-lucide-key-round" class="size-5" /></span>
        <div class="min-w-0">
          <h3 class="font-semibold text-highlighted">Aqui no navegador, com uma chave da Anthropic</h3>
          <p class="mt-1 text-sm text-muted">
            <template v-if="me?.person?.manager">Para todo o time usar o chat, informe a chave do projeto em <ULink to="/projeto" class="text-primary underline underline-offset-2">Projeto › Integrações</ULink>. </template>
            <template v-else>Quem administra o projeto pode informar uma chave do projeto, que serve a todo o time. </template>
            Ou use a sua própria chave, abaixo: o consumo é cobrado na sua conta da Anthropic. A chave fica cifrada no servidor (AES-256-GCM), nunca volta para o navegador e só é aberta para chamar o modelo nas suas conversas. Você pode apagá-la a qualquer momento.</p>
        </div>
      </div>
      <p v-if="!keyInfo.enabled" class="mt-4 text-sm text-muted">Este hub não está configurado para guardar chaves pessoais.</p>
      <div v-else-if="keyInfo.hint" class="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <span class="inline-flex items-center gap-1.5 text-default"><UIcon name="i-lucide-check" class="size-4 text-success" />Chave salva: <code class="text-xs">{{ keyInfo.hint }}</code></span>
        <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-trash-2" label="Apagar a chave" :loading="busy" @click="remove" />
      </div>
      <form v-else class="mt-4 space-y-2" @submit.prevent="save">
        <div class="flex flex-col gap-2 sm:flex-row">
          <UInput v-model="key" type="password" autocomplete="off" placeholder="sk-ant-..." class="flex-1" aria-label="Chave da API da Anthropic" />
          <UButton type="submit" icon="i-lucide-lock" label="Salvar com segurança" :loading="busy" :disabled="!key.trim()" />
        </div>
        <p class="text-xs text-dimmed">Crie uma chave em console.anthropic.com, em API Keys. O hub confere a chave com a Anthropic antes de guardar.</p>
        <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" :description="error" />
      </form>
    </section>
  </div>
</template>

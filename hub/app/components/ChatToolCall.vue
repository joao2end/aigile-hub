<script setup lang="ts">
// One tool call of the agent: a quiet line when it only reads, a confirmation card when it wants
// to write to the hub.
const props = defineProps<{ tool: ToolPart }>();
const emit = defineEmits<{ decide: [allow: boolean] }>();

const NAMES: Record<string, string> = {
  status: 'Consultou o estado do laço', list_intents: 'Listou intenções', get_intent: 'Abriu uma intenção', timeline: 'Leu a linha do tempo',
  search: 'Buscou na memória do time', search_my_history: 'Buscou no histórico', team_digest: 'Leu o resumo dos check-ins', my_panel: 'Abriu o painel do cliente',
  client_brief: 'Preparou a pauta da Conversa', harness_review_data: 'Leu os dados da Revisão do harness', get_harness: 'Leu o harness', playbook: 'Leu um roteiro do framework',
  repositories: 'Listou repositórios', repo_activity: 'Leu a atividade do repositório', search_code: 'Buscou no código', read_file: 'Leu um arquivo', intent_code: 'Leu o código ligado à intenção',
  create_intent: 'Criar uma intenção', update_intent: 'Alterar uma intenção', set_status: 'Mudar o estado de uma intenção', approve: 'Aprovar a evidência', reorder_queue: 'Reordenar a fila',
  record_decision: 'Registrar uma decisão', open_question: 'Abrir uma dúvida', answer_question: 'Responder uma dúvida', answer: 'Registrar uma resposta', checkin: 'Registrar seu check-in',
  record_client_conversation: 'Registrar a Conversa com o cliente', record_harness_change: 'Registrar mudança no harness', update_harness: 'Alterar o harness',
  collect_evidence: 'Gravar a evidência do repositório', new_request: 'Registrar um pedido novo', confirm_request: 'Confirmar um pedido', accept_delivery: 'Aceitar a entrega', reject_delivery: 'Recusar a entrega',
};
const label = computed(() => NAMES[props.tool.name] ?? props.tool.name);
const args = computed(() => Object.entries(props.tool.args).filter(([, v]) => v !== undefined && v !== null && v !== ''));
const show = (v: unknown) => (typeof v === 'string' ? v : Array.isArray(v) && v.every((x) => typeof x === 'string') ? v.join('\n') : JSON.stringify(v, null, 2));
const icon = computed(() => ({ running: 'i-lucide-loader-circle', waiting: 'i-lucide-hand', ok: 'i-lucide-check', error: 'i-lucide-circle-x', denied: 'i-lucide-ban' })[props.tool.state]);
const stateText = computed(() => ({ running: 'executando', waiting: 'esperando você', ok: props.tool.needsApproval ? 'gravado' : 'feito', error: 'o hub recusou', denied: 'não autorizado' })[props.tool.state]);
</script>

<template>
  <!-- A write waiting for the person -->
  <div v-if="tool.state === 'waiting'" class="rounded-[var(--radius-card)] border border-warning/40 bg-warning/5 p-4" role="group" :aria-label="`Confirmação: ${label}`">
    <p class="flex items-center gap-2 text-sm font-medium text-highlighted"><UIcon name="i-lucide-shield-question" class="size-4 text-warning" />O assistente quer: {{ label }}</p>
    <p class="mt-1 text-xs text-muted">Nada é gravado até você permitir. A ação fica registrada com o seu nome.</p>
    <dl v-if="args.length" class="mt-3 space-y-2 rounded-md bg-default p-3 text-sm ring-1 ring-default">
      <div v-for="[k, v] in args" :key="k" class="grid gap-0.5 sm:grid-cols-[9rem_1fr] sm:gap-3">
        <dt class="font-mono text-xs text-muted sm:pt-0.5">{{ k }}</dt>
        <dd class="min-w-0 whitespace-pre-wrap break-words text-default">{{ show(v) }}</dd>
      </div>
    </dl>
    <div class="mt-3 flex gap-2">
      <UButton icon="i-lucide-check" label="Permitir" @click="emit('decide', true)" />
      <UButton icon="i-lucide-x" label="Recusar" color="neutral" variant="outline" @click="emit('decide', false)" />
    </div>
  </div>

  <!-- Everything else: one line, details on demand -->
  <details v-else class="group rounded-md text-sm">
    <summary class="flex cursor-pointer list-none items-center gap-2 rounded-md px-2 py-1.5 text-muted transition-colors duration-150 hover:bg-elevated/60 focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
      <UIcon :name="icon" class="size-4 shrink-0" :class="{ 'animate-spin text-primary': tool.state === 'running', 'text-success': tool.state === 'ok', 'text-error': tool.state === 'error', 'text-dimmed': tool.state === 'denied' }" />
      <span class="min-w-0 truncate" :class="tool.needsApproval ? 'text-default' : ''">{{ label }}</span>
      <span class="shrink-0 text-xs text-dimmed">· {{ stateText }}</span>
      <UIcon name="i-lucide-chevron-right" class="ml-auto size-3.5 shrink-0 text-dimmed transition-transform duration-150 group-open:rotate-90" />
    </summary>
    <div class="ml-6 mt-1 space-y-2 border-l border-default pb-1 pl-3">
      <p class="font-mono text-xs text-dimmed">{{ tool.name }}</p>
      <pre v-if="args.length" class="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-elevated p-2 font-mono text-xs">{{ JSON.stringify(tool.args, null, 2) }}</pre>
      <pre v-if="tool.result" class="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-elevated/60 p-2 text-xs" :class="tool.state === 'error' ? 'text-error' : 'text-toned'">{{ tool.result }}</pre>
    </div>
  </details>
</template>

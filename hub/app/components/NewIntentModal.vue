<script setup lang="ts">
const props = defineProps<{ clients: string[] }>();
const emit = defineEmits<{ created: [] }>();
const open = defineModel<boolean>('open', { default: false });
const { call, busy } = useCall();

const blank = () => ({ title: '', requested_by: props.clients[0] ?? '', problem: '', examples: [] as string[], out_of_scope: [] as string[], risk: 'low', ui: '' });
const form = reactive(blank());
const UI_OPTIONS = [{ label: 'Sim', value: 'yes' }, { label: 'Não', value: 'no' }];
const RISKS = [{ label: 'Baixo', value: 'low' }, { label: 'Médio', value: 'medium' }, { label: 'Alto (dinheiro, dados pessoais, permissão, migração)', value: 'high' }];

async function submit() {
  const r = await call('create_intent', { ...form, ui: form.ui || undefined });
  if (r.ok) {
    Object.assign(form, blank());
    open.value = false;
    emit('created');
  }
}
</script>

<template>
  <UModal v-model:open="open" title="Nova intenção" description="Fica em rascunho, em &quot;A ordenar&quot; na fila. Para ficar pronta precisa de pelo menos dois exemplos de aceite e nenhuma dúvida aberta." :ui="{ content: 'sm:max-w-2xl' }">
    <template #body>
      <form id="new-intent" class="space-y-4" @submit.prevent="submit">
        <UFormField label="Título" required>
          <UInput v-model="form.title" placeholder="Cancelar pedido pelo app" class="w-full" />
        </UFormField>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Quem pediu" required help="Para aceitar pelo canal dele, use o nome cadastrado do cliente.">
            <UInputMenu v-model="form.requested_by" :items="clients" create-item placeholder="Nome" class="w-full" @create="(v: string) => (form.requested_by = v)" />
          </UFormField>
          <UFormField label="Risco">
            <USelect v-model="form.risk" :items="RISKS" class="w-full" />
          </UFormField>
        </div>
        <UFormField label="Mexe na interface?" help="Se sim, só fica pronta com uma spec de interface: o link do frame do Figma ou do protótipo, anexado na página da intenção.">
          <USelect v-model="form.ui" :items="UI_OPTIONS" placeholder="Não informado" class="w-full" />
        </UFormField>
        <UFormField label="Problema" required help="Quem precisa, por quê, e o que acontece se não for feito.">
          <UTextarea v-model="form.problem" :rows="3" autoresize class="w-full" />
        </UFormField>
        <UFormField label="Exemplos de aceite" required help="Um por linha: Dado ..., quando ..., então ... — com valores reais e um caso de erro.">
          <ListInput v-model="form.examples" :rows="4" placeholder="Dado um pedido pago de R$ 80,50, quando o cliente cancela em até 7 dias, então recebe R$ 80,50 de volta" />
        </UFormField>
        <UFormField label="Fora do escopo" help="Um por linha.">
          <ListInput v-model="form.out_of_scope" :rows="2" />
        </UFormField>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Cancelar" color="neutral" variant="ghost" @click="open = false" />
        <UButton type="submit" form="new-intent" label="Criar rascunho" icon="i-lucide-plus" :loading="busy" />
      </div>
    </template>
  </UModal>
</template>

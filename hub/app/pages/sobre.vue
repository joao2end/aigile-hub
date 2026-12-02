<script setup lang="ts">
// What Aigile is, in plain words: the page a new person reads first.
const { me } = useMe();
const { start } = useHubTour();
const isClient = computed(() => me.value?.person?.role === 'client');

const ideas = [
  { icon: 'i-lucide-lightbulb', title: 'Intenção antes do código', text: 'O agente constrói o que está escrito. Por isso o trabalho começa por um texto curto com exemplos concretos do que deve acontecer, confirmado por quem pediu.' },
  { icon: 'i-lucide-flask-conical', title: 'Evidência antes da confiança', text: '"O agente disse que funciona" não vale. Vale o teste que falhou antes e passa agora, conferido por outro agente e lido por uma pessoa. Quanto maior o risco, mais a pessoa lê.' },
  { icon: 'i-lucide-layers-2', title: 'Lotes pequenos, com limite na verificação', text: 'Gerar é rápido e verificar é lento. O time só puxa item novo quando não há nada esperando verificação.' },
  { icon: 'i-lucide-wrench', title: 'Harness que aprende', text: 'Quando uma falha se repete, o time muda o que cerca os agentes (uma regra, um teste, uma linha de contexto) e confere pelo número se funcionou.' },
  { icon: 'i-lucide-messages-square', title: 'A IA como meio e memória', text: 'Em vez de quadro e reunião de status, o time fala com o hub pela IA. A IA guarda, consulta e avisa, sempre citando a fonte. Quem decide são as pessoas.' },
];

const loop = [
  { title: 'Intenção', who: 'Pessoa + IA', text: 'Problema, de dois a seis exemplos de aceite, o que fica fora e o risco. Fica pronta quando não há dúvida aberta e quem pediu confirmou.' },
  { title: 'Construção', who: 'Agente dirigido por uma pessoa', text: 'Testes primeiro, depois o mínimo para passar. A pessoa lê e assina o commit. O código vai para um ramo com o id da intenção.' },
  { title: 'Evidência', who: 'Outro agente + outra pessoa', text: 'Um agente que não construiu confere a mudança contra a intenção. Outra pessoa aprova, lendo mais quanto maior o risco.' },
  { title: 'Aceite', who: 'Quem pediu', text: 'O item aprovado aparece no canal do cliente. Ele aceita ou recusa. Uma recusa volta para a construção com os exemplos corrigidos.' },
];

const roles = [
  { icon: 'i-lucide-list-ordered', title: 'Dono da intenção', text: 'Mantém a fila em ordem de valor, confirma cada intenção com o cliente e faz a triagem do que chega pelo canal dele.' },
  { icon: 'i-lucide-hammer', title: 'Construtores', text: 'Dirigem os agentes e respondem por tudo o que eles produzem em seu nome. Verificam o trabalho uns dos outros.' },
  { icon: 'i-lucide-shield-check', title: 'Guardião do harness', text: 'Uma tarefa que roda no time. Mantém o harness curto e atual e conduz a revisão semanal. Não distribui trabalho.' },
  { icon: 'i-lucide-user', title: 'Cliente', text: 'Não é papel do time, mas tem um canal próprio no hub: responde dúvidas, confirma exemplos, aceita ou recusa entregas e faz pedidos.' },
];

const rites = [
  { when: 'Todo dia · 5 min', title: 'Check-in com a IA', text: 'Cada pessoa, sozinha, diz o que fez, o que vai fazer e o que trava. Recebe o que mudou para ela.' },
  { when: 'Semanal · 30 min', title: 'Conversa com o cliente', text: 'O Dono da intenção e o cliente olham o que não se resolveu pelo canal.' },
  { when: 'Semanal · 30 min', title: 'Revisão do harness', text: 'O time escolhe uma falha que se repetiu e muda o harness para ela não voltar.' },
];

const missing = ['Sprint ou ciclo fixo', 'Planejamento de ciclo', 'Reunião diária', 'Story points e velocidade', 'Quadro arrastado à mão', 'Ata e relatório de status'];
</script>

<template>
  <UDashboardPanel id="sobre">
    <template #header>
      <UDashboardNavbar title="O que é o Aigile">
        <template #leading><UDashboardSidebarCollapse /></template>
        <template #right>
          <UButton icon="i-lucide-map" label="Fazer o tour" color="neutral" variant="outline" @click="start()" />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="mx-auto max-w-4xl space-y-12 pb-8">
        <!-- Lead -->
        <section class="space-y-4">
          <p class="text-xs font-medium uppercase tracking-wider text-primary">Um jeito de trabalhar com agentes de IA</p>
          <h1 class="text-3xl font-semibold tracking-tight text-highlighted sm:text-4xl">Escrever código ficou barato. Dizer o que se quer e conferir o resultado, não.</h1>
          <p class="max-w-3xl text-base leading-relaxed text-muted">
            O Aigile parte dos doze princípios do Manifesto Ágil, mas não da forma do Scrum. Com agentes que escrevem em minutos o que levava dias,
            o que continua caro depende de gente: <strong class="text-highlighted">a intenção</strong> (dizer com clareza o que se quer) e
            <strong class="text-highlighted">a verificação</strong> (conferir se o que foi feito está certo). O framework organiza o trabalho em volta disso.
          </p>
          <div v-if="isClient" class="flex items-start gap-3 rounded-[var(--radius-card)] bg-primary/8 p-4 text-sm">
            <UIcon name="i-lucide-hand-heart" class="mt-0.5 size-5 shrink-0 text-primary" />
            <p class="text-default">
              <strong class="text-highlighted">O seu papel:</strong> você não precisa esperar reunião. Pela sua área no hub, ou conversando com o assistente,
              você responde às dúvidas do time, confirma os exemplos de aceite, aceita ou recusa cada entrega e faz pedidos novos.
            </p>
          </div>
        </section>

        <!-- Five ideas -->
        <section aria-labelledby="ideias">
          <h2 id="ideias" class="text-lg font-semibold text-highlighted">As cinco ideias</h2>
          <ol class="mt-4 grid gap-x-8 gap-y-6 sm:grid-cols-2">
            <li v-for="(i, n) in ideas" :key="i.title" class="flex gap-3">
              <span class="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-elevated text-primary"><UIcon :name="i.icon" class="size-[18px]" /></span>
              <div class="min-w-0">
                <h3 class="font-medium text-highlighted"><span class="num text-dimmed">{{ n + 1 }}.</span> {{ i.title }}</h3>
                <p class="mt-1 text-sm leading-relaxed text-muted">{{ i.text }}</p>
              </div>
            </li>
          </ol>
        </section>

        <!-- The loop -->
        <section aria-labelledby="laco" class="surface p-6">
          <h2 id="laco" class="text-lg font-semibold text-highlighted">O laço de intenção</h2>
          <p class="mt-1 text-sm text-muted">Não há ciclo. Cada item passa por quatro passos, de algumas horas a dois dias, sem reunião para nenhum deles.</p>
          <ol class="mt-5 grid gap-x-4 gap-y-6 md:grid-cols-4">
            <li v-for="(s, n) in loop" :key="s.title" class="relative min-w-0">
              <span v-if="n < loop.length - 1" class="absolute left-9 right-[-1rem] top-3.5 hidden h-px bg-(--ui-border-accented) md:block" aria-hidden="true" />
              <span class="num relative inline-flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-inverted ring-4 ring-(--ui-bg)">{{ n + 1 }}</span>
              <h3 class="mt-2 font-semibold text-highlighted">{{ s.title }}</h3>
              <p class="text-xs font-medium text-primary">{{ s.who }}</p>
              <p class="mt-1.5 text-sm leading-relaxed text-muted">{{ s.text }}</p>
            </li>
          </ol>
          <p class="mt-5 flex items-start gap-1.5 text-xs text-dimmed">
            <UIcon name="i-lucide-info" class="mt-px size-3.5 shrink-0" />
            Regra central: terminar antes de começar. Quem fica livre verifica o que está esperando antes de puxar a próxima intenção pronta.
          </p>
        </section>

        <!-- Roles -->
        <section aria-labelledby="papeis">
          <h2 id="papeis" class="text-lg font-semibold text-highlighted">Quem faz o quê</h2>
          <dl class="mt-4 divide-y divide-default">
            <div v-for="r in roles" :key="r.title" class="flex gap-3 py-3">
              <UIcon :name="r.icon" class="mt-0.5 size-5 shrink-0 text-primary" />
              <div><dt class="font-medium text-highlighted">{{ r.title }}</dt><dd class="text-sm text-muted">{{ r.text }}</dd></div>
            </div>
          </dl>
          <p class="mt-3 text-sm text-muted">
            <strong class="text-highlighted">E a IA?</strong> Não é um papel. Um agente não pode ser responsável por uma mudança nem aprovador:
            é uma ferramenta que uma pessoa dirige. E o framework não escolhe qual IA. Qualquer assistente que fale MCP conecta ao hub.
          </p>
        </section>

        <!-- Rites + what does not exist -->
        <section class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div aria-labelledby="ritos-t">
            <h2 id="ritos-t" class="text-lg font-semibold text-highlighted">Um check-in e dois encontros</h2>
            <ul class="mt-4 space-y-3">
              <li v-for="r in rites" :key="r.title" class="surface p-4">
                <p class="num text-xs text-muted">{{ r.when }}</p>
                <h3 class="font-medium text-highlighted">{{ r.title }}</h3>
                <p class="mt-0.5 text-sm text-muted">{{ r.text }}</p>
              </li>
            </ul>
            <p class="mt-4 text-sm text-muted">Fora dos ritos, as pessoas continuam conversando quando precisam. Uma reunião avulsa, presencial ou online, é registrada <NuxtLink v-if="!isClient" to="/reunioes" class="text-primary hover:underline">em Reuniões</NuxtLink><template v-else>no hub</template> com o que foi discutido e o que saiu dela (decisões, dúvidas, pendências e intenções), para não ficar só na memória de quem estava.</p>
          </div>
          <div aria-labelledby="nao-existe" class="rounded-[var(--radius-card)] bg-elevated/50 p-5">
            <h2 id="nao-existe" class="font-semibold text-highlighted">O que não existe</h2>
            <ul class="mt-3 space-y-2 text-sm text-muted">
              <li v-for="m in missing" :key="m" class="flex items-center gap-2"><UIcon name="i-lucide-x" class="size-4 shrink-0 text-dimmed" />{{ m }}</li>
            </ul>
            <p class="mt-4 text-xs text-muted">O progresso se mede em itens aceitos pelo cliente. A previsão é uma faixa tirada das semanas reais.</p>
          </div>
        </section>

        <!-- The hub -->
        <section aria-labelledby="hub-t" class="border-t border-default pt-8">
          <h2 id="hub-t" class="text-lg font-semibold text-highlighted">E este hub?</h2>
          <p class="mt-2 max-w-3xl text-sm leading-relaxed text-muted">
            Tudo fica em um só lugar: intenções, fila, decisões, dúvidas, check-ins e harness. O código continua no GitHub; o hub só o lê, ligando
            cada ramo e pull request à intenção pelo id (por exemplo, <code class="rounded bg-elevated px-1 font-mono text-xs">I-007</code>).
            Esta interface é uma forma de ver e agir; a mesma coisa pode ser feita conversando com um assistente de IA. Toda decisão fica com autor, motivo e data.
          </p>
          <div class="mt-5 flex flex-wrap gap-2">
            <UButton icon="i-lucide-map" label="Fazer o tour pelo hub" @click="start()" />
            <UButton :to="isClient ? '/cliente' : '/'" icon="i-lucide-arrow-right" :label="isClient ? 'Ir para meus pedidos' : 'Ir para o quadro'" color="neutral" variant="outline" />
          </div>
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>

// Guided tour for new people: a welcome on first visit, then one step per hub area.

export interface TourStep {
  to: string;
  /** CSS selector of what to highlight on that page; the sidebar link is used when absent. */
  target?: string;
  icon: string;
  title: string;
  text: string;
}

const TEAM_STEPS: TourStep[] = [
  { to: '/', target: '[aria-labelledby="para-voce"]', icon: 'i-lucide-bell-dot', title: 'Comece pelo que depende de você', text: 'Verificações que esperam você, o que você está construindo e as dúvidas endereçadas a você. Se estiver vazio, pegue a próxima intenção pronta.' },
  { to: '/', target: '[aria-labelledby="laco-titulo"]', icon: 'i-lucide-kanban', title: 'O laço de intenção', text: 'Cada pedido anda por quatro passos: Intenção, Construção, Evidência e Aceite. Ninguém arrasta cartões: o passo muda quando alguém registra o que fez. Use "Nova intenção" para começar um item.' },
  { to: '/assistente', icon: 'i-lucide-messages-square', title: 'Converse com o hub', text: 'O jeito principal de trabalhar. Pergunte "o que depende de mim?" ou peça para registrar uma decisão. Consultas rodam na hora; antes de gravar, o assistente pede sua permissão.' },
  { to: '/ritos', icon: 'i-lucide-calendar-check', title: 'Check-in e Conversa', text: 'Todo dia, cinco minutos de check-in seu com a IA: o que fez, o que vai fazer, o que trava. Uma vez por semana, a Conversa com o cliente.' },
  { to: '/reunioes', icon: 'i-lucide-users', title: 'Reuniões fora dos ritos', text: 'Conversou sobre o projeto fora do check-in e da Conversa? Registre aqui, com a transcrição se houver. O assistente propõe as decisões, dúvidas, pendências e intenções, e você confirma antes de gravar.' },
  { to: '/fluxo', icon: 'i-lucide-chart-line', title: 'Fluxo e previsão', text: 'Itens aceitos por semana e quanto tempo cada um leva. A previsão é uma faixa tirada das semanas reais, sem story points.' },
  { to: '/historico', icon: 'i-lucide-history', title: 'A memória do time', text: 'Decisões, dúvidas, respostas, aprovações e check-ins, com autor e data. Nada é apagado: é daqui que a IA tira as fontes das respostas.' },
  { to: '/agir', icon: 'i-lucide-square-terminal', title: 'As ferramentas, à mão', text: 'As mesmas ferramentas que o assistente chama, com as mesmas regras. Útil para entender o que a IA faz por você.' },
  { to: '/tokens', icon: 'i-lucide-key-round', title: 'Use seu próprio assistente', text: 'Crie um token para ligar Claude Code, Cursor, Codex ou qualquer cliente MCP ao hub em seu nome.' },
  { to: '/sobre', icon: 'i-lucide-book-open', title: 'Quer entender o porquê?', text: 'Esta página explica o Aigile: as cinco ideias, o laço, os papéis e o que deixou de existir. Você pode refazer o tour pelo menu do seu nome.' },
];

const CLIENT_STEPS: TourStep[] = [
  { to: '/cliente', icon: 'i-lucide-inbox', title: 'Seus pedidos', text: 'Aqui você aceita ou recusa entregas, confirma os exemplos de aceite e responde às dúvidas do time, sem esperar a próxima reunião.' },
  { to: '/cliente', target: '[data-tour="novo-pedido"]', icon: 'i-lucide-plus', title: 'Faça um pedido', text: 'Descreva o problema em linguagem de negócio. O time transforma em uma intenção e pode voltar com perguntas.' },
  { to: '/assistente', icon: 'i-lucide-messages-square', title: 'Ou converse', text: 'Tudo o que dá para fazer na sua área também dá conversando com o assistente: "o que está esperando por mim?".' },
  { to: '/tokens', icon: 'i-lucide-key-round', title: 'Seu próprio assistente', text: 'Se preferir, ligue um assistente de IA que você já usa ao seu canal com um token.' },
  { to: '/sobre', icon: 'i-lucide-book-open', title: 'Como o time trabalha', text: 'Esta página explica o Aigile e qual é o seu papel nele. Você pode refazer o tour pelo menu do seu nome.' },
];

const storageKey = (name?: string) => `aigile-tour-done:${(name ?? '').toLowerCase()}`;

export function useHubTour() {
  const { me } = useMe();
  const router = useRouter();
  const active = useState('tour-active', () => false);
  const step = useState('tour-step', () => 0);
  const welcome = useState('tour-welcome', () => false);

  const steps = computed(() => (me.value?.person?.role === 'client' ? CLIENT_STEPS : TEAM_STEPS));
  const current = computed(() => steps.value[step.value]);

  function seen() {
    try { return localStorage.getItem(storageKey(me.value?.person?.name)) === '1'; } catch { return false; }
  }
  function markSeen() {
    try { localStorage.setItem(storageKey(me.value?.person?.name), '1'); } catch { /* private mode: ask again next time */ }
  }

  async function go(n: number) {
    step.value = Math.max(0, Math.min(n, steps.value.length - 1));
    const s = steps.value[step.value]!;
    if (router.currentRoute.value.path !== s.to) await navigateTo(s.to);
  }
  async function start() {
    welcome.value = false;
    active.value = true;
    await go(0);
  }
  function stop() {
    active.value = false;
    welcome.value = false;
    markSeen();
  }

  return { active, step, steps, current, welcome, seen, start, stop, go };
}

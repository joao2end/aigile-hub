# Kit do Aigile

Ferramentas do framework Aigile. A IA é o meio pelo qual o time trabalha, se comunica, guarda o
que decidiu e fala com o cliente.

**Este hub é uma sugestão de implementação.** Cada empresa ou time pode implementar o hub como
quiser (outra linguagem, um banco de dados, uma ferramenta que já usa). O framework pede só as
cinco condições do capítulo 10 do livro: um lugar só, consultável pela IA, legível sem a IA, que
cobra as regras e reconhece a identidade de cada pessoa. O kit cumpre as cinco e serve para
estudar o framework antes de montar a versão da empresa.

Para um time usar no dia a dia, há uma segunda sugestão em `../hub/`: o mesmo conjunto de
ferramentas e regras (importado deste kit, sem cópia), com Postgres, auditoria, contas com senha
ou Google, vários projetos no mesmo hub, webhooks do GitHub, uma interface web completa que se
atualiza em tempo real e instalação com Docker. Veja `../hub/README.md`.

**O framework não depende de um assistente de IA.** Tudo o que é do Aigile fica no hub: as
ferramentas, as regras, a memória e os roteiros dos procedimentos. O hub fala MCP, um protocolo
aberto, e qualquer assistente que fale MCP se liga a ele com um endereço e o acesso da pessoa.

O kit tem três partes, que vivem em lugares diferentes:

| Pasta | O que é | Onde fica em uso |
|---|---|---|
| `hub/` | O **hub**: um serviço próprio, com os servidores MCP, os roteiros e os dados do time | Em uma máquina ou serviço do time, **fora** dos repositórios de código |
| `connect/` | O arquivo que guarda o endereço do hub, no formato de cada assistente | Na máquina ou no repositório de quem usa aquele assistente |
| `repo/` | `AGENTS.md` (as regras do time, para qualquer assistente) e o modelo de commit | Em **cada repositório** de código, no GitHub |

Os repositórios existem fora do hub. O hub se conecta a eles pelo GitHub para ter contexto
(arquivos, commits, pull requests, checagens, revisões) e nunca escreve neles.

O framework está descrito no livro do Aigile, publicado em https://aigile.2-end.online.

> Status: o hub e os scripts têm 27 testes automatizados (`pnpm test`): um laço completo, o
> canal do cliente, a identidade de quem fala, o protocolo MCP por stdio e por HTTP, o painel de
> estudo, os roteiros, as reuniões fora dos ritos
> e a leitura do GitHub (com respostas simuladas). Fora dos testes, foram conferidos uma vez: a
> leitura do GitHub em um repositório público, sem token; o hub usado pelo cliente MCP de
> referência (a biblioteca oficial `@modelcontextprotocol/sdk`, que não é de nenhum assistente),
> por HTTP e por stdio; e um assistente de verdade (Claude Code) criando uma intenção, lendo a
> visão do time e listando os roteiros pelo endereço único. Em 30/11/2026, o Claude Code também
> atuou como cliente (painel, aceite, recusa de item alheio) e como time (check-in pelo roteiro).
> O roteiro `hub/tools/mcp-tour.mjs` leva um pedido pelo laço inteiro pelo MCP, com 9 recusas
> esperadas (teste `test/mcp-tour.test.mjs`). Ainda não foram feitos: a leitura de
> um repositório privado com token, o teste com outros assistentes, o uso por um time ou por um
> cliente, e a execução dos roteiros de construção e de verificação em um projeto. O roteiro
> `meeting` ainda não foi seguido por um assistente com uma transcrição de verdade: os testes
> cobrem as ferramentas e as recusas, não a qualidade do que um modelo extrai.

## Como as peças se ligam

```
time ──► qualquer assistente ──┐                         ┌──► ferramentas do time + roteiros
         que fale MCP          ├──► hub: <endereço>/mcp ─┤
cliente ─► o assistente dele ──┘    (um acesso por       └──► ferramentas do canal do cliente
                                     pessoa)
                                      │
                                      └── lê ──► GitHub (os repositórios de código)
```

O endereço é o mesmo para todos. O que cada pessoa vê depende do papel do acesso dela.

## Pôr o hub no ar

Requer Node 20 ou mais novo (testado no 22). Não há dependências a instalar.

1. Copie a pasta `hub/` para onde o hub vai rodar.
2. Copie `hub.config.example.json` para `hub.config.json` e preencha:

   ```json
   {
     "name": "Loja de tarefas",
     "repositories": [{ "id": "app", "github": "acme/loja", "branch": "main" }],
     "people": [
       { "name": "Aline", "role": "team" },
       { "name": "Marta", "role": "client" }
     ]
   }
   ```

   `role` é `team` (alcança `work`, `memory`, `rituals` e `repo`) ou `client` (alcança só
   `client`). Use, para o cliente, o mesmo nome que o time escreve em "pedido por".
3. Dê ao hub um acesso **de leitura** ao GitHub, na variável `GITHUB_TOKEN`: um token de acesso
   refinado (ou de um GitHub App) com leitura de conteúdo, pull requests, checagens e metadados
   dos repositórios cadastrados. O hub não precisa de permissão de escrita.
4. Confira a configuração e o acesso aos repositórios:

   ```bash
   node hub/server.mjs check
   ```

5. Crie o acesso de cada pessoa. O token aparece uma vez; o hub guarda só o resumo criptográfico
   dele em `hub.config.json`:

   ```bash
   node hub/server.mjs token Aline
   ```

6. Inicie o hub:

   ```bash
   node hub/server.mjs http --port 8787
   ```

   Ele atende em `http://127.0.0.1:8787/mcp`. Para o time e o cliente alcançarem o
   hub de fora da máquina, ponha-o atrás de um proxy com HTTPS e inicie com `--host 0.0.0.0`.
   Sem HTTPS, os tokens trafegam em texto puro.

Variáveis de ambiente do hub:

| Variável | Para quê |
|---|---|
| `GITHUB_TOKEN` | Acesso de leitura aos repositórios |
| `AIGILE_DIR` | Pasta de dados (padrão: `hub/data`) |
| `AIGILE_CONFIG` | Arquivo de configuração (padrão: `hub/hub.config.json`) |
| `AIGILE_PLAYBOOKS` | Pasta dos roteiros (padrão: `hub/playbooks`) |
| `AIGILE_ALLOWED_ORIGINS` | Origens de navegador aceitas, separadas por vírgula (padrão: nenhuma) |
| `AIGILE_PERSON` | Quem está falando, no modo stdio |

Faça cópia de segurança da pasta de dados: ela é o hub.

## Ligar um assistente ao hub

O assistente precisa de duas coisas: o endereço `<hub>/mcp` e o token da pessoa, enviado no
cabeçalho `Authorization: Bearer <token>`. O transporte é o HTTP do MCP (Streamable HTTP), com
resposta em JSON. Os arquivos de `connect/` não guardam segredo: leem o token do ambiente.

| Variável | Valor |
|---|---|
| `AIGILE_HUB_URL` | O endereço do hub, por exemplo `https://hub.exemplo.com` |
| `AIGILE_TOKEN` | O token da pessoa |

| Assistente | Como ligar | Conferido |
|---|---|---|
| Claude Code | Copie `connect/claude-code/.mcp.json` para a raiz do repositório. | Sim, em um teste curto |
| VS Code (Copilot) | O mesmo arquivo `.mcp.json` na raiz do repositório, segundo a documentação. | Não |
| Cursor | Copie `connect/cursor/.cursor/mcp.json` para o repositório (ou para `~/.cursor/mcp.json`). | Não |
| Codex CLI | Acrescente `connect/codex/config.toml` a `~/.codex/config.toml`, com o endereço do seu hub. | Não |
| Gemini CLI | `gemini mcp add --transport http --header "Authorization: Bearer <token>" aigile <hub>/mcp` | Não |
| Outro | Cadastre um servidor MCP por HTTP com o endereço e o cabeçalho acima. | Não |

Os formatos de Cursor, VS Code, Codex e Gemini vêm da documentação de cada um, lida em novembro
de 2026. Só o do Claude Code foi executado. Depois de ligar, peça "status do time" para conferir.

Aplicativos de conversa que só aceitam servidores com login por OAuth não se ligam ao hub
hoje: ele autentica por token no cabeçalho.

## O que vai em cada repositório

Copie `repo/AGENTS.md` para a raiz do repositório. É uma página, lida por qualquer assistente
que abra o repositório: as regras do time, a convenção do id e o aviso de que os procedimentos
estão no hub. Se o seu assistente lê outro arquivo de contexto, aponte-o para o `AGENTS.md`.
`repo/commit-template.txt` traz os trailers do Registro de IA.

Combine a convenção que liga o código à intenção: **o id da intenção no nome do ramo e no
título do pull request** (`i-007-cancelar-pedido`).

## Ligar o cliente

O cliente usa um assistente de IA capaz de se conectar a um servidor MCP pela rede com um
cabeçalho de autorização. Ele recebe o mesmo endereço, `<hub>/mcp`, e o token dele. Com o token
de cliente, o hub mostra só as sete ferramentas do canal.

Este caminho ainda não foi testado com uma pessoa de negócio.

## Painel de estudo e demonstração

Para entender a dinâmica do Aigile sem montar nada:

```bash
node hub/server.mjs demo
```

Sobe, em `http://127.0.0.1:8788/painel`, um hub com uma semana simulada de um time (cópia de
`hub/demo/seed/`, gerada a partir da semana simulada do livro) e o painel. Escolha uma pessoa no
topo, do time ou o cliente, e use as abas:

| Aba | O que mostra |
|---|---|
| Laço | Cada item no laço Intenção → Construção → Evidência → Aceite, com quem pediu, responsável, aprovação, risco, recusas e dúvidas abertas |
| Linha do tempo | Todos os registros do hub, por dia, com filtro por tipo e por pessoa e a fonte de cada um |
| Ritos | Check-ins do dia, Conversas com o cliente, mudanças no harness e o `harness.md` |
| Fluxo | Itens aceitos, em andamento, esperando verificação, tempo do pedido ao aceite e uso do canal |
| Agir | As ferramentas do hub para a pessoa escolhida, com formulário gerado do esquema de cada uma. As recusas do hub aparecem como aparecem para um assistente |

"Próximo dia útil" leva o relógio do hub às 9h do dia seguinte. A demonstração só escuta nesta
máquina e cria acessos descartáveis a cada início; os dados ficam em uma pasta temporária.

O painel também é servido pelo hub de verdade (`node hub/server.mjs http`) em `/painel`; aí ele
pede o acesso de uma pessoa do time. **O painel não faz parte do framework:** no Aigile ninguém
atualiza quadro, as pessoas perguntam à IA. Ele só lê o hub, e para agir chama as mesmas
ferramentas MCP de um assistente, com o acesso da pessoa.

## Rodar tudo em uma máquina só (para experimentar)

Sem rede e sem tokens, o hub também fala por stdio, o outro transporte do MCP:

```bash
node hub/server.mjs stdio
```

Neste modo o hub não sabe quem está falando, a não ser que `AIGILE_PERSON` esteja definida.

## Os roteiros

Um roteiro é o texto de um procedimento do framework: o que o assistente pergunta, que
ferramentas chama e o que ele não pode fazer. Os roteiros ficam em `hub/playbooks/`, um arquivo
por roteiro, e o hub os entrega de duas maneiras:

- como **prompts do MCP**: o assistente que mostra prompts lista cada um como um comando
  (`aigile-checkin`, `aigile-build`...). O nome exato do comando varia com o assistente;
- pela ferramenta **`playbook`**: sem `name`, lista os roteiros; com `name`, devolve o texto.
  Serve a todo assistente, porque todos chamam ferramentas. As instruções do hub mandam o
  assistente buscar o roteiro antes de conduzir um procedimento.

| Roteiro | Para quê |
|---|---|
| `status` | A visão do trabalho e as perguntas sobre o histórico |
| `checkin` | O check-in diário da pessoa |
| `intent` | Transformar um pedido em intenção |
| `build` | Construir uma intenção, do ramo ao pull request |
| `verify` | Verificar uma mudança e registrar a aprovação humana |
| `client` | Preparar e registrar a Conversa com o cliente |
| `harness` | Preparar e registrar a Revisão do harness |
| `meeting` | Registrar uma reunião fora dos ritos e o que saiu dela, a partir da transcrição ou do relato |
| `builder` | Papel de agente: quem constrói |
| `verifier` | Papel de agente: quem verifica |

Para mudar um procedimento, edite o arquivo do roteiro e reinicie o hub. A mudança vale para
todo o time, seja qual for o assistente de cada um. O cabeçalho de cada arquivo tem `name`,
`description`, `argument` (o que o roteiro recebe) e `roles`; no texto, `{{input}}` é o que a
pessoa informou.

Os roteiros `build`, `verify`, `builder` e `verifier` pedem um assistente que leia e altere o
código e rode comandos. Se ele delega trabalho a agentes separados, a construção e a
verificação vão para um agente cada. Se não delega, a regra é: **a verificação por IA é feita
em uma conversa que não construiu a mudança.**

## Como o time usa

Ninguém edita o hub à mão nem olha um quadro. Cada pessoa conversa com o assistente, e o hub
sabe quem ela é pelo token.

| Quero | Peço | Roteiro ou ferramenta |
|---|---|---|
| Saber o que está acontecendo | "como está o time?" | roteiro `status` |
| Saber o que depende de mim | "o que depende de mim?" | roteiro `status` |
| Começar o dia | "quero fazer meu check-in" | roteiro `checkin` |
| Saber por que algo foi decidido | "por que o prazo conta da entrega?" | `search` |
| Registrar uma decisão | "decidimos X porque Y" | `record_decision` |
| Perguntar algo ao cliente | "abre uma dúvida para o cliente" | `open_question` |
| Transformar um pedido em item | "vira intenção: <pedido>" | roteiro `intent` |
| Construir um item | "constrói a I-007" | roteiros `build` e `builder` |
| Saber em que pé está o código de um item | "como está o código de I-007?" | `intent_code` |
| Ver o que entrou no código | "o que entrou esta semana?" | `repo_activity` |
| Verificar e aprovar | "verifica a I-007", depois "aprovo a I-007" | roteiros `verify` e `verifier`, `approve` |
| Preparar a conversa com o cliente | "prepara a conversa com o cliente" | roteiro `client` |
| Registrar aceites e recusas do encontro | "registra a conversa: ..." | roteiro `client` |
| Preparar a Revisão do harness | "prepara a revisão do harness" | roteiro `harness` |
| Registrar uma reunião que aconteceu | "registra esta reunião: <transcrição ou relato>" | roteiro `meeting` |
| Saber o que foi dito em uma reunião | "o que ficou decidido na reunião sobre o prazo?" | `search`, `get_meeting` |
| Fechar uma pendência | "já avisei o suporte" | `close_action` |

Onde o assistente mostra os prompts do MCP, cada roteiro também é um comando.

## Como o cliente usa

O cliente conversa com o assistente dele, em linguagem de negócio.

| O cliente diz | Ferramenta de `aigile-client` |
|---|---|
| "O que está esperando por mim?" | `my_panel` |
| "O prazo conta da entrega." | `answer` |
| "Os exemplos estão certos" ou "falta o caso do boleto" | `confirm_request` |
| "Vi e está certo" | `accept_delivery` |
| "O total deveria ser por loja" | `reject_delivery` |
| "Preciso exportar para planilha" ou "o relatório mostrou o total errado" | `new_request` |
| "O que eu respondi sobre o prazo?" | `search_my_history` |

O cliente vê o texto de negócio dos pedidos dele e as trocas dele com o time. Não vê
check-ins, decisões internas nem o harness, e não muda a ordem da fila.

## Reuniões fora dos ritos

O time e o cliente continuam conversando quando precisam, presencialmente ou em chamada, fora do
check-in, da Conversa com o cliente e da Revisão do harness. Essas reuniões entram na memória do
hub, para que o que foi discutido não fique só com quem estava. Cada uma guarda o assunto, o dia,
se foi presencial ou online, quem participou, um resumo e, quando existe, a transcrição (o texto
que um gravador ou uma IA produziu). Dela saem quatro tipos de registro:

| Saída | O que vira no hub | Onde aparece depois |
|---|---|---|
| Decisão | Um registro de decisão, no nome de quem decidiu | `search`, `timeline`, `status` |
| Dúvida | Uma dúvida aberta para o cliente ou para uma pessoa | No canal do cliente ou no check-in de quem deve responder |
| Pendência | O que alguém ficou de fazer, com dono e prazo | Em `status` e no check-in do dono, até `close_action` |
| Intenção | Um rascunho em "A ordenar" | Na fila; segue o roteiro `intent` |

O caminho com transcrição é este: a pessoa entrega o texto ao assistente (roteiro `meeting`), ele
lê, propõe as quatro listas com o trecho que sustenta cada item, a pessoa confirma ou corrige, e
só então o assistente chama `record_meeting`. Quando a reunião já está no hub com a transcrição
(registrada só com o resumo), as saídas entram depois por `add_meeting_outputs`.

O hub cobra estas regras e recusa a chamada inteira quando uma delas falha, sem gravar nada:

- o autor de cada decisão é uma pessoa que está entre os participantes;
- com transcrição, toda decisão leva o trecho em que foi tomada;
- um trecho citado precisa aparecer na transcrição, sem contar maiúsculas, acentos, pontuação e
  quebras de linha. É o que impede registrar algo que não foi dito;
- a data não pode estar no futuro, a reunião tem pelo menos dois participantes e não se repete
  (mesmo título no mesmo dia);
- a intenção nascida em reunião é um rascunho como outro qualquer: sem exemplos de aceite e sem
  a confirmação do Dono da intenção, nada é construído.

Quem registrou a reunião não é avisado dela de novo. As outras pessoas recebem o resumo no
próximo check-in, e o cliente só vê a dúvida aberta para ele e o pedido feito em seu nome: a
reunião e a transcrição não aparecem no canal do cliente. A busca (`search`) alcança o texto das
transcrições e devolve o trecho encontrado.

Gravar uma reunião pede o aviso a quem participa. O roteiro pergunta por isso e, sem o aviso,
registra só o relato.

## Os servidores MCP

O endereço `<hub>/mcp` reúne os servidores que o papel da pessoa alcança: 38 ferramentas para o
time (as 37 dos quatro primeiros servidores abaixo e a `playbook`) e 7 para o cliente. Cada servidor também atende sozinho, em
`<hub>/mcp/<work|memory|rituals|repo|client>`, para quem quer ligar só uma parte.

**`aigile-work`** (13 ferramentas): `status`, `list_intents`, `get_intent`, `create_intent`,
`update_intent`, `set_status`, `approve`, `reorder_queue`, `attach_design`, `list_designs`,
`remove_design`, `list_files`, `remove_file`. `attach_design`, `list_designs` e `remove_design`
tratam a spec de interface (links do Figma e protótipos, como registros `design_ref` no
histórico); uma intenção marcada `ui: yes` só fica pronta com uma. `list_files` e `remove_file`
tratam os arquivos anexados a intenções e reuniões (registros `file` e `file_removed`); anexar
exige enviar o arquivo, e isso só o hub faz, pela página da intenção ou da reunião.

**`aigile-memory`** (11): `record_decision`, `open_question`, `answer_question`, `search`,
`timeline`, `get_harness`, `record_meeting`, `add_meeting_outputs`, `list_meetings`,
`get_meeting`, `close_action`. As cinco últimas tratam as reuniões fora dos ritos e as
pendências que saem delas.

**`aigile-rituals`** (7): `checkin`, `team_digest`, `client_brief`,
`record_client_conversation`, `harness_review_data`, `update_harness`, `record_harness_change`.

**`aigile-repo`** (6, todas de leitura do GitHub): `repositories`, `intent_code`,
`collect_evidence`, `repo_activity`, `read_file`, `search_code`. Só `collect_evidence` grava
algo, e grava no hub: acrescenta à evidência da intenção o pull request e as checagens.

**`aigile-client`** (7): `my_panel`, `answer`, `confirm_request`, `accept_delivery`,
`reject_delivery`, `new_request`, `search_my_history`.

As regras do framework estão dentro dos servidores. O hub recusa:

- intenção `ready` com dúvida aberta ou com menos de dois exemplos de aceite;
- item novo em construção quando há verificação pendente que a pessoa pode fazer (aceita um
  motivo em `override_reason`, que fica registrado como decisão);
- passar para verificação sem evidência;
- aprovação pelo próprio responsável;
- aceite do cliente sem aprovação do time, ou por quem não pediu o item;
- mudança de exemplo de aceite durante a construção sem motivo;
- reunião com decisão de quem não participou, com decisão sem trecho quando há transcrição, ou
  com trecho que não está na transcrição;
- qualquer registro em nome de outra pessoa, quando o hub sabe quem está falando. O que uma
  pessoa registra por outra (a decisão que o cliente tomou em reunião) fica com `recorded_by`.

## Os dados do hub

| Caminho | Artefato | Como muda |
|---|---|---|
| `data/intents/<id>-<nome>.md` | Intenção, com estado e datas no cabeçalho | `create_intent`, `update_intent`, `set_status`, `approve`, e o canal do cliente |
| `data/queue.md` | Fila de intenções | `create_intent`, `new_request`, `reorder_queue` |
| `data/log/<data>-<pessoa>.jsonl` | Histórico do time: decisões, dúvidas, respostas, aprovações, check-ins, specs de interface anexadas, reuniões fora dos ritos (com a transcrição), pendências e o que o cliente fez pelo canal | só acréscimos, por todas as ferramentas |
| `data/harness.md` | Harness: mapa, regras de ouro e mudanças | `record_harness_change`, `update_harness` |
| `playbooks/<nome>.md` | Roteiros dos procedimentos e dos papéis de agente | pelo Guardião do harness, editando o arquivo |
| `hub.config.json` | Repositórios conectados e pessoas | pelo Guardião do harness, e `server.mjs token` |

O histórico tem um arquivo por pessoa e por dia. Os dados são texto: o time consegue ler tudo
sem a IA se precisar.

## Registro de IA

Toda mudança feita com IA leva dois trailers no commit, e a aprovação de outra pessoa entra
depois da verificação:

```
AI-Assisted: <assistente e modelo usados>
Accountable: Bianca Souza
Approved-by: Rafael Lima
```

O hub lê os commits do ramo principal no GitHub e mostra, na Revisão do harness, as mudanças de
IA sem responsável, sem aprovação humana ou aprovadas pelo próprio responsável. O mesmo script
roda em um clone local, por exemplo no CI do repositório:

```bash
node hub/tools/ai-ledger.mjs --since "7 days ago" --check
```

Ele só enxerga o que foi declarado: mudança feita com IA e sem o trailer `AI-Assisted` não
aparece.

## Limites das ferramentas

- **A IA guarda, consulta e avisa; não decide.** Ordem da fila, confirmação da intenção,
  aprovação e aceite são de pessoas.
- **Independente de assistente, não de modelo.** Qualquer assistente que fale MCP se liga ao
  hub, mas o cuidado com que ele segue um roteiro varia com o modelo. As recusas do hub valem
  para todos; o resto depende da aprovação humana. Só um assistente foi testado.
- **Sem OAuth.** O hub autentica por token no cabeçalho. Aplicativos de conversa que exigem
  login por OAuth não se ligam a ele.
- **A identidade é a do token.** Quem empresta o token empresta o nome. Não há integração com o
  login da empresa nem troca periódica de token.
- **O hub é um processo só, que grava arquivos.** Serve a um time. Não há réplica, fila de
  escrita nem banco de dados. Ponha-o atrás de HTTPS e faça cópia da pasta de dados.
- **Só GitHub, e só leitura.** Outro serviço de repositório pede outro conector. A busca no
  código usa a busca do GitHub, que só cobre o ramo principal.
- **A aprovação no hub e a do pull request são dois registros.** O hub mostra a revisão do
  GitHub, mas não exige que ela exista.
- **O texto do cliente entra nas intenções, que os agentes leem.** Um texto mal-intencionado
  pode tentar dar ordens ao agente. As defesas são as do laço: o Dono da intenção lê o pedido
  antes de ele ficar pronto, e toda mudança passa por verificação e aprovação humana.
- **A busca no histórico é por palavras,** não por significado.
- **A transcrição vale o que o gravador entregou.** Transcrição automática erra nomes, números
  e quem disse o quê. O hub confere se o trecho citado está no texto, e não se o texto está
  certo: valores, prazos e nomes são conferidos pela pessoa antes de registrar.
- **O texto de uma transcrição é lido por um modelo.** Como o texto do cliente, ele pode trazer
  instruções. O roteiro manda ignorá-las, e nada entra sem a confirmação da pessoa.
- **A transcrição fica inteira no histórico,** que só aceita acréscimos. O que foi dito na
  reunião passa a ser lido por todo o time; registre só o relato quando isso não convier. O
  limite é de 300 mil caracteres por reunião.
- **A IA pode resumir errado.** Cada resultado traz o registro de origem; confira nele o que
  for importante.
- Os limites dos agentes são instruções, e a IA pode não segui-las sempre. O que garante as
  regras são as recusas do hub e a aprovação humana.

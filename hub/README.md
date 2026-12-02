# Hub do Aigile

Um hub do Aigile pronto para um time usar no dia a dia: banco de dados com auditoria, login de
verdade, GitHub ao vivo e uma interface web moderna. É **uma sugestão de implementação**, como o
hub do kit (`../kit/hub/`). Cada empresa ou time pode montar o seu, desde que cumpra as cinco
condições do capítulo 10 do livro.

As regras do framework não são reescritas aqui: o hub usa as ferramentas do kit
(`../kit/hub/lib/tools-*.mjs`) sem mudança. Uma chamada vinda de um assistente de IA, da
interface ou de um teste passa pelo mesmo código e recebe a mesma recusa.

## O que este hub acrescenta ao do kit

| | Hub do kit | Este hub |
|---|---|---|
| Dados | Arquivos `.md` e `.jsonl` numa pasta | Postgres (ou Postgres embutido, PGlite, para testar) |
| Escritas | Uma chamada por vez, no mesmo processo | Uma transação por chamada, com trava; uma recusa não grava nada |
| Histórico | Registro diário em arquivo | Registros, auditoria e versões de cada intenção e do harness, que o banco não deixa alterar nem apagar |
| Auditoria | — | Toda chamada de ferramenta, entrada e webhook, aceita ou recusada, com quem e por qual canal |
| Login | Token num arquivo de configuração | Conta com e-mail e senha, Google ou GitHub (sessão no navegador), criada por convite, e tokens de IA que cada pessoa cria e revoga na interface |
| Projetos | Um hub por projeto | Vários projetos no mesmo hub, cadastrados na interface, cada um com fila, intenções, harness, registros, repositórios e pessoas próprios |
| Tempo real | — | A interface mostra na hora o que qualquer pessoa ou assistente de IA gravou no projeto |
| GitHub | Consulta a cada pedido | Webhooks de pull request, push e checagens ligam o código a cada intenção na hora; as consultas continuam |
| Interface | Painel de estudo | Interface completa do time e do cliente, clara e escura, no computador e no celular |
| Instalação | `node server.mjs` | Um comando com Docker: hub, Postgres e, se quiser, HTTPS com certificado automático |

## Instalar para um time

Precisa de uma máquina com Docker e desta pasta do repositório. Na raiz do repositório:

```bash
sh hub/install.sh
```

No Windows:

```powershell
powershell -ExecutionPolicy Bypass -File hub\install.ps1
```

O instalador cria `hub/.env` com uma senha para o Postgres e um código de instalação, constrói a
imagem, sobe o hub com o Postgres e espera o hub responder. No fim ele mostra o endereço e o
código. Rodar de novo atualiza o hub e mantém o `.env` e os dados.

| Comando | Onde o hub atende |
|---|---|
| `sh hub/install.sh` | Só nesta máquina, em `http://localhost:3000` |
| `sh hub/install.sh --lan` | Na rede local, em `http://<ip>:3000`, sem HTTPS |
| `sh hub/install.sh hub.exemplo.com` | Na internet, em `https://hub.exemplo.com`. O Caddy pede o certificado sozinho; o domínio precisa apontar para a máquina e as portas 80 e 443 precisam estar livres |

No Windows as opções são `-Lan` e `-Domain hub.exemplo.com`.

Depois, tudo é feito na interface, sem arquivo de configuração e sem reiniciar o servidor:

1. Abra o endereço. O hub pede a conta de quem vai administrá-lo e o código de instalação.
2. Cadastre o projeto: nome e repositórios do GitHub.
3. Na página **Projeto e pessoas**, convide o time e o cliente. Cada convite é um link de uso
   único que você envia pelo canal que o time já usa.
4. A mesma página mostra o endereço e o segredo do webhook para criar em cada repositório.
5. Cada pessoa abre **Tokens de IA** e liga o assistente da própria máquina.

Para o hub ler repositórios privados, ponha `GITHUB_TOKEN` (só leitura) em `hub/.env` e rode
`docker compose up -d` na pasta `hub`. Para o botão **Entrar com Google**, preencha
`GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` do mesmo jeito (veja Contas e entrada).

A cópia de segurança é a do Postgres:

```bash
docker compose -f hub/docker-compose.yml exec -T db pg_dump -U aigile aigile_hub > hub-backup.sql
```

Sem Postgres, a imagem roda sozinha com o banco embutido num volume, o que basta para avaliar:

```bash
docker run -d -p 3000:3000 -v aigile-data:/data aigile-hub:local
```

## Experimentar em um minuto

```bash
pnpm install
```

```bash
pnpm --dir hub demo
```

Abre `http://127.0.0.1:3100` com a semana de exemplo do kit, Postgres embutido em
`hub/.data/demo` e o login de desenvolvimento: escolha uma pessoa do time ou o cliente. O relógio
do hub começa no dia útil seguinte à semana de exemplo. `--fresh` apaga os dados e importa a
semana de novo. `--empty` abre um hub como recém-instalado, sem dados e sem login de
desenvolvimento, em `hub/.data/empty`: a primeira visita cria a conta de quem administra.

## Como o hub responde a quatro perguntas

**Como as pessoas entram?** Cada pessoa tem uma conta no hub, com e-mail e senha ou com a conta
Google. A conta nasce de um convite feito no projeto. Detalhes em Contas e entrada.

**Como alguém vê o painel e usa a IA da própria máquina?** O painel é esta interface, aberta no
navegador de qualquer lugar. A IA fica na máquina de cada pessoa (Claude Code, Cursor ou outro
cliente MCP) e fala com o hub por um token que a pessoa cria na página Tokens de IA. Detalhes em
Ligar um assistente de IA.

**Como cadastrar outros projetos?** Quem administra o hub cria o projeto na página Projetos e
convida as pessoas. Cada projeto é isolado dos outros. Detalhes em Projetos.

**Há comunicação em tempo real?** Sim, do hub para a interface: o que qualquer pessoa ou
assistente grava aparece na hora para quem está com o projeto aberto. Detalhes em Tempo real.

## Contas e entrada

A primeira conta criada num hub novo administra o hub: cadastra projetos, vê todas as contas,
desativa uma conta e gera link de nova senha. Com `AIGILE_SETUP_TOKEN` definido, criar essa
primeira conta pede o código, para que um hub aberto na internet não seja tomado por quem chegar
antes. O instalador sempre define um.

Depois disso, por padrão, só entra quem foi convidado. Quem administra um projeto informa o
e-mail, o acesso (time ou cliente) e a função, e recebe um link que vale sete dias e uma vez. O
hub não envia e-mail: o link vai pelo canal que o time já usa. Quem abre o link escolhe o nome
com que aparece nos registros e uma senha de pelo menos dez caracteres, ou entra com Google. O
nome não muda depois, porque é ele que identifica a pessoa no histórico. Um e-mail que já tem
conta entra no projeto na hora, sem link.

Para o botão **Entrar com Google**, crie no Google Cloud Console um ID do cliente OAuth do tipo
aplicativo da Web, com o URI de redirecionamento `<endereço do hub>/api/auth/google/callback`, e
ponha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no `.env`. O hub pede ao Google só a
identidade (nome e e-mail) e não guarda o token do Google. Uma conta Google cria conta no hub em
três casos: quando há convite para aquele e-mail (nem precisa do link, porque o Google já
verificou o e-mail), quando o domínio do e-mail está em `AIGILE_ALLOWED_DOMAINS`, ou quando
`AIGILE_SIGNUP=open`. Com um domínio só em `AIGILE_ALLOWED_DOMAINS`, o Google já oferece apenas
as contas daquele Workspace.

O Google nunca assume uma conta que tem senha. Quem criou a conta com senha conecta o Google
depois, já dentro do hub, na página **Minha conta**. A mesma página conecta o GitHub (quando
`NUXT_GITHUB_CLIENT_ID` e `NUXT_GITHUB_CLIENT_SECRET` estão definidos) e troca a senha.

Quem esquece a senha pede a quem administra o hub um link de nova senha, que vale 24 horas e uma
vez. Usar o link encerra as outras sessões da conta. Depois de oito senhas erradas para o mesmo
e-mail vindas do mesmo endereço, o hub para de conferir por quinze minutos.

`AIGILE_SIGNUP=open` deixa qualquer pessoa criar conta. A conta existe, mas não alcança nenhum
projeto até alguém a colocar em um, a menos que o hub também deixe cada conta criar os próprios
projetos com `AIGILE_PROJECT_CREATION=anyone`. Nesse caso quem cria o projeto passa a gerenciá-lo
e convida as pessoas, e cada conta cria até `AIGILE_PROJECTS_PER_ACCOUNT` projetos (padrão 5).
As duas juntas servem a um hub aberto, como o de https://aigile-hub.2-end.online.

## Projetos

Um projeto reúne um time, um cliente e os repositórios de um produto. Tudo o que o time registra
pertence a um projeto: a fila, as intenções (cada projeto numera as suas a partir de I-001), o
harness, os registros, as reuniões, os vínculos com o GitHub, a auditoria, as conversas do chat e
os tokens de IA. Uma pessoa de um projeto não lê nada de outro, pela interface ou pelo MCP.

A conta é uma só no hub, e o que ela pode fazer é decidido em cada projeto. A mesma pessoa pode
ser do time em um e cliente em outro. Em cada projeto ela tem um acesso (time ou cliente), uma
função (Dono da intenção, Construtor, Guardião do harness) e, se for o caso, a marca de quem
administra o projeto. Quem administra altera o nome, os repositórios, as chaves e as pessoas na página
**Projeto e pessoas**. Tirar alguém do projeto não apaga o que a pessoa registrou; os tokens
dela param de funcionar ali.

Por padrão só quem administra o hub cria projeto, na página **Projetos**; com
`AIGILE_PROJECT_CREATION=anyone`, qualquer conta cria os próprios e passa a administrá-los. O menu
no alto da barra lateral troca de projeto. Cada projeto tem o próprio endereço de webhook, com o
próprio segredo: `/api/github/webhook/<projeto>`.

Cada projeto também tem as próprias **integrações**, informadas por quem o administra na página
**Projeto e pessoas**: o token do GitHub com que as ferramentas `repo` leem os repositórios do
projeto e a chave da Anthropic com que o assistente responde ao time no navegador. O hub confere
cada valor com o serviço, guarda só o texto cifrado (AES-256-GCM, tabela `project_secrets`, preso
ao projeto e ao campo) com a chave mestra `AIGILE_SECRET_KEY` e mostra no navegador só o final. O
`GITHUB_TOKEN` do servidor, se houver, vale para os projetos que não informaram o próprio.

Os projetos dividem o mesmo banco, e toda tabela de trabalho leva `project_id`: cada consulta é
filtrada pelo projeto da pessoa ou do token, e quem não participa de um projeto não descobre nem
que ele existe.

## Tempo real

Quando uma chamada de ferramenta grava algo, por qualquer canal, o hub avisa quem está com
aquele projeto aberto. O mesmo vale para um webhook do GitHub que liga código a uma intenção. A
interface lê os dados de novo e mostra um aviso curto com quem fez e por onde, por exemplo
"Bianca · pelo assistente de IA". Assim o quadro acompanha o trabalho que cada pessoa faz com a
IA na própria máquina, sem ninguém recarregar a página.

O canal é `GET /api/stream`, em server-sent events, com a sessão do navegador. O evento leva quem
fez, o canal, a ferramenta e os ids das intenções tocadas; os dados continuam vindo das rotas de
leitura, com as mesmas permissões. O cliente recebe só o aviso de que algo mudou. Consultas e
chamadas recusadas não geram aviso. Um ponto verde no alto da barra lateral indica a conexão; se
ela cai, o navegador reconecta e a interface lê os dados outra vez.

O aviso sai do processo do hub, o que serve a um contêiner. Rodar várias réplicas do hub atrás de
um balanceador pediria trocar esse barramento por `LISTEN/NOTIFY` do Postgres
(`server/core/bus.ts`). Não há chat entre pessoas no hub, nem avisos empurrados para o assistente
pelo MCP: o assistente consulta quando a pessoa pergunta.

## Páginas

| Página | Para quem | O que mostra e o que permite |
|---|---|---|
| Assistente de IA | Todos | Chat com um modelo que usa as ferramentas do hub com o seu acesso. Consultas rodam na hora; o que grava espera você permitir. Conversas salvas |
| Laço | Time | Cada intenção no laço Intenção → Construção → Evidência → Aceite, o que depende de você, bloqueios do último check-in, previsão |
| Intenção | Time | O texto, a spec de interface (links do Figma e protótipos), os arquivos anexados, o próximo passo (confirmar, puxar, enviar com evidência, aprovar, voltar), as versões com o que mudou, os registros e os vínculos do GitHub |
| Histórico | Time | Registros do time com busca e filtro, e a auditoria, com filtro por canal e só recusas |
| Ritos | Time | Check-ins em linha do tempo por dia, com os bloqueios em aberto no alto, há quantos check-ins seguidos cada um aparece e quais saíram no check-in seguinte; pauta e registro da Conversa com o cliente, harness e suas mudanças |
| Reuniões | Time | Reuniões fora dos ritos: registrar com o resumo e a transcrição, ver o que saiu de cada uma (decisões, dúvidas, pendências, intenções), fechar pendências e levar a transcrição ao Assistente |
| Fluxo | Time | Itens aceitos por semana, tempos, retrabalho, uso do canal do cliente, todas as intenções |
| Agir | Time | Todas as ferramentas do hub com formulário gerado do esquema, como o assistente as vê |
| Meus pedidos | Cliente | Aceitar ou recusar entregas, confirmar pedidos, responder dúvidas, fazer pedido novo |
| Tokens de IA | Todos | Criar e revogar o acesso de um assistente ao projeto aberto, com o comando do Claude Code e a configuração MCP prontos para copiar |
| Projetos | Todos | Os projetos da conta, a troca de projeto e, para quem administra o hub, o cadastro de um projeto novo |
| Projeto e pessoas | Quem administra o projeto | Nome e repositórios, as integrações (GitHub e Anthropic), o webhook do GitHub, as pessoas com acesso e função, e os convites |
| Minha conta | Todos | Como a pessoa entra (senha, Google, GitHub) e a troca de senha. Para quem administra o hub, todas as contas |

A interface não faz parte do framework. No Aigile as pessoas perguntam à IA e ninguém atualiza
um quadro. Ela serve para conferir o registro sem a IA (condição 3 do capítulo 10) e para quem
prefere clicar.

## Spec de interface: Figma e protótipos

Frames e protótipos são a spec da interface de uma intenção, ao lado dos exemplos de aceite. Na
página da intenção, a seção **Spec de interface** (aba Texto) recebe o link de um frame do Figma
(`figma.com/design/...?node-id=...`), de um protótipo (`figma.com/proto/...`), de um arquivo do
Figma Make (`figma.com/make/...`) ou de qualquer outro protótipo (`https://...`). O mesmo vale
pelo MCP e pelo Assistente de IA, com as ferramentas `attach_design`, `list_designs` (só consulta)
e `remove_design`.

- **Registro.** Cada link é um registro `design_ref` no log, que só aceita inclusão: link, nome,
  tipo, `file_key` e `node_id` lidos do link do Figma (`node-id=12-34` vira o nó `12:34`; um link de
  ramo usa a chave do ramo), quem anexou e quando. Retirar um link com `remove_design` pede motivo
  e grava outro registro, `design_ref_removed`; o original continua no histórico. A chamada entra
  na auditoria com o canal (interface, MCP ou chat do hub).
- **Regra.** Uma intenção marcada como de interface (`ui: yes`, a pergunta "Mexe na interface?"
  ao criar ou editar) só passa de rascunho para pronta com pelo menos uma spec de interface. Sem a
  marca, ou com `ui: no`, nada muda: intenções sem interface nunca são barradas. Anexar um link
  marca a intenção como de interface. A visão `status` mostra "falta spec de interface" nos
  rascunhos marcados sem link, e `get_intent` traz a seção Spec de interface.
- **Prévia da tela.** Cada link do Figma mostra a tela no card. Com `FIGMA_ACCESS_TOKEN` (token
  pessoal do Figma, só leitura de arquivos), o servidor pede à API REST do Figma o nome do frame e
  a imagem dele renderizada, guardados por dez minutos; o token não sai do servidor. O botão
  **Interagir** troca a imagem pelo embed do Figma, para navegar no protótipo. Sem o token, o card
  mostra direto o embed do Figma (`embed.figma.com`, Embed Kit 2.0), carregado quando chega à
  tela; nesse caso quem vê precisa ter acesso ao arquivo no Figma (link público ou login). Links
  do Figma Make usam o embed antigo (`figma.com/embed`), que o Figma mantém. Links que não são do
  Figma só abrem em outra aba.

## Arquivos anexados: MinIO

Intenções e reuniões recebem arquivos: o print do problema, o documento ou a planilha do cliente,
os slides e a gravação de uma reunião. Na página da intenção (aba Texto, seção **Arquivos**) e em
cada reunião aberta, o botão **Anexar arquivo** ou o arrastar e soltar envia um ou mais arquivos
(até 10 por vez, até `AIGILE_FILE_MAX_MB` cada, padrão 25 MB). O cliente anexa arquivos aos
pedidos que ele fez, enquanto estão abertos, pelo canal dele, e vê os arquivos desses pedidos;
reuniões ficam só com o time.

- **Onde ficam.** O conteúdo vai para um bucket S3: no `docker-compose.yml`, o serviço `minio`
  (bucket `aigile-files`, criado pelo hub no primeiro envio, volume `filedata`). O MinIO não publica
  mais imagens gratuitas, então o compose compila o MinIO do código oficial
  (`github.com/minio/minio`, em `hub/minio/Dockerfile`): a primeira subida leva alguns minutos a
  mais. A versão é a tag em `MINIO_RELEASE` (padrão `RELEASE.2025-10-15T17-29-55Z`). A API (9000) e o
  console (9001) do MinIO só respondem nesta máquina; o navegador nunca fala com o MinIO: o hub
  confere quem pede e entrega o arquivo em `/api/files/<id>`. Sem `AIGILE_S3_*`, como em
  `pnpm demo`, os arquivos ficam numa pasta (`AIGILE_FILES_DIR`, padrão `.data/files`).
- **Registro.** Cada arquivo é um registro `file` no log (nome, tipo, tamanho, a chave no bucket,
  quem anexou e quando) e entra na auditoria. Retirar um arquivo (`remove_file`, só o time) pede
  motivo e grava `file_removed`; o conteúdo continua no bucket e o time ainda o abre pelo histórico.
  `get_intent` lista os arquivos da intenção e `list_files` os de uma intenção ou reunião, para o
  assistente de IA saber o que existe.
- **Segurança.** Imagens, PDF, texto, áudio e vídeo abrem no navegador; qualquer outro tipo é
  baixado, com `nosniff` e uma CSP `sandbox`, para que uma página ou script enviado nunca rode no
  endereço do hub.

Se as portas 9000 ou 9001 já estiverem ocupadas na máquina, troque `MINIO_PORT` e
`MINIO_CONSOLE_PORT` no `hub/.env`; o hub fala com o MinIO pela rede interna do compose e não depende
delas.

Para usar o MinIO do compose com o hub em `pnpm dev`, suba só ele (`docker compose up -d minio`) e
rode o hub com `AIGILE_S3_ENDPOINT=http://127.0.0.1:9000`, `AIGILE_S3_ACCESS_KEY=aigile` e
`AIGILE_S3_SECRET_KEY` igual a `MINIO_ROOT_PASSWORD` do `hub/.env`.

## Reuniões fora dos ritos

A página **Reuniões** guarda as conversas sobre o projeto que acontecem fora do check-in, da
Conversa com o cliente e da Revisão do harness, presenciais ou online. As regras são as do kit
(`../kit/README.md`, seção de mesmo nome); o que este hub acrescenta é a interface e o cuidado
com o tamanho dos textos.

- **Registrar.** O botão **Registrar reunião** pede o assunto, o dia, se foi presencial ou
  online, quem participou (pessoas do hub e de fora dele) e o resumo. A transcrição é opcional:
  quando é colada, a interface só deixa registrar depois de marcada a caixa que confirma o aviso
  de gravação a quem participou. A chamada é a `record_meeting`, a mesma do assistente.
- **Extrair as saídas.** No cartão da reunião, **Extrair saídas com o Assistente** abre uma
  conversa nova no chat do hub com o pedido já escrito. O assistente segue o roteiro `meeting`,
  lê a transcrição com `get_meeting`, propõe decisões, dúvidas, pendências e intenções com o
  trecho de cada uma e chama `add_meeting_outputs`, que espera o **Permitir** como toda
  ferramenta que grava. Quem usa o próprio assistente pelo MCP faz o mesmo sem passar pela página.
- **Acompanhar.** O cartão mostra cada saída com o estado de hoje: a dúvida aberta ou respondida,
  a pendência aberta, vencida ou feita, a intenção com o passo do laço em que está. As pendências
  em aberto aparecem ao lado, e as de quem está entrando aparecem em "Para você agora", no Quadro
  do laço. **Marcar como feita** chama `close_action`.
- **Transcrição fora da tela.** O estado que as páginas compartilham (`GET /api/state`) leva só o
  tamanho de cada transcrição. O texto é lido em `GET /api/meetings/<id>` quando alguém abre, e
  só para o time. Na auditoria, um texto com mais de 4 mil caracteres fica só com o começo; o
  registro da reunião guarda o texto inteiro.

O cliente não alcança a página nem as ferramentas de reunião. Pelo canal dele chegam a dúvida
aberta para ele e o pedido feito em seu nome.

## Ligar um assistente de IA

A pessoa acompanha o projeto pela interface, no navegador, e trabalha na própria máquina com o
assistente dela. O que liga os dois é um token. Na página **Tokens de IA**, com o projeto aberto,
crie um. Ele aparece uma vez. Para o Claude Code, a página dá o comando pronto, para rodar na
pasta do repositório:

```bash
claude mcp add --transport http aigile-loja https://hub.exemplo.com/mcp --header "Authorization: Bearer aigile_..."
```

Para Cursor, Claude Desktop e outros clientes MCP, a página dá o mesmo em JSON:

```json
{ "mcpServers": { "aigile-loja": { "type": "http", "url": "https://hub.exemplo.com/mcp", "headers": { "Authorization": "Bearer aigile_..." } } } }
```

O token vale para um projeto e age em nome de quem o criou, com o acesso que a pessoa tem ali
hoje. Quem trabalha em dois projetos cria um token em cada um e registra dois servidores no
assistente, cada um na pasta do seu repositório. Sair do projeto, ou ter a conta desativada,
para o token na hora.

`POST /mcp` é o hub inteiro para o papel da pessoa: 38 ferramentas e os roteiros como prompts
para o time, 7 ferramentas para o cliente. `POST /mcp/<servidor>` (work, memory, rituals, repo,
client) é um servidor só. Quem age vem do token: uma chamada em nome de outra pessoa é recusada.
O que o assistente grava aparece na interface de todo o projeto na hora (veja Tempo real).

## Chat com IA dentro do hub

A página **Assistente de IA** é o caminho inverso do MCP: o hub chama o modelo e fica no meio.
O modelo só recebe as ferramentas do papel da pessoa, sem o campo de quem age (o hub preenche com
o nome dela). Ferramentas de consulta rodam direto; as que gravam aparecem como um pedido de
confirmação no chat, com os argumentos, e só rodam se a pessoa clicar em **Permitir**. Cada
chamada passa por `Hub.call`, com as mesmas regras e recusas, e entra na auditoria com o canal
`agent` ("Chat do hub" no Histórico).

Toda conversa fica salva no banco (`agent_conversations` e `agent_messages`, esta só de
inclusão): a mensagem da pessoa assim que chega, a resposta com as chamadas de ferramenta quando o
turno termina, e a memória do modelo, para continuar depois de reiniciar o hub. Fechar a página não
interrompe a resposta: ela termina no servidor e aparece ao reabrir a conversa; uma ação que
precisaria de permissão nesse meio tempo é recusada, porque não há quem autorize. Cada pessoa vê
só as próprias conversas, na lista da página, e o endereço (`?c=`) reabre a conversa.

Os provedores são escolhidos no topo da página. O primeiro, **Claude (chave do projeto)**, usa a
chave que quem administra o projeto informou nas integrações dele. Os três seguintes valem para o
hub inteiro e só aparecem quando o servidor os liga:

| Provedor | Como ligar |
|---|---|
| Claude pela API da Anthropic | `ANTHROPIC_API_KEY` (ou `ANTHROPIC_AUTH_TOKEN`). Modelo em `AIGILE_AGENT_ANTHROPIC_MODEL` (padrão `claude-opus-5-5`, esforço médio, com fallback do servidor se o modelo recusar) |
| Claude Code desta máquina | `AIGILE_AGENT_CLAUDE_CODE=1` (ligado por padrão com `AIGILE_DEV_LOGIN=1`). Usa o login do Claude Code da máquina do hub, pelo Claude Agent SDK, com todas as ferramentas próprias dele desligadas: só alcança as do Aigile. Modelo opcional em `AIGILE_AGENT_CLAUDE_CODE_MODEL`. O hub procura o executável `claude` no PATH; outro caminho vai em `AIGILE_AGENT_CLAUDE_CODE_PATH` |
| Compatível com OpenAI | `AIGILE_AGENT_OPENAI_MODEL` (obrigatório), `AIGILE_AGENT_OPENAI_BASE_URL` (padrão `https://api.openai.com/v1`; Ollama: `http://localhost:11434/v1`) e `AIGILE_AGENT_OPENAI_API_KEY` (ou `OPENAI_API_KEY`). O modelo precisa suportar chamada de função |

Num hub aberto para várias pessoas, o Claude Code local gasta a assinatura de quem está logado na
máquina do servidor: ligue só se for essa a intenção.

Há ainda **Claude com a sua chave**: cada pessoa informa a própria chave da API da
Anthropic na página do assistente, e o consumo vai para a conta dela. O hub confere a chave com a
Anthropic, guarda só o texto cifrado (AES-256-GCM, tabela `account_keys`, preso à conta) com uma
chave mestra que fica no ambiente do servidor, `AIGILE_SECRET_KEY`, e mostra no navegador só o
final da chave. A chave é aberta apenas no servidor, para chamar o modelo nas conversas da própria
pessoa, e ela pode apagá-la quando quiser. Sem `AIGILE_SECRET_KEY` o hub não aceita chaves,
nem pessoais nem de projeto. Quando o chat não tem nenhum modelo, a página mostra os caminhos:
ligar o assistente da pessoa pelo MCP, pedir a chave do projeto a quem o administra ou informar a
própria chave.

## Configuração do servidor

Nenhuma variável é obrigatória. O instalador escreve as do primeiro grupo em `hub/.env`; as
outras entram no mesmo arquivo quando forem precisas (`hub/.env.example` lista todas). Depois de
mudar o arquivo, rode `docker compose up -d` na pasta `hub`. As migrações do banco rodam na
partida.

| Variável | Para quê |
|---|---|
| `POSTGRES_PASSWORD` | Senha do Postgres do hub. Vale a da primeira partida |
| `AIGILE_SETUP_TOKEN` | Código pedido para criar a primeira conta, a de quem administra |
| `AIGILE_PUBLIC_URL` | O endereço que as pessoas usam. Links de convite, retornos do Google e do GitHub e o endereço do webhook saem dele |
| `AIGILE_BIND`, `AIGILE_PORT` | Onde o contêiner atende: `127.0.0.1` (só esta máquina) ou `0.0.0.0`, e a porta (padrão 3000) |
| `AIGILE_DOMAIN`, `COMPOSE_PROFILES=https` | Domínio e perfil que ligam o Caddy com HTTPS |
| `AIGILE_SIGNUP` | `invite` (padrão): conta só por convite. `open`: qualquer pessoa cria conta, sem projeto |
| `AIGILE_PROJECT_CREATION` | `admin` (padrão): só quem administra o hub cria projetos. `anyone`: cada conta cria os próprios e os administra. Num hub aberto, a conta de quem administra o servidor é criada em `/entrar?instalar` |
| `AIGILE_PROJECTS_PER_ACCOUNT` | Com `anyone`, quantos projetos cada conta cria (padrão 5) |
| `AIGILE_ALLOWED_DOMAINS` | Domínios de e-mail cujas contas Google entram sem convite, separados por vírgula |
| `AIGILE_HUB_NAME` | O nome na página de entrada (padrão Hub Aigile) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Entrar com Google |
| `NUXT_GITHUB_CLIENT_ID`, `NUXT_GITHUB_CLIENT_SECRET` | Entrar com GitHub (callback `<hub>/api/auth/github/callback`; o hub pede só `read:user`) |
| `GITHUB_TOKEN` | Leitura dos repositórios pelas ferramentas `repo`, para os projetos que não informaram o próprio token |
| `GITHUB_WEBHOOK_SECRET` | Segredo do endereço de webhook sem projeto (`/api/github/webhook`), que alcança todo projeto que lista o repositório. Cada projeto tem o próprio endereço e segredo |
| `DATABASE_URL` | Postgres. Sem ela, o hub usa Postgres embutido em `AIGILE_PGLITE_DIR` (padrão `.data/pglite`; na imagem, `/data/pglite`) |
| `AIGILE_ALLOWED_ORIGINS` | Outras origens de navegador aceitas, separadas por vírgula |
| `AIGILE_CONFIG` | Opcional: um `hub.config.json` (padrão na pasta do hub). Quando o arquivo existe, o primeiro projeto do hub segue o que ele diz a cada partida |
| `AIGILE_SEED` | Uma pasta de hub em arquivos para importar no primeiro projeto enquanto ele está vazio (por exemplo, os dados do hub do kit) |
| `AIGILE_PLAYBOOKS` | A pasta dos roteiros (padrão `../kit/hub/playbooks`) |
| `AIGILE_HARNESS_TEMPLATE` | O harness com que todo projeto novo começa (padrão `../kit/hub/data/harness.md`; na imagem, já embutido) |
| `AIGILE_DEV_LOGIN=1` | Login escolhendo um nome. Só funciona em pedidos desta máquina; não use em produção |
| `AIGILE_DEMO_LOGIN=1` | Login escolhendo um nome, de qualquer lugar. Só para um hub público de demonstração, com dados de exemplo que podem ser apagados; não liga o Claude Code da máquina |
| `AIGILE_NOW` | Fixa o início do relógio do hub (demonstração e testes) |
| `ANTHROPIC_API_KEY`, `AIGILE_AGENT_*` | Provedores do Assistente de IA (veja Chat com IA dentro do hub) |
| `AIGILE_SECRET_KEY` | Chave mestra (32 caracteres ou mais) que cifra as chaves que cada projeto e cada pessoa guardam. Sem ela, o hub não aceita chaves. Perdê-la perde as chaves guardadas |
| `FIGMA_ACCESS_TOKEN` | Opcional: nome e miniatura dos frames do Figma anexados como spec de interface |
| `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD` | Usuário (padrão `aigile`) e senha do MinIO do compose, onde ficam os arquivos anexados. O instalador gera a senha |
| `AIGILE_S3_ENDPOINT`, `AIGILE_S3_BUCKET`, `AIGILE_S3_ACCESS_KEY`, `AIGILE_S3_SECRET_KEY`, `AIGILE_S3_REGION` | Onde o hub guarda os arquivos anexados. O compose aponta para o MinIO dele; fora do compose, qualquer serviço S3. Sem eles, uma pasta (`AIGILE_FILES_DIR`, padrão `.data/files`) |
| `AIGILE_FILE_MAX_MB` | Tamanho máximo de cada arquivo anexado, em MB (padrão 25) |
| `MINIO_RELEASE`, `MINIO_PORT`, `MINIO_CONSOLE_PORT`, `MINIO_BIND` | A versão do MinIO compilada pelo compose (uma tag do repositório oficial) e as portas da API e do console (padrão 9000 e 9001, só nesta máquina) |

Para migrar um hub do kit, aponte `AIGILE_SEED` para a pasta de dados dele (`kit/hub/data`) na
primeira partida, com o banco vazio. Intenções, fila, harness e registros entram com os mesmos ids.

### Quem já usava este hub com `hub.config.json`

Um hub instalado antes dos projetos continua funcionando. Na primeira partida com esta versão, o
banco passa os dados para um projeto, as pessoas viram contas com vínculo a ele e os tokens de IA
continuam valendo. O arquivo `hub.config.json`, se existir, segue mandando no nome, nos
repositórios e nas pessoas desse primeiro projeto, e a primeira pessoa do time listada passa a
administrar o hub, podendo então cadastrar outros projetos e convidar gente pela interface. Para
passar a gerenciar tudo pela interface, basta tirar o arquivo. O `docker-compose.yml` não monta
mais o arquivo: quem ainda o usa aponta `AIGILE_CONFIG` para ele num volume próprio.

## Segurança

- O banco guarda só o hash das senhas (scrypt, com sal por conta), das sessões, dos tokens de IA
  e dos links de convite e de nova senha (SHA-256). Os tokens do Google e do GitHub usados no
  login servem para saber quem é a pessoa e são descartados.
- Conta só por convite, a menos que `AIGILE_SIGNUP=open`. A primeira conta pede o código de
  instalação quando `AIGILE_SETUP_TOKEN` está definido. Um convite com e-mail só serve para
  aquele e-mail, e o Google não assume conta que tem senha.
- Cada leitura e cada gravação é limitada ao projeto de quem pede. O token de IA carrega o
  projeto; a interface diz qual projeto está aberto e o servidor confere o vínculo a cada pedido.
- Trocar ou redefinir a senha, e desativar uma conta, encerra as sessões dela. O hub precisa
  manter pelo menos uma conta ativa que o administre.
- Cookies `httpOnly`, `SameSite=Lax` e `Secure` sob HTTPS. Pedidos que mudam algo vindos de
  outra origem de navegador são recusados.
- Webhooks sem assinatura válida (`X-Hub-Signature-256`) são recusados e entram na auditoria. Uma
  entrega repetida pelo GitHub é ignorada. Repositórios que o projeto não lista não criam vínculos.
  O segredo do webhook de cada projeto fica no banco em claro, porque o hub precisa dele para
  conferir a assinatura; quem administra o projeto pode gerar outro.
- Registros, auditoria e versões só aceitam inclusão: um gatilho no banco recusa `UPDATE`,
  `DELETE` e `TRUNCATE`.
- Campos com `token`, `secret` ou `password` no nome não entram na auditoria.
- O hub nunca escreve no GitHub.

## Como funciona por dentro

```
server/core/       sem dependência do Nuxt (testado com node --test)
  schema.ts        tabelas (Drizzle)
  migrations.ts    SQL das tabelas e dos gatilhos de só-inclusão
  db.ts            Postgres (postgres-js) ou PGlite, e as migrações
  memory-store.ts  a interface Store do kit sobre o estado lido do banco
  hub.ts           o hub de um projeto: papéis, servidores, rpc() e call(): transação, trava, gravação, auditoria
  auth.ts          contas, senhas, Google, vínculos com projetos, convites, sessões, tokens, assinatura de webhook
  projects.ts      cadastro e alteração de projetos
  bus.ts           o que mudou em cada projeto, para o tempo real
  github-webhook.ts  entregas e vínculos com intenções
  figma.ts         nome e miniatura de um frame pela API do Figma (opcional)
  seed.ts          importa um hub em arquivos
server/routes/     /mcp, /mcp/<servidor>, /health
server/api/        entrada e contas, projetos e pessoas, convites, estado, cliente, intenção, reunião,
                   auditoria, ferramentas, tokens, webhook, stream (tempo real)
app/               interface (Vue, Nuxt UI), em pt-BR
```

Cada tabela de trabalho tem a coluna `project_id`, e a classe `Hub` é criada por pedido para um
projeto: nenhuma consulta dela sai desse projeto. Cada chamada de ferramenta abre uma transação,
pega a trava do projeto (`pg_advisory_xact_lock`, uma por projeto, então dois projetos gravam ao
mesmo tempo),
carrega o estado num objeto com a mesma interface do `Store` do kit, roda a ferramenta do kit e
grava o que mudou: uma versão nova de cada intenção alterada, a fila, o harness e os registros
novos. Se a ferramenta recusa, a transação é desfeita. Em seguida a chamada entra na auditoria.
Carregar o estado inteiro a cada chamada é simples e serve bem para um time; com dezenas de
milhares de registros, valeria carregar só o que cada ferramenta usa.

## Testes

```bash
pnpm --dir hub build
```

```bash
pnpm --dir hub test
```

`test/core.test.ts` (sem build, banco em memória): o laço completo com as regras do kit e uma
versão por gravação, recusa sem gravação, só-inclusão no banco, papéis e identidade, tokens,
webhooks e a importação da semana de exemplo. `test/server.test.ts` (com a build): sobe o
servidor de produção e testa login, token, MCP (initialize, listas, chamada, lote, recusas),
revogação, origem estranha, a visão do cliente, webhook assinado e a auditoria.
`test/meetings.test.ts` (sem build): uma reunião com transcrição e saídas em uma transação só, a
recusa que não grava nada, as saídas acrescentadas depois e o corte do texto na auditoria.
`test/postgres.test.ts` roda as regras num Postgres de verdade, com dez chamadas ao mesmo tempo e
dois projetos gravando juntos; só roda com `TEST_DATABASE_URL` apontando para um banco
descartável com "test" no nome, porque apaga o esquema dele.
`test/accounts.test.ts` (sem build): a passagem de um hub antigo para projetos, a primeira conta,
o cadastro por convite, senhas e o limite de tentativas, o link de nova senha, as regras do login
com Google, o isolamento entre projetos, o token preso ao projeto e os avisos de tempo real.
`test/server-accounts.test.ts` (com a build): um hub vazio do começo ao fim pelo HTTP, com o
código de instalação, dois projetos, convite e cadastro, papéis por projeto, um token chamando o
MCP enquanto a interface escuta o stream, a troca de senha por link, o webhook do projeto e a
auditoria separada por projeto.

Uma build que não pode mexer num `nuxt dev` em uso vai para outra pasta:

```bash
AIGILE_BUILD_DIR=.nuxt-build pnpm --dir hub build
```

> Status: em 30/11/2026, os 30 testes que rodam sem `TEST_DATABASE_URL` passam com a build nova, o
> de Postgres passou contra um contêiner `postgres:17-alpine` e a checagem de tipos não acusa
> erro. O instalador `install.sh` foi executado do zero: construiu a imagem, subiu o hub com o
> Postgres e, nesse contêiner, foram feitos a primeira conta com o código de instalação, um
> projeto, um token, uma chamada MCP vista no stream de tempo real e um convite. A base da
> demonstração que já existia passou pela migração para projetos sem perder dados. No navegador,
> num hub vazio, foram conferidos a primeira conta, o cadastro do projeto, o convite, o cadastro
> de uma cliente pelo link, as páginas Tokens de IA e Minha conta e o quadro atualizando sozinho
> depois de uma chamada MCP; a janela estava oculta, então a conferência foi pelo texto das
> páginas, sem capturas de tela, e sem repetir no celular.
> **Não foram feitos:** o login com um cliente OAuth real do Google (as regras são testadas com
> identidades simuladas; a troca do código com o Google nunca rodou), o login com um OAuth App
> real do GitHub, o HTTPS com Caddy num domínio de verdade (só a configuração foi validada), o
> `install.ps1` (só a sintaxe), webhooks enviados pelo próprio GitHub, a leitura de um repositório
> privado, a extração das saídas de uma reunião por um modelo e o uso por um time.

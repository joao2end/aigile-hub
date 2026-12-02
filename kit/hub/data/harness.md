# Harness

Dono: Guardião do harness (tarefa que roda entre as pessoas do time). O harness é tudo o que cerca
os agentes de IA: o contexto que eles leem, as regras que seguem e as checagens que rodam
sozinhas. Quando uma falha se repete, o time muda o harness.

Este texto é lido pelos agentes antes de cada trabalho (ferramenta `get_harness`). Mantenha-o curto: é um mapa, e o
detalhe fica nos documentos para onde ele aponta.

## Mapa

- Contexto dos agentes: `AGENTS.md` (ou o arquivo que o seu assistente lê) na raiz de cada repositório, com até cerca de 100 linhas.
- Hub do time: um serviço fora dos repositórios. Guarda as intenções, a fila, o histórico e este harness.
- Consulte e altere o hub pelo servidor MCP `aigile`, com qualquer assistente de IA que fale MCP.
- Procedimentos do framework: os roteiros do hub (ferramenta `playbook`). O Guardião do harness os mantém, na pasta `playbooks/` do hub.
- Código: nos repositórios do GitHub conectados ao hub. O id da intenção vai no nome do ramo e no título do pull request.
- Como rodar os testes: (preencha o comando)
- Como rodar o lint e as checagens: (preencha o comando)

## Regras de ouro

Toda regra tem um motivo e, quando possível, uma checagem automática. Regra sem uso sai.

| Regra | Motivo | Como é checada |
|---|---|---|
| Teste escrito antes do código, um por exemplo de aceite | Teste escrito depois repete o que o código faz | Verificador e revisão humana |
| Mudança de IA tem `AI-Assisted` e `Accountable` no commit e aprovação de outra pessoa | Toda mudança tem um humano que responde | Registro de IA, lido dos commits na Revisão do harness |
| Diff de até cerca de 400 linhas | Acima disso a leitura humana deixa de ser atenta | Verificador |

## Mudanças

Uma mudança nova por semana, com dono e métrica do painel. Conferida na Revisão seguinte.

| Criada em | Mudança no harness | Onde vive | Dono | Métrica | Valor ao criar | Conferir em | Resultado |
|---|---|---|---|---|---|---|---|
| (exemplo) 2026-11-27 | Lint que barra chamada ao banco fora da camada de repositório | regra de lint | Rafael | Retrabalho abaixo de 20% | 33% | 2026-12-04 | |

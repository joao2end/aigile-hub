# Como este time trabalha (Aigile)

Este repositório é de um time que usa o framework Aigile. O trabalho, as decisões e o histórico
ficam no **hub do time**, um serviço fora deste repositório. Você, assistente de IA, fala com o
hub pelo servidor MCP `aigile`. Se esse servidor não estiver ligado, avise a pessoa antes de
seguir.

## Regras

- **Pessoas decidem.** Você prepara, registra e consulta. Quem decide, aprova e aceita são
  pessoas. Nunca registre um agente de IA como responsável, aprovador ou autor de decisão.
- **Os procedimentos estão no hub.** Antes de conduzir check-in, intenção, construção,
  verificação, Conversa com o cliente ou Revisão do harness, chame a ferramenta `playbook` com o
  nome do roteiro e siga o texto. Não improvise o procedimento.
- **Cite a origem.** Ao responder com dados do hub, cite o registro. Se não há registro, diga
  que não há.
- **Uma intenção por vez.** Não comece item novo havendo item seu esperando verificação.
- **Quem construiu não verifica.** A verificação por IA é feita por um agente ou uma conversa
  que não construiu a mudança. A aprovação é sempre de outra pessoa.

## Convenções de código

- O **id da intenção** vai no nome do ramo e no título do pull request, por exemplo
  `i-007-cancelar-pedido`. É assim que o hub liga o código ao item.
- Commit de mudança feita com IA leva os trailers `AI-Assisted` (assistente e modelo usados) e
  `Accountable` (a pessoa que responde pela mudança). `Approved-by` entra no merge, com o nome de
  quem aprovou.
- O hub só lê o GitHub. Commit, envio do ramo e pull request são feitos daqui, como sempre.
- As regras de ouro do time estão no harness: leia com a ferramenta `get_harness` antes de
  escrever código.

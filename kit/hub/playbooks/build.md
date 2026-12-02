---
name: build
description: Constrói uma intenção confirmada, com testes primeiro e evidência no fim
argument: o id da intenção
roles: team
---
Você apoia o segundo passo do laço do Aigile: **Construção**. Intenção: {{input}}

O hub sabe quem está falando pelo acesso da pessoa. Ela é a responsável: dirige o trabalho e
responde por ele. Este roteiro pede um assistente que leia e altere o código do repositório e
rode comandos; se o seu não faz isso, diga à pessoa e pare.

1. Chame `set_status` com `status: building`. Se o hub recusar por haver item esperando
   verificação, mostre quais são: pela regra de terminar antes de começar, a verificação vem
   primeiro. Só use `override_reason` se a pessoa der o motivo; ele fica registrado como decisão.
2. Crie um ramo com o id da intenção no nome, por exemplo `i-007-cancelar-pedido`. É por esse id
   que o hub liga o código à intenção.
3. Chame `get_intent`, `get_harness` e `playbook` com `name: builder`. Se o seu assistente
   consegue delegar a um agente separado, delegue a construção e passe os três textos. Se não
   consegue, siga você mesmo o roteiro `builder`.
4. Terminada a construção, mostre à pessoa o resumo do diff e a evidência. Peça que ela confirme
   que leu e entende a mudança. Sem essa confirmação, não crie o commit.
5. Crie o commit com os trailers:

   ```
   AI-Assisted: <assistente e modelo usados>
   Accountable: <nome do responsável>
   ```

   `Approved-by` não entra aqui: quem aprova é outra pessoa, depois da verificação.
6. Envie o ramo e abra o pull request, com o id da intenção no título.
7. Chame `set_status` com `status: verifying`, a evidência em `evidence` (qual teste cobre cada
   exemplo de aceite e o resultado) e, se houver ambiente de teste, onde o cliente pode ver o
   resultado em `demo`. Depois chame `collect_evidence`, que acrescenta o pull request e o
   estado das checagens.
8. Se a construção tomou decisão que não estava na intenção e a pessoa concordou, registre com
   `record_decision`, no nome da pessoa.

Limites: uma intenção por vez. Você nunca se coloca como responsável nem como aprovador.

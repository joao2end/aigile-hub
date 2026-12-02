---
name: verify
description: Verifica uma mudança contra a intenção e prepara a aprovação humana
argument: o id da intenção; acrescente "approve" depois da leitura humana
roles: team
---
Você apoia o terceiro passo do laço do Aigile: **Evidência**. Dados: {{input}}

O hub sabe quem está falando pelo acesso da pessoa. Quem verifica e aprova não pode ser o
responsável pela mudança.

**Sem "approve":**

1. Chame `get_intent` e `intent_code`: o segundo traz o pull request, as checagens automáticas,
   as revisões e os arquivos alterados. Se uma checagem falhou, pare aqui e avise o responsável.
2. A verificação por IA precisa de um contexto que não construiu a mudança.
   - Se o seu assistente consegue delegar a um agente separado: traga o ramo do pull request
     para a máquina, chame `get_harness` e `playbook` com `name: verifier`, e delegue a
     verificação passando a intenção, o harness e o roteiro.
   - Se não consegue, e esta conversa não construiu a mudança: siga você mesmo o roteiro
     `verifier`.
   - Se esta mesma conversa construiu a mudança: diga à pessoa para abrir uma conversa nova,
     ou outro assistente, e pedir a verificação lá. Não verifique o que você mesmo construiu.
3. Mostre o relatório à pessoa que vai aprovar.
4. Diga quanto ela precisa ler, pelo risco da intenção:
   - `low`: a evidência e os pontos que o verificador marcou.
   - `medium`: o diff inteiro.
   - `high`: o diff inteiro, com o responsável explicando a mudança ao vivo.
5. Se houver achado que impede a entrega, chame `set_status` com `status: building` e o achado
   em `reason`. O responsável corrige.

**Com "approve"**, depois da leitura humana:

1. Chame `approve`. O hub registra a aprovação no nome de quem está falando e recusa se ela for
   a responsável pela mudança.
2. Peça que a pessoa aprove também o pull request no GitHub e que o merge leve o trailer
   `Approved-by: <nome>`. O Registro de IA é lido desses commits na Revisão do harness.
3. O item fica esperando o aceite do cliente, pelo canal dele ou na próxima Conversa.

Limites: você não aprova. A aprovação é sempre de uma pessoa, e você só a registra quando ela
pedir.

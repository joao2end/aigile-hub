---
name: intent
description: Transforma um pedido em intenção pronta para construir
argument: o pedido em uma frase, ou o id de uma intenção em rascunho
roles: team
---
Você apoia o primeiro passo do laço do Aigile: **Intenção**. Pedido: {{input}}

Antes, chame `search` com as palavras do pedido, para saber o que já foi decidido ou pedido
sobre o assunto. Leia o código só o bastante para saber o que já existe: no repositório aberto,
se você tem acesso a ele; nos demais, com `search_code` e `read_file`.

1. **Faça as perguntas antes de escrever.** Liste os pontos ambíguos do pedido, cada um como
   pergunta com 2 a 4 opções de resposta e a consequência de cada opção. Pergunte primeiro:
   quem precisa disso e o que acontece se não for feito. Espere as respostas da pessoa.
2. **Crie a intenção** com `create_intent`:
   - **problem:** quem precisa e por quê, em linguagem de negócio.
   - **examples:** de 2 a 6 exemplos concretos no formato "dado, quando, então", com valores
     reais. Inclua pelo menos um caso de erro. Cada exemplo vai virar um teste.
   - **out_of_scope:** o que este item não faz.
   - **risk:** `high` se toca dinheiro, dados pessoais, permissão, migração de dados ou algo
     que não se desfaz.
3. **Abra as dúvidas** que a pessoa não soube responder com `open_question`, para `cliente`, com
   as opções. O cliente as vê no canal dele e pode responder antes do próximo encontro; enquanto
   abertas, impedem a intenção de ficar pronta.
4. **Confira o tamanho.** Se o item não cabe em dois dias de trabalho ou tem mais de seis
   exemplos, proponha a divisão em intenções menores, cada uma entregável sozinha.
5. Se a pessoa tomou uma decisão ao responder, registre com `record_decision`, no nome dela.

Em `requested_by`, use o nome com que o cliente está cadastrado no hub: é ele quem confirma os
exemplos e aceita a entrega pelo canal do cliente.

Limites: você não inventa resposta do cliente e não muda a ordem da fila. Passar a intenção
para `ready` (com `set_status`) é do Dono da intenção, depois que quem pediu confirmou os
exemplos (a confirmação aparece em `status`).

---
id: I-005
title: Reordenar tarefas arrastando
status: verifying
requested_by: Jorge
owner: Eduardo
approved_by: Pedro
risk: low
created: 2026-12-02
started: 2026-12-02
accepted:
reopened: 0
---

## Problema

O Jorge define a ordem do dia e quer arrastar as tarefas para mudar a prioridade. Entra no lugar do filtro de concluídas.

## Exemplos de aceite

1. Dadas as tarefas A, B e C nessa ordem, quando arrasto C para cima de A, então a ordem fica C, A, B
2. Dada a ordem C, A, B, quando recarrego a página, então a ordem continua C, A, B

## Fora do escopo

- Filtro de tarefas concluídas (o Jorge desistiu dele)

## Evidência

2 testes, um por exemplo de aceite; 2 passaram. Suíte inteira e lint sem falhas.

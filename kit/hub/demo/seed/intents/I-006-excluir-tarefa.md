---
id: I-006
title: Excluir tarefa
status: verifying
requested_by: Jorge
owner: Eduardo
approved_by: Pedro
risk: low
created: 2026-12-04
started: 2026-12-04
accepted:
reopened: 0
---

## Problema

Tarefa que não faz mais sentido fica na lista e atrapalha. O funcionário precisa apagar.

## Exemplos de aceite

1. Dada a tarefa "Repor café", quando passo o mouse ou toco nela e clico no X, então ela some da lista
2. Dada uma lista com uma tarefa só, quando a excluo, então a lista fica vazia e o campo de entrada continua visível

## Fora do escopo

- Lixeira para recuperar tarefa excluída

## Evidência

2 testes, um por exemplo de aceite; 2 passaram. Suíte inteira e lint sem falhas.

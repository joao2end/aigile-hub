---
id: I-001
title: Criar tarefa
status: accepted
requested_by: Jorge
owner: Eduardo
approved_by: Pedro
risk: low
created: 2026-11-30
started: 2026-11-30
accepted: 2026-12-02
reopened: 0
---

## Problema

Os funcionários anotam as tarefas da loja em papel e esquecem. Precisam anotar no computador do balcão.

## Exemplos de aceite

1. Dado o campo vazio, quando digito "Repor café" e aperto Enter, então a tarefa aparece no fim da lista e o campo fica vazio
2. Dado o campo só com espaços, quando aperto Enter, então nenhuma tarefa é criada

## Fora do escopo

- Data e responsável por tarefa

## Evidência

2 testes, um por exemplo de aceite; 2 passaram. Suíte inteira e lint sem falhas.

---
id: I-003
title: Editar tarefa
status: accepted
requested_by: Diego
owner: Eduardo
approved_by: Pedro
risk: low
created: 2026-11-30
started: 2026-12-01
accepted: 2026-12-04
reopened: 0
---

## Problema

Tarefa anotada com erro tem de ser apagada e escrita de novo. O funcionário precisa corrigir o texto.

## Exemplos de aceite

1. Dada a tarefa "Repor cafe", quando dou duplo clique, corrijo para "Repor café" e aperto Enter, então o texto novo é salvo
2. Dada a tarefa em edição, quando apago todo o texto e aperto Enter, então a tarefa é excluída

## Fora do escopo

- Desfazer edição depois de salvar

## Evidência

2 testes, um por exemplo de aceite; 2 passaram. Suíte inteira e lint sem falhas.

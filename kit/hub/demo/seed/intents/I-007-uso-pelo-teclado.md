---
id: I-007
title: Uso pelo teclado
status: verifying
requested_by: Diego
owner: Pedro
approved_by: Eduardo
risk: low
created: 2026-12-04
started: 2026-12-04
accepted:
reopened: 0
---

## Problema

O computador do balcão fica sem mouse boa parte do dia. O Diego precisa usar o app só com o teclado.

## Exemplos de aceite

1. Dado o foco no campo de entrada, quando aperto Tab, então o foco vai para a primeira tarefa, com contorno visível
2. Dada uma tarefa com foco, quando aperto Espaço, então ela é marcada como feita
3. Dada uma tarefa com foco, quando aperto Delete, então ela é excluída

## Fora do escopo

- Atalhos de teclado configuráveis

## Evidência

3 testes, um por exemplo de aceite; 3 passaram. Suíte inteira e lint sem falhas.

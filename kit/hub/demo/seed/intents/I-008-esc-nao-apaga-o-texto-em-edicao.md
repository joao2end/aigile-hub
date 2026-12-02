---
id: I-008
title: ESC não apaga o texto em edição
status: building
requested_by: Diego
owner: Eduardo
approved_by:
risk: low
created: 2026-12-07
started: 2026-12-07
accepted:
reopened: 0
---

## Problema

O Diego editou uma tarefa, apertou ESC e perdeu o texto. Cancelar a edição tem de manter o texto original.

## Exemplos de aceite

1. Dada a tarefa "Repor café" em edição com o texto trocado para "Repor", quando aperto ESC, então a tarefa volta a mostrar "Repor café"
2. Dado o teste acima, quando roda antes da correção, então falha, reproduzindo o problema

## Fora do escopo

- Confirmação antes de cancelar

## Evidência



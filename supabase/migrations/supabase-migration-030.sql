-- Migration 030: escolher se a duração de um jogo de pneus entra na média
--
-- Quando uma troca fica sem registro, o intervalo entre as trocas registradas cobre dois jogos
-- e infla a média. "naMedia" fica na troca que começou o jogo:
--   null  = automático (entra se não passar do dobro da mediana daquele eixo na frota)
--   true  = entra na média mesmo assim
--   false = não entra (provável troca no meio que não foi registrada)

alter table public.tire_changes add column if not exists "naMedia" boolean;
comment on column public.tire_changes."naMedia" is 'Duração deste jogo (até a próxima troca do eixo) entra na média? null = automático, true = sim, false = não';

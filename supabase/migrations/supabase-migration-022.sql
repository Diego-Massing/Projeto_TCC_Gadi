-- Migration 022: fechamento do caminhão com mais de um motorista no mesmo período.
-- Guarda os ids de todos os fechamentos de motorista somados no custo do motorista.
-- "driverClosingId" continua com o primeiro, para os fechamentos antigos.

alter table public.truck_closings add column if not exists "driverClosingIds" jsonb;

# ADR-004 — BullMQ com Postgres como fonte da verdade

**Contexto.** Geração de sites, importação em massa, verificação DNS e thumbnails são longos, falíveis e precisam ser retomáveis.

**Alternativas.**
1. *Supabase Queues (pgmq) + pg_cron* — tudo no Postgres, menos infraestrutura; porém o worker continua necessário e o ecossistema de retries/concorrência/rate limit é menor.
2. *Serviço gerenciado (Inngest/Trigger.dev)* — ótimo DX, mas adiciona fornecedor e custos por execução.
3. *BullMQ + Redis* — maduro, retries, prioridades, rate limiter, flows, concorrência por fila; requisito do produto.

**Decisão.** BullMQ + Redis como **transporte**; o estado de negócio vive em `generation_jobs` (status, etapa atual, checkpoints).
- Produtor: insere o job no Postgres e então enfileira com `jobId = generation_jobs.id` (idempotente).
- Worker: sempre recarrega o estado do Postgres; cada etapa é idempotente e grava checkpoint.
- Reconciliador (job repetível): re-enfileira jobs `queued`/`running` sem heartbeat há > N minutos.
- Filas separadas por tipo (`generation`, `prospecting`, `domains`, `thumbnails`, `seo-audit`, `notifications`) com concorrência e rate limit próprios; limiter por organização para evitar *noisy neighbor*.

**Consequências.** Perda do Redis não perde trabalho; exige Redis TCP gerenciado (Upstash via HTTP não serve ao BullMQ de forma eficiente).

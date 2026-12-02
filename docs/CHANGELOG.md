# Registro de etapas

## Etapa 1 — Análise e arquitetura (2026-12-02)
- Repositório inspecionado: vazio (greenfield), sem dependências herdadas.
- Definidos: arquitetura de 3 apps (`web`, `sites`, `worker`) + pacotes compartilhados; modelo de dados multi-tenant com RLS; matriz RBAC; controles de segurança; estratégia de IA, filas, editor e publicação; riscos (Places ToS, LGPD, Instagram, WhatsApp opt-in, SSRF, XSS).
- Pendências para iniciar a Etapa 2: validação de ADR-006 (editor) e ADR-008 (hospedagem); projeto Supabase de desenvolvimento; provedor SMTP.

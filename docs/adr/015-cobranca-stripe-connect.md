# ADR-015 — Assinaturas dos sites com Stripe Connect

**Contexto.** A agência quer cobrar mensalidade pelos sites que vende: o cliente assina pela prévia, o site fica no ar com o pagamento em dia e sai do ar sozinho se deixar de pagar. O dinheiro é da agência (organização), não da plataforma.

**Alternativas.**
1. Uma conta Stripe da plataforma recebendo tudo e repassando: a plataforma vira intermediária financeira (repasse, nota, risco).
2. Cada organização colar a própria chave secreta do Stripe: guarda segredo de terceiros no banco e pede ao usuário para lidar com chaves.
3. **Stripe Connect (Accounts v2)**: a plataforma cria uma conta conectada por organização (`POST /v2/core/accounts`: `dashboard: full`, `responsibilities` de taxas e perdas com o Stripe, configuração `merchant` com cartão), e o cadastro (CPF/CNPJ, banco) é feito na página do Stripe (`/v2/core/account_links`). O Stripe não aceita mais criar contas pela API v1 em integrações novas.

**Decisão.** Alternativa 3.
- "Conectar Stripe" (admin) cria a conta e abre o *onboarding* hospedado pelo Stripe. Nenhum dado bancário passa pelo painel.
- O checkout é uma Checkout Session (modo assinatura) criada **na conta conectada**, com preço inline do plano e taxa de implantação opcional. Taxa da plataforma opcional (`STRIPE_PLATFORM_FEE_PERCENT`, padrão 0).
- O estado vem só do webhook (eventos de contas conectadas, assinatura verificada, idempotente por `stripe_events`). A organização é deduzida da conta conectada (`event.account`), nunca de metadados.
- O site no ar é calculado na leitura (`app.subscription_live`): ativa/em teste, ou com pagamento falho dentro da carência (`grace_days`, padrão 7). Sem cron: quando a carência vence, a próxima leitura já devolve o site suspenso. Cache de 60 s nos sites publicados.

**Chave secreta do Supabase no app web (exceção ao ADR-003).** O webhook e o checkout público não têm usuário logado, então o app web passa a ter `SUPABASE_SECRET_KEY` (`lib/supabase/admin.ts`, `server-only`). O cliente admin só é usado nessas rotas e chama apenas RPCs `billing_*`, executáveis exclusivamente por `service_role`, que validam a conta conectada e a organização no banco. Tudo o mais continua com o JWT do usuário e RLS.

**Consequências.**
- O dono da plataforma ativa o Connect uma vez e cadastra as chaves na hospedagem. Sem elas, a cobrança fica indisponível (o resto do app funciona).
- Confirmação de pagamento não publica o site sozinha: se o protótipo não estiver publicado, o card vai para "Convertido" e alguém publica.
- Evento perdido: o Stripe reenvia por até 3 dias, e "Atualizar do Stripe" na página de assinaturas sincroniza na hora.

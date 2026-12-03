# Geração de protótipos no computador local (Windows)

> **Sem configurar nada:** no lead, **Site → Criar site com modelo pronto** monta o site na hora com os dados reais do lead e um layout do segmento. Não usa IA, chave de API, Redis nem worker, e não tem custo. O passo a passo abaixo serve só para a geração **com IA**, que escreve textos e identidade sob medida.

A geração roda no **worker** (`apps/worker`), que consome a fila no **Redis** e chama o provedor de IA: **Claude (Anthropic)**, pago, ou **OpenRouter**, que tem modelos gratuitos para testes. O app web só enfileira e mostra o progresso. Sem worker online com a chave da Anthropic, a página do lead informa que o gerador está indisponível.

## 1. Redis
Escolha uma opção:
- **Memurai** (Redis para Windows, edição Developer gratuita): instale e ele roda como serviço na porta 6379.
- **Docker Desktop**:

  ```powershell
  docker run -d --name redis -p 6379:6379 --restart unless-stopped redis:7
  ```

- **WSL (Ubuntu)**: `sudo apt install redis-server`, depois `sudo service redis-server start`.

## 2. Chaves
Cada chave vai **só** nos arquivos `.env.local`. Esses arquivos ficam fora do Git: nunca commite e nunca cole as chaves em chats.

| Chave | Onde obter |
|---|---|
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API Keys → Secret keys (`sb_secret_…`). Ela ignora RLS, por isso fica **apenas** no worker. |
| `OPENROUTER_API_KEY` (grátis) | openrouter.ai → entrar → Keys → Create Key. Não precisa de cartão para os modelos gratuitos. |
| `ANTHROPIC_API_KEY` (pago) | console.anthropic.com → API Keys |
| `PEXELS_API_KEY` (grátis, opcional) | pexels.com → criar conta → pexels.com/api → Your API Key. Liga fotos e vídeos reais nos sites; sem ela, as imagens ficam como placeholder. |

Basta **uma** das chaves de IA. `apps/worker/.env.local` (copie de `apps/worker/.env.example`) para testar de graça:

```env
SUPABASE_URL=https://SEU-PROJETO.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...
REDIS_URL=redis://127.0.0.1:6379
OPENROUTER_API_KEY=sk-or-v1-...
OPENROUTER_MODEL=openrouter/free
PEXELS_API_KEY=...
```

Para o **modelo pronto** (sem IA) também ter fotos, coloque a mesma `PEXELS_API_KEY` em `apps/web/.env.local`.

Com `ANTHROPIC_API_KEY` no lugar da chave do OpenRouter, a geração usa o Claude. Se as duas estiverem preenchidas, vale a Anthropic; para forçar o OpenRouter, use `AI_PROVIDER=openrouter`.

### Escolher o modelo
No diálogo **Gerar site com IA** aparece o campo **Modelo de IA** (só quando o worker usa o OpenRouter). A lista vem do OpenRouter na hora, com os recomendados para sites no topo, os gratuitos e os pagos com preço. "Padrão do worker" usa o `OPENROUTER_MODEL`.

- **Melhor qualidade:** Claude Sonnet (pago, alguns centavos por site).
- **Melhor custo-benefício:** Gemini Flash ou GPT mini (pagos, frações de centavo por etapa) — quase nunca erram o formato.
- **Grátis:** o gratuito recomendado da lista, ou `openrouter/free`. Funcionam, mas falham com mais frequência nas etapas longas (textos e estrutura). Se a geração falhar com "não produziu um conteúdo válido", use **Tentar com outro modelo** no painel do lead: as etapas concluídas são reaproveitadas e só as que faltam usam o novo modelo.

Modelos pagos precisam de créditos na conta do OpenRouter (openrouter.ai → Credits). A mesma chave serve para todos os modelos.

### A IA não aparece no lead?
O card **Site** do lead mostra o motivo (para admin e gestor). Os mais comuns:
- a chave foi colocada em `apps/web/.env.local`: ela vai em `apps/worker/.env.local`;
- o worker não iniciou (veja o terminal do `pnpm dev`) ou foi iniciado antes de colocar a chave: reinicie;
- o Redis está desligado ou o `REDIS_URL` do web é diferente do worker.

### Sobre os modelos gratuitos do OpenRouter
- `openrouter/free` escolhe, a cada etapa, um modelo gratuito que suporte resposta estruturada. Para fixar um modelo, copie um id terminado em `:free` em openrouter.ai/models.
- Custo zero: o orçamento de IA da organização não é consumido.
- Limite diário: contas sem créditos têm poucas dezenas de requisições gratuitas por dia, e cada site usa de 7 a 15 (mais quando o modelo erra o formato e o pipeline pede correção). Dá para alguns sites por dia.
- A qualidade é menor que a do Claude e varia de modelo para modelo. Algumas gerações podem falhar com "o modelo não produziu um conteúdo válido"; tente de novo ou fixe outro modelo.
- As diretrizes de IA da organização são enviadas do mesmo jeito.

Em `apps/web/.env.local`, acrescente o mesmo Redis:

```env
REDIS_URL=redis://127.0.0.1:6379
```

## 3. Diagnóstico
```powershell
pnpm worker:diagnose
```
O comando confere as variáveis, o Redis, a chave secreta do Supabase e a chave e o modelo do provedor de IA (OpenRouter ou Anthropic), sem alterar dados. Cada problema vem com a correção sugerida.

Para validar a geração de ponta a ponta sem gravar no banco (com o Claude consome cerca de US$ 1–3; com modelo gratuito do OpenRouter não tem custo, mas usa o limite diário):

```powershell
pnpm worker:diagnose --gerar-teste
```
O site gerado é salvo em `apps/worker/generation-test.json`.

## 4. Rodar
Em dois terminais:

```powershell
pnpm --filter @leadstudio/web dev
pnpm --filter @leadstudio/worker dev
```

Depois, em **Leads → um lead → Site → Gerar site com IA**. O progresso aparece em tempo real e o protótipo fica em **Protótipos**. Em **Integrações**, o "Worker de IA" aparece como online.

## Problemas comuns
- **"O gerador de sites está indisponível"**: o worker não está rodando, falta a chave do provedor de IA (`OPENROUTER_API_KEY` ou `ANTHROPIC_API_KEY`) ou o `REDIS_URL` do web é diferente do usado pelo worker.
- **Orçamento atingido**: cada organização tem um orçamento mensal de IA (padrão US$ 20), alterável via SQL.
- **"Limite de requisições do OpenRouter atingido"**: o limite diário dos modelos gratuitos acabou. Espere o dia seguinte ou adicione créditos no OpenRouter.
- **Job parado em "na fila"**: o worker re-enfileira jobs órfãos a cada 60 s; confira o terminal do worker.

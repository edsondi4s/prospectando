# Geração de protótipos no computador local (Windows)

> **Sem configurar nada:** no lead, **Site → Criar site com modelo pronto** monta o site na hora com os dados reais do lead e um layout do segmento. Não usa IA, chave de API, Redis nem worker, e não tem custo. O passo a passo abaixo serve só para a geração **com IA**, que escreve textos e identidade sob medida.

A geração roda no **worker** (`apps/worker`), que consome a fila no **Redis** e chama o **Claude**. O app web só enfileira e mostra o progresso. Sem worker online com a chave da Anthropic, a página do lead informa que o gerador está indisponível.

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
| `ANTHROPIC_API_KEY` | console.anthropic.com → API Keys |
| `SUPABASE_SECRET_KEY` | Supabase → Project Settings → API Keys → Secret keys (`sb_secret_…`). Ela ignora RLS, por isso fica **apenas** no worker. |

`apps/worker/.env.local` (copie de `apps/worker/.env.example`):

```env
SUPABASE_URL=https://SEU-PROJETO.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...
REDIS_URL=redis://127.0.0.1:6379
ANTHROPIC_API_KEY=sk-ant-...
```

Em `apps/web/.env.local`, acrescente o mesmo Redis:

```env
REDIS_URL=redis://127.0.0.1:6379
```

## 3. Diagnóstico
```powershell
pnpm worker:diagnose
```
O comando confere as variáveis, o Redis, a chave secreta do Supabase e a chave e o modelo da Anthropic, sem alterar dados. Cada problema vem com a correção sugerida.

Para validar a geração de ponta a ponta sem gravar no banco (consome cerca de US$ 1–3 de créditos):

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

Depois, em **Leads → um lead → Site → Gerar site**. O progresso aparece em tempo real e o protótipo fica em **Protótipos**. Em **Integrações**, o "Worker de IA" aparece como online.

## Problemas comuns
- **"O gerador de sites está indisponível"**: o worker não está rodando, falta a `ANTHROPIC_API_KEY` ou o `REDIS_URL` do web é diferente do usado pelo worker.
- **Orçamento atingido**: cada organização tem um orçamento mensal de IA (padrão US$ 20), alterável via SQL.
- **Job parado em "na fila"**: o worker re-enfileira jobs órfãos a cada 60 s; confira o terminal do worker.

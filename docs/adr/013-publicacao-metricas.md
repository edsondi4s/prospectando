# ADR-013 — Publicação no mesmo app, por host, e métricas próprias

**Status: aceito (2026-12-06).** Complementa ADR-007 e ADR-008 enquanto a hospedagem não é contratada.

## Contexto
Depois do protótipo, o site precisa ir ao ar num endereço próprio, aceitar o domínio do cliente e mostrar métricas (visitantes agora, origem, mapa de calor) para a agência apresentar ao cliente. A hospedagem e o domínio dos sites ainda não foram escolhidos, e a solução precisava funcionar localmente.

## Decisão
1. **Um app, dois mundos por host.** `apps/web` serve o painel e os sites. O `proxy.ts` classifica o host:
   - host de `NEXT_PUBLIC_APP_URL` → painel;
   - `<endereço>.SITES_ROOT_DOMAIN` → site pelo subdomínio;
   - qualquer outro host → domínio personalizado (procurado no banco).

   As requisições de site são reescritas para `/sites/<chave>` sem o cabeçalho `Cookie`, com CSP própria e cabeçalhos próprios. `/sites` no host do painel dá 404. Em desenvolvimento, `endereco.localhost:3000` funciona sem DNS.
2. **Isolamento.** `SITES_ROOT_DOMAIN` precisa ser um domínio registrável diferente do painel. Pixels e scripts dos clientes rodam só nessa origem, nunca junto da sessão do painel.
3. **Snapshot publicado.** Publicar cria uma versão `publish` (documento, configurações, pixels e scripts aprovados). O site serve essa versão, nunca o rascunho. O banco expõe ao papel anônimo só `public_site` e `domain_is_served`.
4. **Domínios.** A verificação de posse usa o TXT `_leadstudio.<domínio>` = `leadstudio-verify=<token>`. Quando configurados, também confere o apontamento: CNAME para `SITES_CNAME_TARGET` ou A para `SITES_A_RECORDS`. Quem verifica é o worker (a cada 30 s para pedidos pendentes). O SSL fica com o proxy de borda: no Caddy, on-demand TLS com `ask` em `/api/tls/allowed`; em Vercel ou Cloudflare, o domínio também é adicionado lá.
5. **Métricas próprias, sem cookies.**
   - O script do site envia eventos para `/ls-collect` (mesma origem): visita, tempo visível, rolagem, cliques com posição e conversões (WhatsApp, telefone, e-mail, mapa, formulário, botão de contato).
   - O visitante é `sha256(sal diário + IP + navegador + site)`, truncado. O IP não é guardado e o sal é apagado depois de dois dias.
   - O banco agrega em `site_insights` e `site_heatmap`. A retenção é de 13 meses (`purge_site_analytics`, rodado pelo worker).

## Consequências
- Trocar de hospedagem não muda o código, só a borda (wildcard do domínio dos sites + TLS dos domínios do cliente).
- **As métricas podem ser forjadas.** A coleta é pública: alguém pode enviar eventos falsos. Isso é mitigado com limites por IP (240/min) e por visitante (600/h), lotes de no máximo 25 eventos, descarte de robôs e checagem de origem, mas os números não servem como prova contábil.
- Visitantes com bloqueador de rastreamento não são contados.
- A cidade só aparece se a borda informar a geolocalização (cabeçalhos da Vercel ou da Cloudflare).

# ADR-011 — Prospecção e mapa com OpenStreetMap

**Status:** aceito (2026-12-02). Substitui a versão anterior (Google Places + Google Maps JS).

## Contexto
A prospecção usava o Google Places (Text Search New), que exige conta de faturamento com cartão, chave de servidor e custo por requisição (SKU Enterprise, ~US$ 35/1.000 acima da faixa gratuita). Os termos do Google também proíbem exibir resultados do Places em mapas de terceiros e restringem o armazenamento dos dados. O dono do produto pediu uma solução 100% gratuita e sem chave.

## Decisão
- **Busca de empresas**: Overpass API (dados do OpenStreetMap). Termo do usuário → tags do OSM por um catálogo de nichos em português (`packages/core/src/osm.ts`, `NICHE_CATALOG`) + busca pelo nome (regex sem acento, com escape), limitada a chaves de estabelecimento (`shop`, `amenity`, `craft`, `office`, `healthcare`, `tourism`, `leisure`).
- **Região digitada**: geocodificada pelo Nominatim (Brasil, `featureType=settlement`); a busca usa a caixa da região. Regiões com mais de ~1,2° de lado (estados) são recusadas.
- **Autocomplete da região**: cidades e estados pela API de localidades do IBGE (lista em memória no servidor) e CEP pelo ViaCEP; nunca pelo Nominatim, cuja política proíbe autocomplete. Cidade escolhida → limite administrativo do OSM por `IBGE:GEOCODIGO` (com fallback para o Nominatim); estado → `ISO3166-2` (`BR-XX`), só com nicho do catálogo; CEP → centro do bairro com raio de 2 km.
- **Centro + raio** (clique no mapa ou CEP): até 50 km; tem prioridade sobre o texto. Na consulta o círculo vira uma caixa (filtro espacial mais barato, indexado) e o corte exato pela distância é feito no servidor; `around:` era mais lento.
- **Mapa sincronizado**: cidade ou estado escolhido é localizado no Nominatim (uma consulta estruturada por escolha, com cache e contorno simplificado) e o contorno aparece no mapa; região digitada mostra a caixa consultada após a busca.
- **Mapa**: removido em 2026-12-02 (instabilidade das instâncias públicas do OSM); a busca usa só nicho, região (lista do IBGE, texto ou CEP) e quantidade de leads. O componente Leaflet está no histórico do Git para quando voltar.
- **Pontuação v2** (`SCORE_VERSION = 2`): sem website 50 / só rede social 35, telefone 25, e-mail 15, endereço 10. Usa apenas colunas do lead, para que a edição manual recalcule o mesmo valor (o OSM não tem avaliações).
- **Banco**: provedor `openstreetmap` no enum `lead_source`; uso `osm.search` com custo 0; a quota mensal por organização continua valendo; procedência sem expiração (ODbL não exige); e-mail importado quando válido.

## Uso justo das instâncias públicas
- Nominatim: no máximo 1 requisição/s por processo (fila + intervalo de 1,1 s), cache de 24 h, `User-Agent` identificando o app.
- Overpass: `timeout:25`, `maxsize` 32 MB, até 400 elementos, 100 exibidos (os mais promissores). Nichos do catálogo usam filtros de valor exato (indexados); a busca pelo nome (regex) só roda para termos fora do catálogo e apenas sobre estabelecimentos já restritos à área. Uma regex no nome como primeiro filtro varre o índice global e estoura o tempo.
- Instâncias públicas em sequência quando uma está sobrecarregada (timeout, 429, 5xx): overpass-api.de → overpass.private.coffee → overpass.kumi.systems. Com `OVERPASS_URL`, só ela é usada.
- Consulta pede `timeout:20` ao Overpass e o cliente espera 35 s (margem para a fila do servidor); se uma instância não responder em 6 s, a próxima começa em paralelo e a primeira resposta vence (as demais são canceladas). Falhas registram no log a URL, o código, o status e o tempo de cada tentativa.
- Resultado da mesma consulta reaproveitado por 10 min; instância que falha (timeout, 429, 5xx) vai para o fim da fila por 3 min.
- Sem resposta da instância no prazo = "servidores sobrecarregados" (não é culpa da consulta); só o aviso do próprio Overpass de consulta pesada pede para reduzir a área.
- Quantidade de leads escolhida pelo usuário (10–100): o Overpass recebe só 4× esse número (mín. 40, máx. 400) para ordenar os mais promissores.
- Rate limit por usuário (30 buscas / 10 min) e quota mensal por organização; buscas que falham no OSM não contam na quota.
- Para volume alto: instâncias próprias ou contratadas via `OVERPASS_URL` / `NOMINATIM_URL` (somente https), e um provedor de tiles no lugar de `tile.openstreetmap.org`.

## Consequências
- Sem custo e sem chave. Cobertura depende do mapeamento colaborativo: em geral, menos telefones e sites cadastrados que no Google, e nenhuma avaliação.
- **Atribuição obrigatória** (ODbL): "© colaboradores do OpenStreetMap" no mapa e na lista de resultados.
- Banco derivado: o uso interno é livre; distribuir publicamente um banco derivado dos dados do OSM exige a mesma licença (ODbL share-alike).
- Leads antigos com origem `google_places` continuam válidos.

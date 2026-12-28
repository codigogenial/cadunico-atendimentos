# QA — Apontamento de Atendimentos (CRAS / CadÚnico Carnaubal)

Este documento explica como o sistema é testado, como rodar os testes e como fazer o teste de
aceitação depois de publicar. No fim há a lista de bugs encontrados.

> **Versão 5.1 (28/12/2026):** cadastro de usuários pelo app (Edge Function `admin-usuarios`, senha provisória exibida
> uma vez, "Gerar nova senha provisória") e troca obrigatória da senha no primeiro acesso (`perfis.trocar_senha`,
> RPC `senha_trocada`). Teste do banco, aplicação e aceitação por papel em **3.4**. Passada final do frontend v5/v5.1
> (contrato cliente × servidor) em **3.5**.
>
> **Versão 5 (28/12/2026):** ausências e feriados descontados da meta, mês encerrado com motivo e auditoria,
> metas só por RPC (e por grupo), Relatório Mensal, "Precisa de atenção", Melhorias e Novidades, registro de
> backups e usuário técnico do keepalive. Teste do banco em **3.1** (`supabase/tests/v5_test.sql`), passo a
> passo de aplicação em **3.2** e aceitação manual por papel em **3.3**.
>
> **Versão 3 (28/12/2026):** NIS, endereço e ações realizadas obrigatórios; nome do RF sem números;
> contato só com dígitos (máscara); cronômetro sem "Zerar", com pausa automática às 11:30 e às 17:00
> (horário de Fortaleza) e descarte do cronômetro de outro dia; "Meu perfil" com foto, @usuário e
> telefone; foto (ou iniciais) no cartão, na barra lateral e na Administração (em cartões). O roteiro
> de aceitação da v3 está na **seção 4**; o da v2 continua valendo na seção 5.
>
> **Ajustes da v3 (28/12/2026):** "Descartar este tempo" no cronômetro pausado (P15), aviso "Complete seu
> perfil" (P16), barra lateral recolhida corrigida (logo centralizado, sem o × fora da gaveta, cabeçalho
> alinhado com a barra do topo) e crédito "Desenvolvido por Código Genial" (barra lateral e login).
> Roteiro em 4.1 (itens 11–13), 4.3 (itens 6–8) e 4.7.
>
> **Versão 2 (28/12/2026):** tema claro/escuro, datas sempre em dd/mm/aaaa, cronômetro do tempo
> gasto, edição só pelo admin, solicitações de correção, painel com tempo e novo layout com
> barra lateral. O roteiro de aceitação da v2 está na **seção 5**.

## 1. Estratégia

| Camada | O que é testado | Ferramenta | Onde |
|---|---|---|---|
| Regras puras do frontend | NIS (dígito verificador), código familiar, CSV (BOM, `;`, CRLF, aspas, **injeção de fórmula**), datas (fuso local, dd/mm/aaaa ↔ ISO, máscara, bissexto), cronômetro (pausa, relógio voltando, 12 h, leitura defensiva do localStorage), duração hh:mm:ss, correções (só campos alterados, tipos só se mudaram, atual × proposto, snapshot), tempo do painel sem dupla contagem, tema e saudação | Vitest | `web/tests/*.test.ts` |
| Camada de dados | RPCs `salvar_atendimento`, `solicitar_correcao`, `cancelar_correcao`, `revisar_correcao`, `excluir_atendimento` (nomes dos parâmetros), paginação | Vitest + mock do Supabase | `web/src/lib/dados.test.ts` |
| Componentes | `CampoData` (digitar, colar, apagar, corrigir só o dia, datas inexistentes, limite), `FormAtendimento` (cronômetro: iniciar/pausar/retomar/zerar, recarga, troca de usuário, outra aba, Salvar e novo), `MeusAtendimentos` + `FormCorrecao`, `Correcoes` (aprovar/rejeitar, snapshot, atendimento excluído), `Painel` (tempo total/médio, CSV), `App` (menus por papel, tema, saudação, gaveta do celular com Esc e foco) | Vitest + Testing Library + jsdom | `web/src/**/*.test.tsx` |
| Regras v3 | nome do RF, contato, telefone/@usuário, pausas 11:30/17:00 em qualquer fuso do aparelho, descarte de outro dia, validação só do que mudou (correção e edição do admin), foto (recorte, tipos, tamanho) | Vitest | `web/tests/nomeContato.test.ts`, `perfil.test.ts`, `cronometroPausas.test.ts` |
| Componentes v3 | `Cronometro` (pausa automática com aba aberta, fechada e suspensa; sem Zerar), `MeuPerfil` (obrigatórios, máscara, @ duplicado, upload/remoção com Storage mockado, seletor de foto pelo teclado), `Avatar` (URL assinada com cache, volta às iniciais se falhar), `FormAtendimento` (edição do admin em registro antigo), `FormCorrecao` (contato antigo em texto livre) | Vitest + Testing Library | `web/src/**/*.test.tsx` |
| Segurança no banco (RLS) | anon, funcionário, coordenador, admin, inativo, sem CRAS, RPCs, cronômetro, correções; v3: obrigatórios, nome/contato, perfil, bucket `avatares` | SQL puro com asserções | `supabase/tests/rls_test.sql` |
| Banco v4/v5 | metas só por RPC, mês encerrado/carência, feriados, ausências (CID, própria, outro CRAS), auditoria imutável, `dias_disponiveis`/`desempenho_metas` (154,55), `resumo_mensal(_equipe)`, `alertas_gestao`, melhorias, versões/novidades, `registros_operacao`, keepalive, grants | SQL puro com asserções (SQLSTATE `QA001`) | `supabase/tests/v5_test.sql` |
| Banco v5.1 | `trocar_senha` (só admin liga; o próprio só desliga pela RPC e só depois de trocar a senha de fato), `senha_trocada`, RPCs só de `service_role` (autor admin ativo sem senha provisória, validações, atomicidade, sessões encerradas), `auditoria_usuarios` imutável, grants | SQL puro com asserções (`QA001`) | `supabase/tests/v5_1_test.sql` |
| Contrato cliente × servidor (v5/v5.1) | **toda** chamada `.rpc('nome', {p_...})` do front e da Edge Function existe nas migrations com exatamente esses parâmetros e sem faltar obrigatório; RPCs internas/`service_role` nunca chamadas pelo navegador; mensagens das RPCs repassadas em português; banco sem v5 → aviso "ainda não foi atualizado para a versão 5"; banco sem v5.1 → perfil carregado sem `trocar_senha` | Vitest (análise estática das migrations via `import.meta.glob`) | `web/tests/contratoRpc.test.ts`, `web/tests/v5Erros.test.ts` |
| Aceitação | fluxos reais com cada papel, no site publicado | roteiro manual | seções 3.4 (v5.1), 3.3 (v5), 3A (v4), 4 (v3) e 5 (v2) |

Princípios:

- **A segurança está no banco.** O frontend só esconde botões. Por isso o teste SQL de RLS é o mais importante.
- **Nenhum teste usa rede.** O Supabase é sempre mockado nos testes do frontend.
- **Custo zero.** Só ferramentas gratuitas (Vitest, Testing Library e jsdom, como devDependencies em `web/`).

## 2. Testes automáticos do frontend

Pré-requisito: Node.js 20 ou mais novo.

```bash
cd web
npm install        # só na primeira vez
npm test           # roda todos os testes (vitest run)
npm run build      # checagem de tipos + build de produção
```

Resultado esperado (28/12/2026, v5.1): `Test Files 42 passed`, `Tests 452 passed` e build sem erros.

Para rodar um arquivo só: `npx vitest run tests/csv.test.ts`. Para modo observação: `npx vitest`.

Os testes de componente usam `// @vitest-environment jsdom` no topo do arquivo, por isso
`vite.config.ts` continua com `environment: 'node'` por padrão.

> Windows + Git Bash: se aparecer `Vitest failed to find the runner` em todos os arquivos, rode
> os testes pelo PowerShell ou pelo terminal do VS Code. O erro vem da letra do disco
> (`c:` × `C:`) no caminho, e não dos testes.

## 3. Teste de segurança no banco (RLS)

Arquivo: `supabase/tests/rls_test.sql`.

1. Abra o painel do Supabase → **SQL Editor** → **New query**.
2. Cole **todo** o conteúdo do arquivo e clique em **Run**.
3. Leia o resultado:
   - **Passou:** aparece `Success. No rows returned`, sem nenhum erro.
   - **Falhou:** aparece um erro que começa com `FALHA [n]` e diz o que vazou (por exemplo, `FALHA [8] coordenador vê 3 atendimento(s) de outro CRAS`). Mande essa mensagem para quem mantém o sistema.

Sobre o script:

- Tudo roda entre `begin;` e `rollback;`. **Nenhum dado de teste fica gravado.** Mesmo quando dá
  erro, a transação é abortada e nada é salvo.
- Ele cria os próprios CRAS (`QA CRAS 1/2`), tipos (`QA TIPO 1/2`) e 7 usuários `qa.*@teste.invalid`.
  Não depende do seed e não altera dados reais.
- Para simular cada papel, ele faz o mesmo que o PostgREST faz em cada requisição:
  `set local role authenticated; set local request.jwt.claims = '{"sub":"...","role":"authenticated"}'`.
- O passo 0 usa `ALTER TABLE ... DISABLE TRIGGER` para criar um atendimento "de 3 dias atrás".
  Isso trava a tabela `atendimentos` por um instante. Prefira rodar fora do horário de atendimento.
- **Agora exige as 4 migrations** (`init` + `seguranca` + `v2` + `v3`). Sem a v3 ele para logo no
  início com `FALHA [0] migration v3 não aplicada`.
- A seção 15 (v3) cria mais usuários `qa.v3*@teste.invalid`, o `QA CRAS V3`, o `QA TIPO V3` e um bucket
  temporário `qa_outro_v3`; no Storage só mexe em arquivos `a3000000-.../` (tudo desfeito no ROLLBACK).
  Ela também desliga por um instante o trigger `perfis_normaliza` (para provar que o índice único e os
  CHECKs funcionam sozinhos).
- Storage no Supabase real: o script liga `storage.allow_delete_query` só na transação, porque versões
  recentes do Supabase bloqueiam DELETE direto em `storage.objects`. Se mesmo assim aparecer um erro que
  **não** começa com `FALHA` e fala de `storage.prefixes` ou "Direct deletion from storage tables", é
  limitação do SQL direto no Storage, não falha de política: confira o bucket pelo app (seções 4.0, 4.1 e 4.6).

Cenários cobertos:

| # | Cenário |
|---|---|
| 0 | o trigger cria o perfil como `funcionario`, sem CRAS e ativo |
| 1 | anon não lê nenhuma tabela, não executa RPC, não insere e não altera |
| 2 | funcionário só vê os próprios atendimentos, os vínculos de tipo deles e o próprio perfil |
| 3 | funcionário não forja `funcionario_id`/`cras_id`, não usa data futura, não escreve em tipos nem em CRAS |
| 4 | funcionário não altera o próprio papel, CRAS, situação ou e-mail; não altera perfil de colega; **pode** alterar o próprio nome |
| 5–6 | (v2) funcionário não edita nem exclui atendimento, **nem o próprio de hoje** |
| 7 | a RPC `relatorio_atendimentos` devolve ao funcionário só os dados dele |
| 8 | coordenador vê só o CRAS dele; não edita, não exclui, não muda papel de ninguém |
| 9 | perfil inativo perde todo o acesso; perfil sem CRAS não registra |
| 10 | admin vê tudo, altera papel, renomeia CRAS, edita atendimento antigo via `salvar_atendimento` e exclui via `excluir_atendimento` (o UPDATE/DELETE direto foi revogado até para o admin) |
| 11 | `salvar_atendimento`: dono/CRAS forçados, ao menos 1 tipo, anon e inativo não executam |
| 12 | não-admin não edita por nenhum caminho: UPDATE/DELETE/INSERT direto, RPC com `p_id`, função interna, `excluir_atendimento`; o trigger barra mesmo sem RLS |
| 13 | cronômetro: `fim_em` definido pelo servidor; recusa início no futuro, início há mais de 12 h, duração maior que o tempo decorrido, 0 s, mais de 12 h e início sem duração; admin informa tempo livre; `tempo_total_segundos` no relatório |
| 15 (v3) | **obrigatórios** (NIS 11 dígitos, endereço, ações) na inserção, na edição do admin e no pedido de correção; registro antigo sem eles continua válido e aceita aprovação de outro campo; o trigger recusa esvaziar; **nome do RF** sem números e com 3 letras; **contato** só dígitos (10/11), texto livre antigo não bloqueia edição de outro campo; **relógio do aparelho** até 10 min adiantado aceito com início ajustado (P8); **excluir** rejeita os pedidos pendentes (P9); **perfil**: telefone/@usuário/foto normalizados e validados, @ único sem diferenciar maiúsculas (também sem o trigger), funcionário não muda papel/CRAS/e-mail nem perfil alheio, inativo não edita, admin edita tudo, cadastro com @ inválido/duplicado nunca bloqueia; **Storage** `avatares`: privado, 1 MB, jpeg/png/webp; funcionário lê **só a própria** foto, coordenador lê as do **seu** CRAS (não as de outro), admin lê todas; gravação só em `<uid>/avatar.jpg\|png\|webp` (recusa `avatar2.jpg`, `x.html`, subpasta, `..`, pasta alheia, outro bucket e renomear para fora do padrão — inclusive para o admin); inativo e anon não leem nem gravam; **grants** (nenhuma função para anon) |
| 14 | solicitações: só o dono (ou coordenador do CRAS) pede; 1 pendente por atendimento; campos proibidos (`cras_id`, `funcionario_id`, `fim_em`), NIS/data/tipos inválidos; cancelar só pendente e só a própria; colega e coordenador de outro CRAS não veem; só admin revisa; aprovar aplica alteração ou exclusão; rejeitar exige justificativa; histórico com snapshot fica visível depois da exclusão; **pedido cujo atendimento o admin excluiu direto não pode ser aprovado, só rejeitado** |

O script foi validado localmente num Postgres embarcado (PGlite) que simula o Supabase (papéis
`anon`/`authenticated`, schema `auth`, `auth.uid()` lendo `request.jwt.claims`), com
`init + seguranca + v2 + v3 + seed`, com a v3 aplicada duas vezes (idempotência): **50 blocos OK, nenhuma
falha, contagens iguais antes e depois (sem sujeira)**. Teste de mutação: com as políticas antigas do
Storage (que deixavam gravar qualquer nome na própria pasta) o script falha em `[s2b]`, como esperado.

**Depois da v5** o `rls_test.sql` continua valendo **sem mudanças de lógica** (só o cabeçalho foi atualizado):
validado com `init + seguranca + v2 + v3 + v4 + v5 (2x) + seed + seed_v5_novidades (2x)` e também sobre um banco
com dados "de produção" simulados (atendimentos, metas, feriados, versões v5–v7) — termina sem falhas e sem sujeira.
Rode **os dois** scripts depois de aplicar a v5 (seção 3.2).

## 3.1 Teste da v5 no banco (`supabase/tests/v5_test.sql`)

Mesmo jeito de usar do `rls_test.sql`: SQL Editor → **New query** → cole **todo** o arquivo → **Run**.

- **Passou:** `Success. No rows returned` (no psql/CLI a última mensagem é `OK [fim] ...`).
- **Falhou:** erro começando com `FALHA [rótulo]` (SQLSTATE `QA001`) dizendo o que deu errado, por exemplo
  `FALHA [au4] deveria ter falhado: select public.salvar_ausencia(...)`. Mande a mensagem inteira para quem mantém o sistema.
- Exige `init + seguranca + v2 + v3 + v4 + v5` **e** o `seed_v5_novidades.sql`; sem eles para no passo 0
  (`FALHA [0] migration v5 não aplicada` / `FALHA [0] seed_v5_novidades.sql não aplicado`).
- Tudo entre `begin;` e `rollback;`: **nada fica gravado**, nem quando falha. Usa dados próprios: CRAS/tipos
  `QA V4 ...`/`QA V5 ...`, usuários `qa.v4.*@teste.invalid` e `qa.v5.*@teste.invalid`, versões fictícias `v906`–`v909`.
- **Datas:** as regras da v5 dependem de `public.hoje()` (mês encerrado, carência até o dia 5, projeção, alertas). O
  script troca `public.hoje()` por uma data fixa com `create or replace function` **dentro da transação** — só a sessão do
  teste enxerga a troca; as outras sessões (o site) continuam com a data real, e o `rollback` devolve a função original.
  Os cenários usam o calendário de **2082–2084**, idêntico ao de 2026–2028 (ciclo de 28 anos: mesmos dias da semana e anos
  bissextos). Assim os números do contrato valem (meta 200 com férias 05–09/10 → **154,55**) e o teste **não colide** com
  feriados, atendimentos, metas ou versões reais, qualquer que seja o dia em que rodar.
- Usa `ALTER TABLE ... DISABLE TRIGGER` em `atendimentos`, `metas` e `melhoria_eventos` (trava essas tabelas por alguns
  segundos, até o rollback). **Rode fora do expediente.**
- Se aparecer um erro que **não** começa com `FALHA` (ex.: `permission denied` ao desligar trigger ou ao apagar em
  `auth.users`), é limitação de privilégio do SQL Editor, não falha das regras: anote e avise.

| Bloco | O que confere |
|---|---|
| A `[anon] [f] [c] [k] [r] [i] [a]` | metas da v4 **só por RPC**: escrita direta recusada (`permission denied`) até para o admin e mesmo sem o trigger; coordenador só o seu CRAS, não a própria meta, não move meta; validações (alvo, indicador, observação, mês); excluir = desativar; `desempenho_diario/horario` no escopo e limite de 366 dias |
| A `[u] [g]` | índice único/check de dia 1; **perfil com meta não pode ser apagado — nem excluindo o usuário no Auth** (`[u4]`); grants da v4 ajustados |
| `[fx] [anon] [k] [i]` | auditoria do SQL Editor (`autor null`, motivo `(SQL Editor)`); anon sem nada; **usuário técnico do keepalive**: só `hoje()`, nenhuma linha, toda RPC recusa ou volta vazia; coordenador inativo sem acesso |
| `[pe]` | `periodo_encerrado`: meta fecha no dia 1; ausência/feriado no dia 5 (carência, testada nos dias 5 e 6) |
| `[fe]` | feriados: só admin; duplicidade `23505`; por CRAS; meio período; desativar; validações; mês encerrado só com motivo (auditado); `copiar_feriados_ano` só recorrentes, sem duplicar |
| `[au-a] [au-c] [au-f] [au-k]` | ausências: admin registra (inclusive do coordenador e em mês encerrado com motivo); coordenador **não registra a própria** nem de outro CRAS; **CID/observação em saúde recusadas**; sobreposição; meio período; período cruzando mês encerrado (só dias abertos); funcionário só lê as próprias; outro CRAS isolado |
| `[m-c] [m-a] [m-f] [ix]` | metas por RPC: **grupo** normalizado, tipo×grupo, duplicidade `23505`, desativar e recriar, mês encerrado (coordenador `42501`, admin só com motivo 10–500 + auditoria antes/depois/autor), **lote tudo-ou-nada** (≤ 500), índice `metas_unica_v5_idx` |
| `[ag] [ag-rls]` | `auditoria_gestao` imutável (update/delete/truncate recusados); admin vê tudo, coordenador só o seu CRAS, funcionário nada |
| `[d] [d-f]` | **meta 200 + férias 05–09/10 → 17 de 22 dias, alvo 154,55, "5 dias (Férias)"**; período parcial; feriado geral, por CRAS e meio período; projeção/`em_risco`; licença o mês todo → `sem_dias`; meta por grupo conta o atendimento uma vez; horas |
| `[rm] [rm-rls] [eq]` | `resumo_mensal`: **2 tipos do mesmo grupo = 1**, **código com zeros à esquerda = mesma família**, sem código usa NIS, sem identificação, marcador, comparativo (mês anterior / ano anterior vazio), **famílias ≤ atendimentos**, escopo por papel; `resumo_mensal_equipe` (servidores, dias, ausências por categoria, meta, correções) |
| `[al-c] [al-k] [al-1]` | alertas: meta em risco (faltam 80 em 16 dias → 5/dia), dias sem registro (férias/licença fora), correções paradas, sem meta, queda por servidor e por CRAS; dia 1 sem alertas de sequência |
| `[me-*] [mi]` | melhorias: criação (nome/CRAS copiados), validações, **visibilidade** (recebida: só solicitante, coordenador do CRAS e admin; roteiro: todos), comentários (15 min), máquina de estados com exigências, triagem, publicação atômica de versão, duplicada/recusa/reabrir, redação, **ocultar comentário**, contador/leitura, **reabrir só até 30 dias**, **11ª no dia recusada**, linha do tempo imutável |
| `[nv]` | novidades: só publicadas, rascunho invisível, pendentes/lidas (idempotente), só admin edita/publica |
| `[ro/tm] [g]` | `registros_operacao` só admin lê, ninguém grava pela API; marcadores normalizados e só admin; RLS ligada, nada para anon, internas sem execute, RPCs definer/invoker com `search_path` vazio |

**Validação local (28/12/2026)** no PGlite que simula o Supabase (`run_v5.sh`/`qa_v5.mjs`: `init + seguranca + v2 +
v3 + v4 + v5 + v5 + seed + seed_v5_novidades + seed_v5_novidades`): **45 blocos OK, 185 verificações de recusa, nenhuma
falha, contagens iguais antes e depois**. Também passa sobre um banco com dados "de produção" simulados (feriados
reais de 2026/2027 inclusive 25/12 e 21/04, atendimentos de set/2026 a abr/2027, metas, versões v5/v6/v7) — nessas
condições o script original do backend (datas de 2026/2027 e versão v6) falhava com `feriados_unica_idx`, por isso a
adaptação. **Mutações de controle** na v5 (todas pegas): sem a regra da própria ausência → `[au4]`; sem o padrão de
CID → `[au6]`; carência de 10 dias → `[pe2]`; `grant insert, update` em metas → `[f2]`; sem tirar zeros à esquerda →
`[rm1]`; limite 11/dia → `[me14]`; reabrir em 60 dias → `[me66]`; rascunho em novidades → `[nv3]`; meta nunca
encerrada → `[fx2]`.

## 3.2 Aplicação da v5 passo a passo (banco real)

Detalhes operacionais em `docs/DEPLOY.md` (item 9) e `docs/BACKUP.md`. Marque ✅ ou ❌.

1. [ ] **Backup ok:** Actions → **Backup** → Run workflow → ✓ verde e artifact `backup-AAAA-MM-DD` listado. Sem isso, pare.
2. [ ] (Se a v4 ainda não estiver aplicada: aplique a v4, rode o Backup de novo.)
3. [ ] **Foto "antes"** (SQL Editor), guarde o resultado:
   ```sql
   select count(*) metas, coalesce(sum(alvo), 0) soma_alvos, (select count(*) from public.atendimentos) atendimentos,
          (select count(*) from public.perfis) perfis from public.metas;
   ```
4. [ ] **v5:** New query → todo o `supabase/migrations/20261228050000_v5.sql` → Run → `Success`. Rode de novo → `Success` (idempotente).
5. [ ] **Novidades:** New query → todo o `supabase/seed_v5_novidades.sql` → Run (pode repetir).
6. [ ] **Dados intactos:** rode de novo a consulta do passo 3 → **mesmos números**. E:
   ```sql
   select count(*) filter (where not ativo) inativas, count(*) filter (where grupo is not null) com_grupo from public.metas; -- 0 e 0
   select count(*) from public.auditoria_gestao;  -- 0 (a migration não alterou nenhuma linha)
   ```
7. [ ] **Testes do banco:** `supabase/tests/rls_test.sql` e `supabase/tests/v5_test.sql` → os dois `Success` (fora do expediente).
8. [ ] **Front v5 logo em seguida** (push na `main` ou Actions → Deploy GitHub Pages). Entre os passos 4 e 8, salvar meta
   pelo site antigo dá erro de permissão — **é esperado** e não afeta dados (cenário V5-1 abaixo).
9. [ ] Usuário técnico do keepalive configurado (DEPLOY.md, Parte 4) e Actions → **Keepalive** → ✓ verde.

## 3.3 Roteiro de aceitação manual da v5 por papel

Usuários da seção 5.0 (**A** admin, **C1** coordenador do CRAS I, **F1** funcionário do CRAS I, **F2** funcionário do CRAS II)
e, se possível, **C2** (coordenador do CRAS II). Uma janela anônima por usuário; dois temas; no fim, o celular.

> **Atenção, produção:** na v5 nada se apaga — auditoria, melhorias e linhas do tempo são permanentes e "excluir" é
> desativar. Faça o roteiro com usuários de teste (nome começando com "TESTE QA"), escreva "Teste de aceitação QA" nos
> motivos e títulos, e no fim **desative** metas/ausências/feriados de teste e **recuse** as melhorias de teste.

### 3.3.0 Transição (logo após aplicar a v5)
1. [ ] **V5-1 Site v4 após a v5:** com o site antigo ainda no ar, tente salvar/editar/excluir uma meta → aparece erro
   (sem permissão) e nada muda. Depois de publicar o front v5, as metas antigas aparecem iguais (alvos, meses, observações).

### 3.3.1 Admin (A)
1. [ ] **V5-2 Meta ajustada por férias:** meta de **200** atendimentos em **out/2026** para um servidor de teste do CRAS I
   (out/2026 está encerrado → o sistema pede **motivo**). Registre **férias 05–09/10/2026** para ele (também pede motivo).
   Na Gestão, período out/2026: meta ajustada **≈ 154,5** (banco: 154,55 = 200 × 17 ÷ 22) e ausências "**5 dias (Férias)**".
   Se o feriado de 12/10 estiver cadastrado, o esperado é 200 × 16 ÷ 21 = **152,38** (o feriado também desconta).
2. [ ] **V5-4 Mês encerrado:** editar uma meta ou ausência de mês encerrado → sem motivo (ou com menos de 10 caracteres)
   o sistema recusa: "Informe o motivo (10 a 500 caracteres) para alterar dados de mês encerrado."; com motivo, salva e o
   **histórico** da meta mostra antes/depois, autor, data e motivo.
3. [ ] Feriados (Administração → Feriados): cadastrar, repetir a mesma data → "Já existe feriado nesta data para este CRAS.";
   feriado só do CRAS I; meio período; "Copiar do ano anterior" traz só os recorrentes e não duplica ao repetir.
4. [ ] **V5-5 Meta por grupo:** criar meta "Atendimentos" de um **grupo** (ex.: INCLUSÃO) → aparece em linha própria; um
   atendimento com 2 tipos do mesmo grupo conta **1**; tentar tipo **e** grupo → "Escolha um tipo OU um grupo, não os dois.".
5. [ ] Tipos de atendimento → marcadores (ex.: BPC, TSEE): gravam em maiúsculas, sem repetição, no máximo 10.
6. [ ] **V5-6 Relatório mensal** (Gestão → Relatório mensal) num mês com dados de teste no CRAS I: atendimento 1 com código
   familiar `00012345` e **2 tipos do mesmo grupo**; atendimento 2 com código `12345`; atendimento 3 sem código. Esperado:
   no grupo o atendimento 1 conta **1**; `00012345` e `12345` são a **mesma família**; **famílias ≤ atendimentos** em todas
   as linhas; num mês cujo **mês anterior não tem dados**, o comparativo mostra "**—**" (sem variação inventada). CSV com os
   mesmos números; impressão sem menus.
7. [ ] **V5-7 Alertas** ("Precisa de atenção"): servidor com meta e sem registro há 2+ dias úteis aparece; servidor de
   férias/licença **não** aparece; correção pendente há mais de 2 dias úteis aparece por CRAS; servidor sem meta no mês
   aparece em "sem meta". Sem nada → "Nada exige atenção agora.".
8. [ ] **V5-8 Melhorias (triagem):** ver a solicitação de F1 → pedir informação (exige pergunta) → planejar (exige previsão e
   prioridade) → em desenvolvimento → em testes (exige "como testar") → publicar versão com ela → **entregue**.
   **Ocultar** um comentário com dado pessoal (motivo 5–300) → o texto some para todos e a linha do tempo mantém o registro.
   Recusar (exige justificativa), marcar duplicada (exige a original) e reabrir.
9. [ ] **V5-9 Novidades:** Administração → Versões: criar rascunho (não aparece para F1), publicar → F1 vê o aviso uma vez;
   número repetido → "Já existe esta versão.".
10. [ ] Administração → "Último backup": data/hora e tamanho; aviso se o último backup ok tiver mais de 8 dias.
11. [ ] **V5-11 Excluir usuário com meta:** Supabase → Authentication → Users → excluir um usuário de teste **que tem meta**
    → o Supabase mostra erro ("Database error deleting user") e o usuário, o perfil e a meta continuam. O caminho certo é
    **desativar** o perfil na Administração.

### 3.3.2 Coordenador (C1)
1. [ ] **V5-3 Ausências:** registrar ausência de F1 → ok. Tentar **a própria** → "A sua própria ausência deve ser registrada
   pelo administrador."; tentar de **F2** (outro CRAS) → não aparece na lista (e o banco recusa: "Só é possível registrar
   ausências de servidores do seu CRAS."). Categoria **Saúde** com observação → "Não informe diagnóstico ou CID: para
   atestado, deixe a observação em branco."; observação com "CID F32" ou "J45.0" em outra categoria → mesma recusa.
2. [ ] **Mês encerrado:** até o **dia 5** ainda registra/cancela ausência do mês anterior; a partir do **dia 6** →
   "Mês encerrado: somente o administrador pode alterar, informando o motivo." Metas do mês anterior já fecham no **dia 1**.
3. [ ] Metas: cria/edita/desativa para F1; não vê a própria; "copiar do mês anterior" e "aplicar a todos do CRAS" gravam
   tudo ou nada.
4. [ ] Relatório mensal e alertas só do CRAS I (sem opção de outro CRAS); C2 não vê nada do CRAS I.
5. [ ] Melhorias: vê as do CRAS I ainda "recebidas" e comenta; vê o roteiro de todos.

### 3.3.3 Funcionário (F1, F2)
1. [ ] Sem menu Gestão (`#/gestao*` redireciona). "Minha meta" mostra a meta **ajustada** pelas próprias ausências e feriados.
2. [ ] **V5-8 Melhorias:** F1 cria solicitação (aviso "Não escreva nome, NIS, CPF ou endereço de famílias."); prazo no passado
   recusado; urgente exige justificativa. **F2 não vê** a solicitação enquanto recebida/em análise; vê quando entra no
   **roteiro** (planejada em diante), mas **não comenta** nela. F1 corrige o próprio comentário só nos primeiros 15 min.
   Depois de entregue, F1 pode **reabrir em até 30 dias** com comentário ("não atendeu"); depois disso, recusado (coberto
   pelo `v5_test.sql` `[me-30]`). A **11ª solicitação no mesmo dia** → "Limite de 10 solicitações por dia atingido."
   (prefira confiar no `[me-lim]` do teste SQL: no manual ficam 10 solicitações permanentes para recusar).
3. [ ] **V5-9 Novidades:** aviso "Novidades da versão X" aparece uma vez após o login; "ver" ou "dispensar" não mostra de novo.
4. [ ] Melhorias e Novidades no celular (lista, detalhe, linha do tempo).

### 3.3.4 Keepalive (técnico)
1. [ ] **V5-10:** Actions → Keepalive → ✓ verde. O usuário técnico (perfil inativo, sem CRAS) **só** consegue `rpc/hoje`:
   qualquer `select` volta `[]` e qualquer outra RPC recusa ("Perfil inexistente ou inativo."). Coberto pelo
   `v5_test.sql` `[k]`; não é preciso testar com a senha real fora do GitHub.

### 3.3.5 O que muda nos roteiros anteriores
- 3A.4 item 3 / 3A.3 item 11: a meta proporcional agora desconta feriados e ausências (nota "ainda não são descontados" sai).
- 3A.5 item 4: "Excluir" meta passa a **desativar** (some da lista, fica no histórico). Item 8: pelo console, `insert`/`update`/
  `delete` direto em `metas` agora dá `permission denied` para todos; as mensagens em português vêm das RPCs.

## 3.4 Versão 5.1 — cadastro de usuários pelo app e troca obrigatória de senha

### 3.4.0 Teste do banco (`supabase/tests/v5_1_test.sql`)
Mesmo uso dos anteriores (SQL Editor → cole todo o arquivo → Run → `Success`; falha = `FALHA [rótulo]`, SQLSTATE `QA001`).
Exige `init … v5` + `20261228060000_v5_1.sql`; tudo em `begin … rollback`. Cria sessões fictícias em `auth.sessions`/
`auth.refresh_tokens` (desfeitas no rollback); se o banco não deixar, essa parte vira aviso.

**Validação local (28/12/2026, passada final)** no PGlite do scratchpad (`run_v5_1.sh`: `init + seguranca + v2 + v3 + v4 + v5 +
seed + seed_v5_novidades + v5_1 + v5_1`, a v5.1 aplicada **duas vezes**): `rls_test.sql`, `v5_test.sql` e `v5_1_test.sql`
terminam **sem falhas e sem sujeira** (contagens iguais antes e depois).

### 3.4.1 Aplicação (banco real) — detalhes em `docs/DEPLOY.md` 1.2.1
1. [ ] **Backup ok** (Actions → Backup → ✓). Sem isso, pare.
2. [ ] SQL Editor → todo o `20261228060000_v5_1.sql` → Run → `Success`; rode de novo → `Success` (idempotente).
3. [ ] Conferência: `select count(*) filter (where trocar_senha) from public.perfis;` → **0** (ninguém fica bloqueado).
4. [ ] `rls_test.sql`, `v5_test.sql` e `v5_1_test.sql` → `Success` (fora do expediente).
5. [ ] Edge Function `admin-usuarios` publicada com **Verify JWT ligado** e segredo `SITE_ORIGINS` com o endereço exato do site
   (com `https://`, sem barra final). Depois, publicar o front v5.1.

### 3.4.2 Transição (banco sem a v5.1 / função não publicada)
1. [ ] **V51-0a Site v5.1 com banco ainda sem a v5.1:** login de A, C1 e F1 funciona normalmente (o app repete a leitura do
   perfil sem a coluna `trocar_senha`); ninguém vê a tela "Defina sua nova senha".
2. [ ] **V51-0b Função não publicada** (ou `SITE_ORIGINS` faltando/errado): Administração → Usuários → Novo usuário → Criar →
   aparece "O cadastro pelo aplicativo ainda não foi ativado. Veja docs/DEPLOY.md (1.2.1)." e **nenhum** usuário é criado
   (confira em Authentication → Users). O navegador não mostra o texto exato da função porque a resposta sem CORS é
   bloqueada; o motivo fica em Edge Functions → admin-usuarios → Logs (ver pendência P30).

### 3.4.3 Admin (A)
1. [ ] **V51-1 Novo usuário:** Administração → Usuários → **Novo usuário** → nome, e-mail novo, telefone, @usuário, papel
   Funcionário, CRAS I → **Criar usuário**. Aparece o diálogo "Usuário criado: senha provisória" com a senha (14 caracteres,
   sem I/O/l/0/1), botão **Copiar senha** e o aviso "ela não será exibida de novo". **Esc não fecha** o diálogo; só
   "Já anotei, fechar". Fechado, a senha não aparece mais em lugar nenhum (recarregue a página para conferir).
2. [ ] O novo usuário aparece na lista com o papel, o CRAS, o telefone e o @ informados.
3. [ ] **V51-2 Validações** (sem chamar o servidor): nome com 2 letras → "O nome deve ter de 3 a 120 caracteres."; e-mail
   inválido → "E-mail inválido."; telefone com 9 dígitos → mensagem de DDD + número; @ com maiúscula/espaço é normalizado;
   papel Funcionário/Coordenador sem CRAS → "Informe o CRAS do usuário."; papel Administrador sem CRAS → aceito. O foco vai
   para o primeiro campo com erro e o leitor de tela lê o erro do campo.
4. [ ] **V51-3 Duplicados:** repetir o mesmo e-mail → "Já existe um usuário com este e-mail."; repetir o mesmo @ com outro
   e-mail → "Este nome de usuário já está em uso." — e nenhum usuário "pela metade" fica em Authentication → Users.
5. [ ] **V51-4 Gerar nova senha provisória** (cartão de um usuário ativo) → diálogo de confirmação ("…todas as sessões
   abertas dessa pessoa serão encerradas…") → **Gerar nova senha** → diálogo com a nova senha. Com esse usuário logado em
   outro navegador: em até alguns minutos (ou ao navegar) ele é desconectado; ao entrar com a senha nova cai na troca obrigatória.
6. [ ] O botão "Gerar nova senha provisória" **não** aparece no próprio cartão do admin nem em usuários inativos.
7. [ ] **V51-5 Auditoria:** SQL Editor → `select acao, detalhes, em from public.auditoria_usuarios order by em desc limit 5;`
   → linhas `criar`/`redefinir_senha` com papel/CRAS/sessões, **sem senha e sem e-mail**.
8. [ ] **V51-6 Admin com senha provisória:** crie um usuário com papel **Administrador** e entre com ele: a tela "Defina sua
   nova senha" aparece antes de tudo (ele ainda não consegue gerenciar usuários; o servidor também recusa com
   "Defina sua nova senha antes de gerenciar usuários.").

### 3.4.4 Usuário novo (qualquer papel — use o criado em V51-1)
1. [ ] **V51-7 Bloqueio:** login com a senha provisória → só a tela **"Defina sua nova senha"** (com o nome da pessoa). Trocar
   o endereço para `#/novo`, `#/gestao`, `#/admin`, `#/melhorias` → continua na mesma tela. Botão **Sair** funciona.
2. [ ] Requisitos ao vivo (8+ caracteres, uma letra, um número, confirmação igual) marcados ✓ conforme digita.
   Confirmação diferente → "A confirmação não confere com a nova senha."; repetir a senha provisória → "A nova senha deve
   ser diferente da atual.".
3. [ ] Senha válida → entra direto no app (Novo atendimento), sem recarregar. Sair e entrar de novo com a nova senha → não
   pede troca. A senha provisória não funciona mais.
4. [ ] **V51-8 Esqueci a senha com senha provisória pendente:** "Esqueci minha senha" → link do e-mail → "Criar nova senha"
   → salvar → entra no app **sem** a tela de troca obrigatória (a página chama `senha_trocada`).
5. [ ] **V51-9 Pular a troca pelo console** (opcional, técnico): logado com a senha provisória, no console
   `await supabase.rpc('senha_trocada')` (ou `update` em `perfis.trocar_senha`) → recusado ("Defina uma nova senha antes de
   continuar." / "Somente administradores podem alterar a exigência de troca de senha."). Coberto pelo `v5_1_test.sql`.

### 3.4.5 Coordenador (C1) e funcionário (F1)
1. [ ] Sem botão "Novo usuário" nem Administração no menu (rota `#/admin` redireciona).
2. [ ] Chamar a função pelo console com a sessão de C1 (`supabase.functions.invoke('admin-usuarios', {body:{acao:'criar', …}})`)
   → 403 "Somente administradores ativos podem gerenciar usuários.". Opcional (técnico).

## 3.5 Passada final do frontend v5/v5.1 (contrato cliente × servidor)

Conferido em 28/12/2026 contra `ARQUITETURA.md` 11–12, `docs/GESTAO_REQUISITOS.md`, `20261228050000_v5.sql`,
`20261228060000_v5_1.sql` e `supabase/functions/admin-usuarios/index.ts`:

- **RPCs:** as 37 chamadas `.rpc()` do front (gestão, metas, ausências, feriados, relatório mensal, alertas, melhorias,
  novidades, `senha_trocada`) e as 2 da Edge Function batem em nome e parâmetros com as migrations — agora garantido por
  `web/tests/contratoRpc.test.ts` (falha se alguém renomear/acrescentar parâmetro de um lado só).
- **Retornos:** colunas de `dias_disponiveis`, `desempenho_metas` (inclui `dias_uteis_mes`), `resumo_mensal`,
  `resumo_mensal_equipe`, `alertas_gestao` (chaves de `detalhe`: `faltam/dias_restantes/por_dia`, `desde/dias`,
  `taxa_recente/taxa_base`, `mais_antiga`, `mes`), `criar_melhoria` (`id, numero`), `contador_melhorias`,
  `novidades_pendentes` e os `select` de `melhorias`/`melhoria_eventos`/`versoes`/`registros_operacao` conferem com os tipos.
  Valores de `status`, `tipo` de alerta, categorias de ausência e estados de melhoria idênticos.
- **Edge Function:** corpo `{acao, nome, email, telefone, usuario, papel, cras_id}` / `{acao, user_id}` (campos extras são
  recusados pela função — o front não envia nenhum); respostas `{id, senha_provisoria}` / `{senha_provisoria,
  sessoes_encerradas}`; erros `{erro}` exibidos como vieram. A validação do formulário espelha a da função (o telefone e o @
  da tela são um pouco mais rígidos, como no perfil — P20).
- **Banco antigo:** sem a v5, Gestão/Relatório mensal/Melhorias mostram "O banco de dados ainda não foi atualizado para a
  versão 5. Avise o administrador." (a página não quebra); "Minha meta", contador de Melhorias e aviso de Novidades ficam
  ocultos. Sem a v5.1, o perfil é lido sem `trocar_senha` (= false).

Roteiro manual extra (A, C1, F1):
1. [ ] **V5F-1 Datas de registros da noite:** crie uma melhoria **depois das 21h** (Fortaleza). A lista, o detalhe ("Enviada
   por … em dd/mm/aaaa") e o CSV do roteiro mostram **o dia de hoje**, não o de amanhã. O mesmo vale para "Publicada em" de
   uma versão publicada à noite (bug B5-1, corrigido).
2. [ ] **V5F-2 Coordenador comenta no roteiro:** C2 (CRAS II) abre um item **Planejado** pedido por F1 (CRAS I) → o campo
   "Comentário" aparece e o comentário é gravado (o servidor sempre permitiu; a tela escondia — bug B5-2, corrigido). F2 vê o
   mesmo item, **sem** campo de comentário.
3. [ ] **V5F-3 CSV anti-fórmula:** um tipo com marcador e uma melhoria com título `=1+1` → exportar Por tipo / Relatório
   mensal / Roteiro (CSV) e abrir no Excel: aparece o texto `'=1+1` (ou `=1+1` como texto), nunca o resultado 2.
4. [ ] **V5F-4 Teclado e leitor de tela:** Gestão e Administração navegáveis por Tab (abas com `role="tab"`, ver P5);
   diálogos (confirmar senha, senha provisória, motivo de mês encerrado) prendem o foco e voltam ao botão de origem.

## 3A. Roteiro de aceitação manual da v4 — Gestão: metas, desempenho e relatórios

Mesmos usuários da seção 5.0 (**A** admin, **C1** coordenador do CRAS I, **F1** funcionário do CRAS I,
**F2** funcionário do CRAS II); crie também **C1b**, um 2º coordenador do CRAS I, se puder. Faça tudo nos
**dois temas** (claro e escuro) e, no fim, no celular. Marque ✅ ou ❌.

### 3A.0 Banco (uma vez, antes de publicar o site novo)
1. [ ] SQL Editor → cole `supabase/migrations/20261228040000_v4.sql` → **Run** → sem erro. Rode de novo (idempotente) → sem erro.
2. [ ] Antes de aplicar o SQL, o site novo não quebra: a página inicial abre sem o cartão "Minha meta" e a Gestão mostra mensagem de erro (não tela branca).

### 3A.1 Acesso e menu
1. [ ] **F1**: não há item "Gestão" no menu; abrir `#/gestao` ou `#/gestao/relatorio` volta para "Novo atendimento".
2. [ ] **C1** e **A**: item **Gestão** (ícone de alvo) no menu e atalho "Gestão" no início; com a barra recolhida o ícone aparece sozinho com dica ao passar o mouse.

### 3A.2 Filtros (uma linha, acima de tudo)
1. [ ] Período padrão = **Este mês (até hoje)**; troque para Mês passado / Últimos 30 dias / Este ano — as datas De/Até mudam em dd/mm/aaaa e tudo recarrega (o conteúdo anterior fica esmaecido, sem piscar).
2. [ ] Digite um período personalizado (ex.: 23/11/2026 a 04/12/2026) → o seletor mostra "Personalizado". Período com mais de 366 dias → mensagem "O período máximo é de 366 dias." e nada é consultado. Data inicial depois da final → mensagem.
3. [ ] **A**: CRAS = Todos / CRAS I / CRAS II; a lista de funcionários acompanha o CRAS. **C1**: CRAS fixo (somente leitura) e só pessoas do CRAS I.
4. [ ] Recarregue a página (F5): os filtros continuam (ficam na URL).

### 3A.3 Indicadores e gráficos (confira com o Painel no mesmo período)
1. [ ] Cartões: total de atendimentos (igual ao Painel), % da meta atingida (geral) com selo, tempo total, tempo médio, **atendimentos por hora cronometrada**.
2. [ ] O % geral considera só metas de **Atendimentos / Todos os tipos**; metas de horas e por tipo aparecem em "Metas no período" mas não mudam o % geral.
3. [ ] **Evolução diária**: linha azul + tracejado "Meta diária: N" (só nos dias úteis); fins de semana com zero; passe o mouse → linha vertical acompanha o dia mais próximo e a dica mostra data, atendimentos e meta; com Tab no gráfico, as setas ← → fazem o mesmo.
4. [ ] **Atendimentos por funcionário**: barras finas com valor na ponta e traço da meta do período; Tab percorre as barras e mostra a dica.
5. [ ] **% da meta por funcionário**: barra na cor do status + **ícone e texto** (Meta atingida ≥100%, Atenção 80–99%, Abaixo <80%, Em risco); 99,9% aparece como 99% (nunca "100%" com Atenção).
6. [ ] **Em risco** (mês corrente, período começando no dia 1): quem está entre 80% e 99% — ou cuja projeção pelo ritmo (realizado ÷ dias úteis decorridos × dias úteis do mês) não alcança o alvo do mês — mostra "Em risco". Em "Mês passado" não aparece "Em risco".
7. [ ] **Por tipo**: até 10 barras + "Outros (k tipos)" em cinza.
8. [ ] **Mapa de calor** dia × hora: no claro, mais escuro = mais; no escuro, mais claro = mais (escala "Menos → Mais" abaixo); dica por mouse e pelas setas.
9. [ ] Cada gráfico tem **Ver tabela** → mostra a tabela com os mesmos números; **Ver gráfico** volta.
10. [ ] Leitor de tela (NVDA/Narrador): cada gráfico tem nome; as tabelas equivalentes são lidas.
11. [ ] Nota visível: "Feriados e ausências ainda não são descontados".

### 3A.4 Tabela de desempenho
1. [ ] Foto (ou iniciais) + nome; colunas atendimentos, meta (proporcional), % atingido, horas cronometradas, tempo médio, atend./hora cronometrada, dias com registro, status.
2. [ ] Clique nos cabeçalhos ordena (▲/▼); clique de novo inverte. Pessoas sem registro aparecem com 0 e "Sem meta" (se não houver meta).
3. [ ] Conferência da meta proporcional: alvo 230 em dez/2026 (23 dias úteis) e período 01–04/12 → meta 40.

### 3A.5 Metas individuais
1. [ ] **A**: Nova meta → escolha F1, Atendimentos, Todos os tipos, alvo **230** → aparece "Meta diária: 10" antes de salvar → Salvar → "Meta criada." e a tabela/gráficos acima atualizam.
2. [ ] Criar outra igual (mesmo funcionário/mês/indicador/tipo) → "Já existe uma meta deste indicador (e tipo)…", sem gravar.
3. [ ] Alvo 0, "abc" ou 100001 → mensagem; observação com mais de 500 caracteres não é aceita.
4. [ ] Editar (muda alvo) e Excluir (pede "Confirmar exclusão").
5. [ ] Mês seguinte (›) → **Copiar metas do mês anterior** → cria só as que faltam ("N meta(s) copiada(s)…"); repetir → "Todas as metas … já existem".
6. [ ] **Aplicar a todos do CRAS**: CRAS I, alvo 200 → cria para quem não tem; com "Substituir o alvo…" marcado atualiza as existentes.
7. [ ] **C1**: não vê a própria meta na lista nem consegue escolher a si mesmo; consegue definir meta de F1 e de C1b; não vê pessoas do CRAS II. "Aplicar a todos" usa o CRAS I fixo e diz "(exceto você)".
8. [ ] **C1** tentando burlar pelo console (opcional, QA): `insert` de meta para si ou para F2 → erro do banco em português ("Você não pode definir a sua própria meta." / "Só é possível definir metas para funcionários do seu CRAS."); `update`/`delete` de meta do CRAS II → app mostra "sem permissão".
9. [ ] **Exportar metas (CSV)** abre no Excel com acentos corretos e `;` como separador.

### 3A.6 Exportação e relatório
1. [ ] Botões CSV: Desempenho, Metas no período, Série diária, Por tipo, Dia × hora — nomes `*_AAAA-MM-DD_a_AAAA-MM-DD.csv`, abrem no Excel pt-BR (acentos, `;`, decimais com vírgula).
2. [ ] **Relatório para impressão / PDF** abre `#/gestao/relatorio?...` com os mesmos filtros: cabeçalho (título, período dd/mm/aaaa, CRAS, emitido em … por …), indicadores, gráficos, tabelas e rodapé "Desenvolvido por Código Genial".
3. [ ] **Imprimir / Salvar PDF** → visualização sem barra lateral, topo, botões nem dicas; fundo branco mesmo no tema escuro; gráficos não cortados entre páginas; salvar como PDF funciona.
4. [ ] **Voltar para Gestão** mantém os filtros.

### 3A.7 Funcionário (F1): "Minha meta"
1. [ ] Com meta no mês: cartão "Minha meta — <mês>" no início com realizado de alvo, esperado até hoje (%), meta diária, projeção do mês e selo de status; a marca tracejada no medidor indica o esperado até hoje.
2. [ ] O anel do banner passa a encher até a meta diária ("de 10" embaixo do número); sem meta continua a referência de 10 ("hoje").
3. [ ] Salvar um atendimento → o cartão e o anel atualizam.
4. [ ] Sem meta no mês → o cartão não aparece.

### 3A.8 Celular (largura < 900px)
1. [ ] Filtros quebram em linhas; gráficos ocupam a largura toda; a lista de % da meta empilha nome/percentual, barra e selo; tabelas rolam na horizontal.

## 4. Roteiro de aceitação manual da v3 (depois do deploy)

Mesmos usuários da seção 5.0 (**A** admin, **C1** coordenador do CRAS I, **F1** funcionário do CRAS I,
**F2** funcionário do CRAS II). Uma janela anônima por usuário. Marque ✅ ou ❌.

### 4.0 Banco e Storage (uma vez, antes de publicar o site novo)

1. [ ] SQL Editor → **New query** → cole todo o `supabase/migrations/20261228030000_v3.sql` → **Run** →
   `Success`. Rodar de novo também dá `Success` (é idempotente).
2. [ ] **Storage → Buckets**: existe o bucket `avatares` com o cadeado de **privado** (não "Public"),
   limite de 1 MB e tipos `image/jpeg, image/png, image/webp` (Edit bucket). Se aparecer "Public", desligue.
3. [ ] **Storage → Policies** (ou Authentication → Policies, tabela `storage.objects`): existem
   `avatares_select`, `avatares_insert`, `avatares_update` e `avatares_delete`, todas para `authenticated`.
   Nenhuma para `anon`/`public`.
4. [ ] Rode `supabase/tests/rls_test.sql` → `Success. No rows returned` (ver seção 3).
5. [ ] Publique o site e recarregue com Ctrl+F5.

### 4.1 Meu perfil (F1)

1. [ ] Menu → **Meu perfil**. O e-mail aparece, mas não dá para editar.
2. [ ] Apague o telefone e clique em **Salvar perfil**: "Informe seu telefone com DDD." e o foco vai para o campo.
   Sem @usuário: "Escolha um nome de usuário.".
3. [ ] Digite `88999991234` no telefone: aparece `(88) 99999-1234`. Letras não entram. `0899999123` →
   "DDD inválido". `(88) 8999-12345`... com 11 dígitos sem o 9 → "Celular com 11 dígitos deve começar com 9".
4. [ ] Digite `Ana.Souza` no @usuário: vira `ana.souza`. Espaço não entra. `ab` → mínimo 3. Salvar → "Perfil atualizado.".
5. [ ] Em outra janela, F2 tenta usar o mesmo @ (`ANA.SOUZA`): "Este nome de usuário já está em uso. Escolha outro."
6. [ ] **Foto**: **Escolher foto** (também funciona com Tab + Enter/Espaço: o botão ganha o anel de foco) →
   escolha um JPG/PNG/WEBP → aparece a **prévia quadrada** → **Usar esta foto** → "Foto atualizada.".
   A foto aparece no cartão do topo e na barra lateral (sem recarregar).
7. [ ] Escolha um PDF ou uma imagem maior que 5 MB: mensagem clara, nada é enviado. **Cancelar** na prévia não envia.
8. [ ] **Storage → avatares**: só existe a pasta `<id do F1>/avatar.jpg` (um arquivo por pessoa).
9. [ ] **Remover foto** → confirmar → voltam as **iniciais** (ex.: "AS") no cartão e na barra lateral.
10. [ ] Tema escuro (botão de tema): textos do perfil, dicas e o `@` legíveis; foco visível.
11. [ ] **Aviso "Complete seu perfil" (P16)**: com um usuário sem telefone **ou** sem @usuário, todas as páginas
    (menos Meu perfil) mostram no topo "Complete seu perfil: informe seu nome de usuário e telefone." com o link
    **Ir para Meu perfil**. O aviso não impede usar o sistema.
12. [ ] Preencha @usuário e telefone e **Salvar perfil**: aparece "Perfil atualizado." (a página **não** pisca
    com a tela "Carregando…") e, ao ir para outra página, o aviso **não** aparece mais (sem recarregar).
13. [ ] Sem foto (mas com telefone e @): **não** há aviso no topo; em Meu perfil aparece só a dica discreta
    "Adicione uma foto para facilitar a identificação.", que some depois de enviar a foto.

### 4.2 Novo atendimento: obrigatórios, nome e contato (F1)

1. [ ] Inicie o cronômetro e clique em **Salvar** com tudo vazio: erros em **NIS**, **Nome**, **Tipos**,
   **Endereço** e **Ações realizadas** (todos com `*`); o foco vai para o primeiro.
2. [ ] Nome `Maria 2` → "O nome do responsável familiar não pode conter números.". `Jo` → "Informe o nome
   completo (mínimo 3 letras).". `Maria@Silva` → "Use só letras..." (regra só da tela, mais rígida que o banco).
   `Conceição D'Ávila-Sá` é aceito.
3. [ ] Contato: letras não entram; `88999991234` vira `(88) 99999-1234`; `889999` → "Contato inválido: informe
   DDD + número (10 ou 11 dígitos)."; vazio é aceito (contato é opcional).
4. [ ] Salve um atendimento completo. Em **Meus atendimentos**, o contato aparece com máscara.

### 4.3 Cronômetro (F1)

1. [ ] Não existe mais o botão **Zerar**. Só ▶ Iniciar / ⏸ Pausar / ▶ Retomar.
2. [ ] Pausa automática **com a aba aberta** (teste real): inicie às 11:25 e espere. Às 11:30 o visor para,
   a situação vira "Pausado" e aparece "Cronômetro pausado automaticamente às 11:30 (almoço)". ▶ Retomar
   volta a contar e o aviso some. O mesmo às 17:00 ("fim do expediente").
3. [ ] **Aba fechada**: inicie às 11:20, feche a aba, abra de novo depois das 11:30 → mostra **00:10:00**
   pausado, com o aviso.
4. [ ] **Hora extra**: depois das 17:00, ▶ Retomar funciona e continua contando (só pausaria às 11:30 do dia seguinte).
5. [ ] **Outro dia**: deixe um cronômetro pausado e abra no dia seguinte → "O cronômetro iniciado em dd/mm/aaaa
   era de outro dia e foi descartado...".
6. [ ] **Descartar este tempo (P15)**: o link aparece **só** com o cronômetro **pausado** e tempo maior que zero
   (também na pausa automática das 11:30/17:00). Parado ou rodando, não aparece.
7. [ ] Clique no link: aparece "Descartar o tempo registrado (hh:mm:ss)? Essa ação não pode ser desfeita." com
   **Descartar tempo** e **Cancelar** (o foco vai para Cancelar). **Cancelar** ou **Esc** mantém o tempo.
8. [ ] **Descartar tempo**: o visor volta a 00:00:00, a situação vira "Parado", o foco vai para ▶ Iniciar e, ao
   recarregar (F5), continua zerado (F12 → Application → Local Storage: a chave `apontamento:cronometro:v1:<id>` some).

> **Por que não adianta mudar o relógio do PC:** o tempo é calculado por horários gravados (não por
> "tique-taque"); o servidor usa o relógio **dele** para o fim (`fim_em = now()`), então um relógio
> adiantado faz o banco ajustar/recusar o início; os temporizadores do navegador não disparam quando o
> relógio pula; e o Windows costuma ressincronizar sozinho. O resultado fica confuso e não representa o uso real.
>
> **Como verificar sem esperar o horário** (depois das 11:30 de hoje, num navegador de teste):
> 1. Abra **Novo atendimento** e aperte ▶ Iniciar (isso cria o registro do cronômetro no navegador).
> 2. F12 → **Console** → cole e tecle Enter:
>    ```js
>    const k = Object.keys(localStorage).find((x) => x.startsWith('apontamento:cronometro:v1:'));
>    const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); // data de Fortaleza
>    const ini = Date.parse(hoje + 'T11:20:00-03:00');                         // 11:20 de Fortaleza
>    localStorage.setItem(k, JSON.stringify({ inicioEm: new Date(ini).toISOString(), acumuladoMs: 0, rodandoDesde: ini, motivoPausa: null }));
>    location.reload();
>    ```
>    Esperado: **00:10:00**, "Pausado" e o aviso das 11:30. Para as 17:00, troque `11:20` por `16:50`
>    (rode depois das 17:00). Para o descarte, troque `hoje` por uma data de ontem (`'2026-12-27'`).
> 3. Não salve esse atendimento de teste (ou exclua depois como admin). As mesmas situações, com
>    relógio simulado e outros fusos, estão nos testes automáticos (`tests/cronometroPausas.test.ts`
>    e `src/components/Cronometro.test.tsx`).

### 4.4 Pedido de correção (F1) e Minhas solicitações

1. [ ] Num atendimento **antigo** (de antes da v3, sem NIS/endereço/ações, com contato em texto livre como
   "ligar à tarde"): **Solicitar correção** → o campo Contato aparece vazio e, abaixo, "Registrado antes como:
   “ligar à tarde” (texto livre)...". Preencha só o endereço e envie: é aceito (NIS/ações vazios e nome antigo
   não bloqueiam — só o que você mudou é validado).
2. [ ] Tente esvaziar o NIS/endereço/ações de um atendimento novo num pedido → recusado com a mensagem do campo.
3. [ ] Troque os tipos num pedido. Em **Minhas solicitações** aparecem os **nomes** dos tipos propostos.

### 4.5 Admin (A)

1. [ ] **Administração → Usuários**: cada usuário é um **cartão** com foto/iniciais, nome, e-mail, @usuário,
   telefone (com máscara), papel, CRAS e Ativo. No celular (F12 → modo dispositivo, 360 px) os cartões ficam em
   1 coluna, sem rolagem lateral; no computador, lado a lado.
2. [ ] Edite o telefone e o @ de F2 e salve → "Usuário ... atualizado.". @ repetido → mensagem de duplicado.
3. [ ] Troque/remova a foto de F2 pelo cartão. Leitor de tela: o botão é lido como "Escolher foto de F2".
4. [ ] **Editar** o atendimento antigo da 4.4: alterar só o endereço **mantém** o contato em texto livre
   (aparece a dica "Registrado antes como..."); NIS e ações são exigidos se estiverem vazios. Se você alterar o
   nome ou o contato, vale a regra nova (sem números / só dígitos).
5. [ ] Exclua direto um atendimento com pedido pendente: o pedido vira **Rejeitada** com a resposta
   "Atendimento excluído pelo administrador." (P9).
6. [ ] Aprovar o pedido da 4.4 aplica só o endereço; o contato antigo continua.

### 4.6 Fotos e privacidade

Quem vê a foto de quem é garantido pelo banco (seção 3, cenário 15): funcionário só a própria, coordenador
as do seu CRAS, admin todas. Na tela, as fotos aparecem no próprio perfil/barra lateral e na Administração.


1. [ ] Copie o endereço de uma foto (botão direito → copiar endereço da imagem) e abra numa janela anônima
   **depois de 1 hora**: o link expira (URL assinada). Sem login, `.../storage/v1/object/public/avatares/...` dá erro.

### 4.7 Barra lateral e crédito (qualquer usuário, nos dois temas)

1. [ ] Computador (largura > 900 px), **☰ Recolher menu**: a barra encolhe com transição suave; no topo fica só o
   logo (quadrado com ✓) **centralizado**, inteiro, sem o **×** ao lado; a linha de baixo do logo fica na mesma
   altura da linha da barra do topo (☰ + "Registro de Atendimentos").
2. [ ] Recolhida: todos os ícones centralizados na mesma coluna do logo; passar o mouse mostra o nome do item
   (dica); o contador de Correções (admin) fica no canto do ícone; no rodapé aparece "CG" (dica: "Desenvolvido por
   Código Genial"). Nada cortado nem rolagem lateral.
3. [ ] **Expandir menu**: logo + "CadÚnico Carnaubal", sem ×; no rodapé, abaixo de Sair, "Desenvolvido por Código
   Genial" em letra pequena.
4. [ ] Celular (≤ 900 px): ☰ abre a gaveta com logo, título e o **×** à direita (o × fecha); itens com texto e o
   crédito completo no rodapé — mesmo se o menu estava recolhido no computador.
5. [ ] **Login**: "Desenvolvido por Código Genial" centralizado abaixo do cartão, legível nos dois temas.

## 5. Roteiro de aceitação manual da v2 (continua valendo)

### 5.0 Preparação (uma vez)

1. [ ] **Aplicar a v2 no Supabase**: SQL Editor → **New query** → cole todo o
   `supabase/migrations/20261228020000_v2.sql` → **Run** → `Success`. Faça isso **antes** (ou junto)
   de publicar o site novo. Ver `docs/DEPLOY.md`, passo 1.2.6.
2. [ ] Rode `supabase/tests/rls_test.sql` no SQL Editor → `Success. No rows returned`.
3. [ ] Publique o site (GitHub Pages) e abra o endereço `https://...`. Recarregue com Ctrl+F5 para
   não ficar com a versão antiga em cache.
4. [ ] Tenha estes usuários (Administração → Usuários):
   - **A**: admin (você);
   - **C1**: coordenador do CRAS I;
   - **F1**: funcionário do CRAS I;
   - **F2**: funcionário do CRAS II.

Use uma janela anônima por usuário (ou saia e entre de novo). Marque ✅ ou ❌.

### 5.1 Layout, saudação e tema (qualquer usuário)

1. [ ] Depois do login, aparece o banner "Olá, *primeiro nome*! Bom dia" (antes de 12h), "Boa tarde"
   (12h–17h59) ou "Boa noite" (18h em diante e de madrugada). Abaixo aparece "CRAS ... · Hoje é dd/mm/aaaa".
2. [ ] O anel do banner mostra quantos atendimentos você registrou hoje. Em tela larga, o cartão da
   direita mostra iniciais, papel, CRAS, ATIVO e o "Resumo de hoje" (atendimentos e tempo total).
3. [ ] A barra lateral marca a página atual. O botão ☰ recolhe e expande a barra, e a escolha
   continua depois de recarregar.
4. [ ] **Tema**: clique em "Tema escuro" na barra lateral. Tudo fica escuro e legível (tabelas,
   campos, mensagens, botões). Recarregue: o tema escolhido continua. Volte para "Tema claro".
5. [ ] **Tema do sistema**: numa janela anônima (sem escolha salva), com o Windows/celular no modo
   escuro, o site já abre escuro; no modo claro, abre claro.
6. [ ] **Datas**: todas as datas do sistema aparecem como dd/mm/aaaa (formulário, listas, painel,
   correções, CSV), mesmo com o navegador em inglês.

### 5.2 Funcionário (F1): cronômetro e novo atendimento

1. [ ] O menu mostra Novo atendimento, Meus atendimentos, Minhas solicitações, Alterar senha, tema e
   Sair. Não mostra Painel, Correções nem Administração. Digitar `#/admin`, `#/painel`,
   `#/correcoes` ou `#/atendimento/qualquer` volta para Novo atendimento.
2. [ ] Preencha os obrigatórios (na v3: NIS, nome, tipo, endereço e ações) **sem** iniciar o cronômetro e clique em Salvar: aparece
   "Inicie o cronômetro (▶ Iniciar)..." e o foco vai para o botão Iniciar. Nada é salvo.
3. [ ] Clique em **▶ Iniciar**: o visor conta 00:00:01, 00:00:02... e mostra "Em andamento · iniciado às hh:mm".
4. [ ] **⏸ Pausar** por cerca de 1 minuto e depois **▶ Retomar**: o tempo pausado **não** entra na conta.
5. [ ] **Recarregue a página (F5)** com o cronômetro rodando: o tempo continua de onde estava.
   Feche a aba, abra de novo: continua.
6. [ ] ~~**Zerar** pede confirmação~~ — removido na v3 (não há mais botão Zerar; ver 4.3 e P15).
7. [ ] **Data**: o campo mostra hoje em dd/mm/aaaa. Teste:
   - digitar `25122026` vira `25/12/2026`;
   - colar `28/12/2026` funciona;
   - `31/02/2026` dá "Data inválida. Verifique dia, mês e ano.";
   - `29/02/2028` é aceito (ano bissexto); `29/02/2027` é inválido;
   - uma data de amanhã dá "A data não pode ser futura.";
   - com o cursor logo depois do dia, apagar os 2 dígitos e digitar outro dia muda **só o dia**;
   - `5/3/2026` vira `05/03/2026` ao sair do campo;
   - apagar tudo e sair do campo pede a data.
8. [ ] **Salvar e novo**: aparece "Atendimento salvo! Cronômetro zerado...", o formulário é limpo
   (a data é mantida) e o visor volta para 00:00:00. Tentar salvar o próximo sem ▶ Iniciar é bloqueado.
9. [ ] **Salvar**: vai para Meus atendimentos com o registro na lista e a linha "Tempo gasto hh:mm:ss".
   O total "tempo registrado no dia" e o anel do banner aumentam.
10. [ ] **Duas abas**: com o cronômetro rodando na aba 1, abra Novo atendimento na aba 2: o mesmo tempo
    aparece. Salve na aba 2: a aba 1 também zera.
11. [ ] **Troca de usuário no mesmo navegador**: com o cronômetro de F1 rodando, clique em Sair e entre
    como F2: o cronômetro de F2 começa parado (00:00:00). Saia e entre de novo como F1: o tempo de F1 continua.
12. [ ] Os atendimentos salvos **não** têm botão Editar, só "Solicitar correção".

### 5.3 Funcionário (F1): pedir correção

1. [ ] Em Meus atendimentos, clique em **Solicitar correção** num atendimento. Mude só a **data**
   (por exemplo, para ontem), escreva o motivo e envie. Aparece "Solicitação de correção enviada..." e
   o atendimento mostra o selo **Pendente**. O botão vira "Correção pendente" (desabilitado).
2. [ ] Motivo com menos de 5 caracteres dá "Descreva o motivo (mínimo de 5 caracteres).".
3. [ ] Abrir o formulário e enviar sem mudar nada dá "Nenhum dado foi alterado...".
4. [ ] Noutro atendimento, peça **Excluir registro** com um motivo. Fica Pendente.
5. [ ] **Minhas solicitações** lista os dois pedidos, com data/hora, motivo, alterações (data em dd/mm/aaaa) e situação.
6. [ ] **Cancelar solicitação** (no pedido de exclusão) pede confirmação e muda a situação para
   **Cancelada**. Em Meus atendimentos, o botão "Solicitar correção" volta a ficar disponível.

### 5.4 Admin (A): revisar correções e editar

1. [ ] O menu mostra **Correções** com um contador de pendentes (ex.: 1).
2. [ ] Em Correções (filtro "Pendentes"), o pedido de F1 mostra solicitante, atendimento (funcionário,
   CRAS, registrado em, tempo), motivo e a tabela **Campo / Atual / Proposto** só com a data.
3. [ ] Clicar em **Rejeitar** sem resposta dá "Para rejeitar, escreva a resposta explicando o motivo.".
4. [ ] Peça (como F1) uma nova correção e, como admin, **Aprovar**: confirma, aparece
   "Solicitação aprovada e aplicada.", o contador diminui e, em Meus atendimentos de F1, o
   atendimento aparece na nova data (mude o filtro de data) com o selo **Aprovada**.
5. [ ] Peça (como F1) uma correção e, como admin, **Rejeitar com resposta**: F1 vê **Rejeitada** e a
   resposta em Minhas solicitações e em Meus atendimentos. O atendimento não muda.
6. [ ] Peça (como F1) uma **exclusão** e aprove: o atendimento some da lista de F1. Em Correções →
   "Aprovadas", o pedido continua aparecendo com o nome e a data (cópia guardada no momento do pedido).
7. [ ] Os filtros Aprovadas / Rejeitadas / Canceladas / Todas mostram as contagens certas.
8. [ ] O admin continua vendo **Editar** em Meus atendimentos e consegue alterar e excluir qualquer atendimento.
9. [ ] Pedido pendente de um atendimento que o admin excluiu direto: aparece "Registro não existe mais
   (excluído)", **sem** o botão Aprovar. Só é possível rejeitar.

### 5.5 Coordenador (C1)

1. [ ] O menu mostra Painel e Minhas solicitações. Não mostra Correções nem Administração.
2. [ ] Os próprios atendimentos de C1 não têm Editar, só "Solicitar correção" (igual ao funcionário).
3. [ ] O cronômetro é obrigatório também para C1.
4. [ ] **Painel**: o CRAS fica fixo em "CRAS I"; os totais incluem F1 e **não** incluem F2.

### 5.6 Painel com tempo (C1 e A)

1. [ ] Os cartões mostram "tempo total registrado" e "tempo médio por atendimento (N com tempo registrado)".
   Atendimentos antigos (antes da v2) não têm tempo e não entram na média.
2. [ ] Um atendimento com 2 tipos e 10 min aparece com 10 min em **cada** tipo na tabela por tipo, mas
   conta 10 min **uma vez só** no tempo total e na tabela por funcionário.
3. [ ] **Exportar atendimentos (CSV)**: no Excel, as colunas **Início** e **Fim** aparecem como
   `dd/mm/aaaa hh:mm:ss` e **Duração (hh:mm:ss)**. Acentos corretos e colunas separadas.
4. [ ] **Exportar resumo (CSV)** tem a coluna "Tempo (hh:mm:ss, soma por tipo)".
5. [ ] Período com a data inicial maior que a final mostra "Período inválido...". Datas dos filtros em dd/mm/aaaa.
6. [ ] (Admin) Filtro de CRAS com "Todos" e a tabela "Totais por CRAS" com tempo.

### 5.7 Celular (Android/iPhone, ou F12 → modo dispositivo, largura < 900px)

1. [ ] A barra lateral some e aparece o botão ☰ "Abrir menu" no topo.
2. [ ] Tocar no ☰ abre a gaveta por cima, com fundo escurecido. Tocar no fundo, no × ou num item do menu fecha.
3. [ ] Com teclado (ou leitor de tela): ao abrir a gaveta, o foco vai para "Novo atendimento"; **Esc**
   fecha e o foco volta ao ☰.
4. [ ] O campo de data abre o **teclado numérico**. Os botões ▶/⏸ do cronômetro são grandes o bastante para o dedo.
5. [ ] O formulário fica em uma coluna, sem rolagem lateral. As tabelas do painel rolam para o lado dentro do cartão.
6. [ ] Com o cronômetro rodando, bloquear a tela por 1 minuto e voltar: o tempo inclui esse minuto.
7. [ ] Repita o tema escuro no celular.

### 5.8 Segurança rápida no navegador

1. [ ] Rodar `supabase/tests/rls_test.sql` no SQL Editor dá "Success".
2. [ ] O código-fonte da página (Ctrl+U) não contém `service_role`.
3. [ ] O endereço é `https://`.

### 5.9 Itens da v1 que continuam valendo

Login, senha errada ("E-mail ou senha inválidos."), "Esqueci minha senha" com mensagem neutra,
"Aguardando liberação" para usuário sem CRAS, "Acesso desativado" para inativo, validação do NIS
(`12345678901` inválido, `12345678900` válido), busca de tipo sem acento, CSV com `=1+1` exibido como
texto, e a Administração (usuários, CRAS e tipos).

## 6. Bugs e observações

### v5/v5.1 — corrigidos pelo QA (passada final do frontend, 28/12/2026)

| # | Arquivo | Problema | Correção |
|---|---|---|---|
| B5-1 | `web/src/lib/datas.ts` (`formatarData`) | Timestamps (`created_at`, `entregue_em`, `publicada_em`) eram formatados recortando os 10 primeiros caracteres, ou seja, a data **em UTC**: melhoria criada ou versão publicada depois das 21h em Fortaleza aparecia com o **dia seguinte** na lista, no detalhe, em Novidades, em Versões e no CSV do roteiro. | Data pura (`AAAA-MM-DD`) continua sem conversão; timestamp com hora usa a data **local** (como `formatarDataHora`). Testes em `tests/datas.test.ts`. |
| B5-2 | `web/src/pages/MelhoriaDetalhe.tsx` | Coordenador só via o campo de comentário nas solicitações do **próprio** CRAS; `comentar_melhoria` (e o requisito M-I5) permite comentar também nos itens do **roteiro** de qualquer CRAS. | Regra única `podeComentarMelhoria` em `lib/melhorias.ts`, espelho do servidor. Testes em `src/lib/v5.test.ts`. |
| B5-3 | `web/src/lib/csv.ts` (`celulaCSV`) | A neutralização anti-fórmula só valia para valores `string`: uma **lista** (ex.: marcadores `['=CMD()']`) ou objeto virava texto começando com `=`/`+`/`-`/`@` **sem** o prefixo `'`. | Só números/booleanos ficam sem prefixo; listas e objetos são tratados como texto. Testes em `tests/csv.test.ts`. |
| B5-4 | (testes) | Não havia verificação automática dos nomes/parâmetros das RPCs contra as migrations nem das mensagens de banco antigo. | `tests/contratoRpc.test.ts` (análise estática das 37 chamadas do front + 2 da Edge Function) e `tests/v5Erros.test.ts`. |

### v3 — corrigidos pelo QA

| # | Arquivo | Problema | Correção |
|---|---|---|---|
| V5 | `web/src/components/FormAtendimento.tsx` (edição do admin) | O formulário mostra o contato só com dígitos e reenviava esse valor ao salvar. Num registro antigo com contato em texto livre, editar **qualquer** campo **apagava** o contato ("fala com Maria" → vazio) ou o **truncava** num número errado ("88 9999-1234 ou 88 3333-4444" → 11 dígitos misturados), sem aviso. | O contato não alterado não é enviado (o banco mantém o original). Teste em `FormAtendimento.test.tsx`. |
| V6 | `web/src/components/CamposAtendimento.tsx` (`validarEdicao`) | Na edição do admin, um registro antigo com nome com número, NIS com DV errado ou contato fora do padrão bloqueava a edição de outro campo — o banco só aplica essas regras quando o campo muda. | Regras de formato só no campo alterado (como o pedido de correção, P10); obrigatórios continuam exigidos. Testes. |
| V7 | `CamposAtendimento.tsx` (edição e pedido de correção) | O contato antigo em texto livre ficava invisível (campo vazio), e o usuário não sabia o que estava registrado. | Dica "Registrado antes como: “…” (texto livre)…" ligada ao campo por `aria-describedby`. Testes em `FormCorrecao.test.tsx`. |
| V9 | `web/src/styles.css` (barra lateral recolhida) | O × da gaveta aparecia também no computador (a regra `.botao-icone`, declarada depois, vencia o `display: none` de `.lateral-fechar`), empurrando e cortando o logo na barra recolhida. | Regra mais específica (`.lateral .lateral-fechar`); cabeçalho da barra com a mesma altura/borda da barra do topo; logo centralizado na coluna dos ícones. Conferido com capturas (Chrome headless) nos dois temas. |
| V10 | `web/src/lib/auth.tsx` (`recarregarPerfil`) | Recarregar o perfil depois de salvar ligava o `carregando` global: o app inteiro virava "Carregando…", Meu perfil era desmontado e a mensagem "Perfil atualizado."/"Foto atualizada." se perdia. | Recarga silenciosa (sem o carregando global; em caso de erro mantém o perfil atual). |
| V8 | `web/src/components/EditorFoto.tsx` | Na Administração, todos os cartões tinham botões "Escolher foto"/"Remover foto" com o mesmo nome para leitor de tela. | Texto oculto "de <nome>" (ex.: "Escolher foto de Ana Souza"). Teste de teclado em `MeuPerfil.test.tsx`. |

### v2 — corrigidos pelo QA

| # | Arquivo | Problema | Correção |
|---|---|---|---|
| V1 | `web/src/lib/datas.ts` (`mascararDataBR`) | Corrigir **só o dia** de uma data (por exemplo, apagar "28" em `28/12/2026` para digitar outro dia, que é justamente o caso de uso do pedido de correção) embaralhava a data: `/12/2026` virava `12/20/26`. | Quando as barras existentes bastam para a quantidade de dígitos, cada parte fica no lugar. Apagar uma barra no meio refaz a máscara pelos dígitos. Testes em `tests/datasBR.test.ts` e `CampoData.test.tsx`. |
| V2 | `web/src/components/CampoData.tsx` (onBlur) | `5/3/2026` (dia e mês com 1 dígito) ficava "Data inválida". | Ao sair do campo, vira `05/03/2026`. Coberto por teste. |
| V3 | `web/src/pages/Correcoes.tsx` (botões de revisão) | Pedido pendente de atendimento já excluído mostrava **Aprovar**, e o servidor sempre recusava. | Sem o botão Aprovar nesse caso, com a orientação para rejeitar. Coberto por teste. |
| V4 | `web/src/components/Layout.tsx` (gaveta) | No celular, ao abrir a gaveta o foco ficava no ☰ (que vem depois da gaveta no DOM): o Tab ia para o conteúdo atrás do véu. Fechar pelo × deixava o foco perdido. | Foco no 1º item ao abrir; o × devolve o foco ao ☰ (o Esc já devolvia). Coberto por teste. |

### v1 — corrigidos pelo QA

| # | Arquivo | Problema | Correção |
|---|---|---|---|
| 1 | `web/src/App.tsx` | Admin sem CRAS ficava preso em "Aguardando liberação". | `liberado` aceita `papel === 'admin'` mesmo sem CRAS. |
| 2 | `web/src/components/FormAtendimento.tsx` | Falha ao carregar tipos deixava o formulário em "Carregando…" para sempre. | Estado `erroTipos` com **Tentar novamente**. |
| 3 | `web/src/styles.css` (`:focus-visible`) | Anel de foco âmbar com contraste ~2:1 no branco. | Anel duplo (contorno escuro + âmbar). |

### Contraste dos temas (WCAG AA, calculado a partir das variáveis de `styles.css`)

| Par | Claro | Escuro |
|---|---|---|
| texto / superfície | 14,1 | 14,1 |
| texto-suave / superfície · / fundo | 5,4 · 4,9 | 8,3 · 9,1 |
| primária (links) / superfície | 6,7 | 8,0 |
| branco / botão primário · sucesso · perigo | 5,2 · 5,4 · 6,6 | igual |
| erro / superfície | 6,6 | 7,2 |
| aviso / fundo de aviso | 7,9 | 9,7 |
| erro-texto / fundo de erro (confirmação "Descartar") · link "Descartar" / fundo do cronômetro | 6,8 · 6,7 | 9,4 · 8,1 |
| crédito (texto-suave / fundo da barra) | 5,4 | 8,7 |
| menu lateral (texto · item ativo) | 8,6 · 5,9 | 11,2 · 12,2 |
| banner (branco sobre o azul mais claro) | 5,2 | 8,7 |
| cabeçalho de tabela | 11,3 | 11,8 |
| contorno de campo (não-texto, mínimo 3) | 3,5 | 4,0 |

Todos os textos passam de 4,5:1. O âmbar do foco sozinho tem 2,0:1 no tema claro, mas o anel duplo
(contorno `--texto` de 14:1) atende o critério 1.4.11.

### Pendentes / recomendações (não bloqueiam o uso)

| # | Arquivo | Observação | Severidade |
|---|---|---|---|
| ~~P15~~ | `web/src/components/Cronometro.tsx` / `useCronometro.ts` | **Resolvido (28/12/2026):** link "Descartar este tempo" só com o cronômetro pausado (inclusive pausa automática) e tempo > 0, com confirmação inline ("Descartar o tempo registrado (hh:mm:ss)? Essa ação não pode ser desfeita."); zera estado e localStorage. Testes em `Cronometro.test.tsx`; roteiro 4.3, itens 6–8. | — |
| ~~P16~~ | `web/src/components/Layout.tsx` / `MeuPerfil.tsx` | **Resolvido (28/12/2026):** aviso "Complete seu perfil" no topo de todas as páginas (menos Meu perfil) enquanto faltar telefone **ou** @usuário, com link para Meu perfil; some ao salvar (recarga silenciosa do perfil, V10). Foto continua opcional: só uma dica discreta em Meu perfil. Testes em `App.test.tsx` e `MeuPerfil.test.tsx`; roteiro 4.1, itens 11–13. | — |
| P17 | `web/src/lib/cronometro.ts` (`normalizar`) | Um cronômetro **rodando** que atravessa a meia-noite (hora extra depois das 0h) é descartado à 0h, no meio do atendimento. | Baixa |
| P18 | `cronometro.ts` + servidor | Jornada longa: iniciado às 7h30, retomado depois das 17h e salvo depois das 19h30 passa de 12 h desde o início; o cronômetro é reiniciado com aviso (limite do servidor). Só acontece se o mesmo cronômetro ficar aberto o dia todo (ver P15). | Info |
| P19 | `web/src/components/Cronometro.tsx` | "iniciado às HH:MM" usa o fuso do aparelho; as pausas usam sempre o horário de Fortaleza. Só difere em aparelho com fuso diferente de UTC−3. | Info |
| P20 | `web/src/lib/validacao.ts` × `v3.sql` | A tela conta letras de qualquer alfabeto; o banco conta só letras latinas (A–Z e acentuadas). Um nome com menos de 3 letras latinas (ex.: grego) passa na tela e o banco recusa com a mesma mensagem. A regra "Use só letras, espaços, apóstrofo, hífen ou ponto" é só da tela (mais rígida que o banco, coerente). Telefone do perfil também é mais rígido na tela (DDD sem 0; celular com 9). | Info |
| P21 | `ARQUITETURA.md` 9.3 — dono: backend/segurança | O contrato ainda diz "autenticado ativo LÊ qualquer avatar"; a v3.sql agora restringe (própria / CRAS do coordenador / admin) e só aceita `<uid>/avatar.jpg\|png\|webp`. O app atual só mostra a foto do próprio usuário e as da Administração, então funciona; se no futuro aparecerem fotos de colegas para funcionário, elas cairão nas iniciais. Atualizar o contrato. | Info |
| ~~P22~~ | `web/src/pages/Gestao*.tsx`, `Gestao.test.tsx` | **Resolvido (28/12/2026, passada final):** integração da v5 concluída; `Gestao.test.tsx` verde, suíte inteira 42 arquivos / 452 testes e build ok. | — |
| ~~P23~~ | `web/src/lib/v5.test.ts`, `src/pages/RelatorioMensal.test.tsx`, `src/pages/Melhorias.test.tsx` | **Resolvido:** relatório mensal, melhorias (transições, roteiro, reabrir, comentar) e indicadores cobertos; contrato das RPCs em `tests/contratoRpc.test.ts`. | — |
| P24 | `docs/DEPLOY.md` item 9 — dono: segurança | A conferência pós-v5 cita só o `rls_test.sql`; incluir o `supabase/tests/v5_test.sql` (seção 3.2, passo 7). | Baixa |
| P25 | `supabase/tests/v5_test.sql` | Validado no PGlite (superusuário). No Supabase o SQL Editor roda como `postgres` (não superusuário): desligar trigger (dono da tabela) e inserir/apagar em `auth.users` funcionam no `rls_test.sql`, mas a 1ª execução real deve confirmar. Erro que não começa com `FALHA` = privilégio, não regra. | Info |
| P26 | v5 — `dias_disponiveis` | Usa o CRAS **atual** do servidor (sem histórico de lotação): quem muda de CRAS leva feriados do CRAS novo para meses passados (limitação documentada no contrato 11.2). | Info |
| P27 | Cenário 154,5 | O número do critério supõe out/2026 **sem** feriado cadastrado; com 12/10 cadastrado o correto é 152,38 (roteiro 3.3.1, item 1). | Info |
| P28 | `ARQUITETURA.md` 11.6 — dono: arquiteto | `redigir_melhoria` no código tem 2 parâmetros a mais, opcionais (`p_justificativa_urgencia`, `p_motivo_prazo`, default null): compatível com o contrato, mas o contrato deve citá-los. Demais assinaturas e todas as mensagens de erro da seção 11 conferem com a `v5.sql`. | Info |
| P29 | `20261228050000_v5.sql` (`mudar_estado_melhoria`) — dono: backend | Planejar **sem prioridade final** (mas com previsão) devolve "Informe a versão ou o mês previsto." — mensagem enganosa. A tela valida antes ("Informe a prioridade final."), então só aparece por chamada direta à API. Sugestão (migration futura): mensagem própria para prioridade. | Info |
| P30 | `docs/DEPLOY.md` 1.2.1 × `admin-usuarios` — dono: segurança | Com `SITE_ORIGINS` ausente ou sem o endereço do site, a função responde **sem cabeçalhos CORS**; o navegador bloqueia a resposta e o app mostra "O cadastro pelo aplicativo ainda não foi ativado…" — as mensagens "Função não configurada…"/"Origem não permitida." citadas no DEPLOY só aparecem nos Logs da função (ou via curl). Ajustar o texto do DEPLOY (o comportamento é seguro). | Baixa |
| P31 | `web/src/pages/RedefinirSenha.tsx` | Pelo link "Esqueci minha senha" a nova senha exige só 8 caracteres; na tela obrigatória da v5.1 exige também letra e número. Os dois atendem ao contrato (mín. 8); o banco aceita ambos. Unificar se quiser a mesma regra. | Info |
| P32 | `web/src/lib/dadosGestao.ts` (`buscarDesempenhoMetas`) | Paginação com `.range()` sem `.order()` (as outras RPCs paginadas ordenam). Só importa acima de 1.000 linhas (metas × meses no período); a ordem da função é estável na prática. Acrescentar `.order('mes').order('meta_id')` numa próxima versão. | Info |
| P12 | `web/src/components/Saudacao.tsx` | A saudação é calculada ao abrir a página. Quem deixa a página aberta de 11h50 até 12h10 continua vendo "Bom dia" até navegar. Entre 0h e 4h59 a saudação é "Boa noite" (escolha intencional para a madrugada). | Info |
| P13 | `web/src/components/BotaoTema.tsx` | O tema só acompanha mudanças do sistema **ao vivo** enquanto há um botão de tema na tela, ou seja, depois do login. Na tela de login, a mudança vale ao recarregar. | Info |
| P14 | `web/src/components/Layout.tsx` | A gaveta do celular não prende o foco (Tab pode sair dela para o conteúdo atrás do véu). Esc e o foco inicial funcionam. | Baixa |
| P3 | `web/src/pages/Painel.tsx` (`exportarDetalhe`) | No Excel, o código familiar com zeros à esquerda pode perder os zeros. Para preservar, abra por *Dados → De Texto/CSV* e marque a coluna como Texto. | Baixa |
| P5 | `web/src/pages/Administracao.tsx` | As abas não têm navegação por setas do teclado. Funcionam com Tab e Enter. | Baixa |
| P7 | `web/src/pages/RedefinirSenha.tsx` (dono: segurança) | Com "Secure password change" ligado no Supabase, a mensagem de reautenticação vem em inglês. O padrão do Supabase é desligado. | Info |

**Fechados na v3:** P8 (o servidor tolera relógio do aparelho até 10 min adiantado e ajusta o início),
P9 (excluir direto rejeita os pedidos pendentes com "Atendimento excluído pelo administrador."),
P10 (o pedido de correção valida só os campos alterados; o mesmo vale agora para a edição do admin, V6)
e P11 (Minhas solicitações mostra os nomes dos tipos propostos).

Os itens P1 e P4 da v1 foram resolvidos pela v2: só o admin edita, e o Esc fecha a gaveta.
P2 (código de "falha parcial", inofensivo) e P6 (admin precisa ter CRAS para registrar) continuam
como na v1, só informativos.

Conferido sem divergências contra a `v2.sql`: colunas (`inicio_em`, `fim_em`, `duracao_segundos`,
`solicitacoes_correcao.*`, incluindo `cras_id` e `snapshot`), parâmetros das RPCs
(`salvar_atendimento(p_id, p_dados, p_tipos)`, `solicitar_correcao(p_atendimento, p_tipo, p_motivo, p_dados, p_tipos)`,
`cancelar_correcao(p_id)`, `revisar_correcao(p_id, p_aprovar, p_resposta)`, `excluir_atendimento(p_id)`,
`relatorio_atendimentos(p_inicio, p_fim, p_cras, p_funcionario)` com `tempo_total_segundos`), chaves
permitidas em `p_dados` da correção (o frontend envia só `data`, `nis`, `codigo_familiar`, `nome_rf`,
`endereco`, `referencia`, `contato`, `observacoes`, `acoes_realizadas`, todas aceitas) e as mensagens
de erro do servidor, todas em português.

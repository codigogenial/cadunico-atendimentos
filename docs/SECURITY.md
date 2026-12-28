# Segurança e LGPD — Apontamento de Atendimentos (CadÚnico / CRAS)

O sistema guarda dados pessoais de famílias em situação de vulnerabilidade (nome do responsável
familiar, NIS, código familiar, endereço, contato, observações). Este documento resume as ameaças
consideradas, os controles implementados, o que precisa ser configurado manualmente e os riscos
que foram aceitos por causa da restrição de custo zero.

---

## 1. Arquitetura em uma frase

Site estático (React) no **GitHub Pages** conversando direto com o **Supabase Free**
(Postgres + Auth + API PostgREST). Não existe servidor intermediário: **toda regra de acesso
mora no banco (RLS + triggers + RPCs `security definer` com autorização explícita)**. A chave usada pelo navegador (anon/publishable) é pública por
definição; qualquer pessoa pode chamá-la com `curl`. Por isso o banco foi revisado supondo
exatamente isso.

---

## 2. Modelo de ameaças (resumido)

| Ator | O que pode tentar | Defesa |
|---|---|---|
| Anônimo na internet (tem a anon key, que está no site) | Ler/gravar tabelas, chamar RPCs, criar conta, adivinhar senhas, descobrir e-mails cadastrados | `anon` sem nenhum grant em tabelas e funções; cadastro público desligado; mensagens de login/"esqueci a senha" neutras; rate limit do Supabase Auth |
| Funcionário autenticado mal-intencionado (tem o próprio JWT) | Virar admin/coordenador, mudar o próprio CRAS, gravar em nome de outro, ler atendimentos alheios (direto, por *embed*, por RPC), alterar/apagar registros já salvos, forjar o tempo do cronômetro, usar a solicitação de correção para trocar dono/CRAS ou aprovar o próprio pedido | RLS em todas as tabelas; trigger `perfis_protege_campos`; **escrita em atendimentos só por RPC** (`salvar_atendimento` força `funcionario_id`/`cras_id` e só insere para não-admin); trigger barra UPDATE de não-admin; correções só por pedido aprovado por admin, com lista fechada de campos; cronômetro validado no servidor |
| Coordenador | Ler outro CRAS; editar atendimentos do CRAS; aprovar correções | RLS por `cras_id = meu_cras()` em `atendimentos`, `perfis`, `solicitacoes_correcao` e no relatório; coordenador só **cria** e **solicita** correção (no próprio CRAS); revisão só admin |
| Ex-funcionário (perfil inativado, sessão ainda válida) | Continuar acessando | `meu_papel()` retorna `null` para inativo: perde acesso no **próximo request**, mesmo com JWT válido |
| Admin descuidado | Rebaixar/inativar o último admin e trancar o sistema | Trigger `perfis_protege_ultimo_admin` |
| Golpista com e-mail falso de "redefinir senha" / link adulterado | Roubar o token do link, logar a vítima na conta dele | Redirect URLs exatas no Supabase; tela de nova senha mostra o e-mail da conta; demais sessões são encerradas após trocar a senha |
| Script injetado (XSS) | Roubar sessão e exfiltrar dados | React escapa tudo (sem `dangerouslySetInnerHTML`, sem `href` dinâmico); CSP `script-src 'self'`; `connect-src` restrito à origem exata do projeto Supabase no build |
| Planilha maliciosa (CSV) | Fórmula `=HYPERLINK(...)` no nome do RF executada no Excel do coordenador | `celulaCSV` prefixa `'` em células iniciadas por `= + - @ TAB CR` |
| Cadeia de suprimentos (GitHub Actions / npm) | Action com tag adulterada, dependência vulnerável | Actions fixadas por SHA; permissões mínimas por job; `npm ci` com lockfile; `npm audit` no CI; Dependabot |

---

## 3. Controles implementados

### 3.1 Banco (migrations `20261228000000_init.sql` + `20261228010000_seguranca.sql` + `20261228020000_v2.sql` + `20261228030000_v3.sql`)

- **RLS ligada nas 6 tabelas** (inclui `solicitacoes_correcao`); `anon` e `public` sem nenhum privilégio em tabelas, sequências e funções (inclusive para objetos futuros, via `alter default privileges`).
- **Funções `security definer`** (`meu_papel`, `meu_cras` e as de trigger) com `set search_path = ''` e nomes totalmente qualificados. Funções de trigger **não executáveis** via `/rest/v1/rpc` (revogadas de `authenticated`). Expostas a `authenticated` só: `hoje`, `meu_papel`, `meu_cras` (devolvem dados do próprio usuário), `relatorio_atendimentos` (`security invoker`, sujeita à RLS) e as RPCs da v2 (seção 3.1.1). A função interna `atendimento_gravar_interno` não é executável por ninguém via API.
- **Escalada de privilégio bloqueada**: não-admin não altera `papel`, `cras_id`, `ativo`, `email`, `id` do próprio perfil; não insere perfis; não altera perfis de outros.
- **Atendimentos**: no INSERT o trigger sobrescreve `funcionario_id = auth.uid()` e `cras_id = CRAS do perfil` (não dá para forjar); exige perfil ativo, CRAS atribuído e ativo; proíbe data futura e data absurda (`infinity`, antes de 2000). **v2: somente admin altera ou exclui** um atendimento já salvo; funcionário/coordenador pedem correção.
- **`atendimento_tipos`** segue o atendimento pai (não dá para ler/marcar tipos de atendimento alheio).
- **Perfil inativo**: perde leitura de atendimentos, CRAS, tipos e não edita nem o próprio nome (continua vendo só o próprio perfil, para o site mostrar "usuário inativo").
- **`salvar_atendimento(p_id, p_dados, p_tipos)`**: grava atendimento + tipos **na mesma transação**, exige ao menos 1 tipo, recusa tipo inexistente ou inativo (exceto o que já estava vinculado). Se algo falhar, nada é gravado.

#### 3.1.1 Versão 2 — escrita só por RPC, edição só admin, correções e cronômetro

- **Sem escrita direta**: `insert/update/delete` em `atendimentos` e `atendimento_tipos` foram **revogados** de `authenticated` (as políticas de escrita, agora só admin, ficam como segunda barreira). `solicitacoes_correcao` é só leitura (RLS) — sem nenhuma política de escrita.
- **RPCs `security definer`** (`salvar_atendimento`, `excluir_atendimento`, `solicitar_correcao`, `cancelar_correcao`, `revisar_correcao`): dentro delas a RLS **não** filtra, então cada uma faz a autorização explícita com `auth.uid()`/`meu_papel()`/`meu_cras()` (perfil ativo), tem `set search_path = ''` e nomes qualificados, e só elas são executáveis por `authenticated`.
  - `salvar_atendimento`: não-admin só **insere** (`p_id` nulo); `funcionario_id`, `cras_id` e `fim_em` enviados são descartados e substituídos pelo perfil/servidor. Admin insere e altera.
  - `excluir_atendimento`: só admin.
  - `solicitar_correcao`: só o **dono** do atendimento ou o **coordenador do CRAS** dele; mensagem idêntica para "não existe" e "sem permissão" (não revela registros alheios); **lista fechada de campos** (`data, nis, codigo_familiar, nome_rf, endereco, referencia, contato, observacoes, acoes_realizadas, duracao_segundos`) — `funcionario_id`, `cras_id`, `inicio_em`, `fim_em` e qualquer outra chave são recusados; tipos de valor JSON conferidos; data só `AAAA-MM-DD`, não futura, não anterior a 2000; duração inteira 1..43200 s; tipos ativos (ou já vinculados); **1 pendente por atendimento** (índice único parcial + `for update`).
  - `cancelar_correcao`: só o solicitante e só enquanto pendente.
  - `revisar_correcao`: só admin (o solicitante não aprova o próprio pedido, a menos que seja admin — que já pode editar); `for update` + checagem de status impede **aprovação dupla**; ao aplicar, refiltra as chaves permitidas e grava pela mesma função interna do `salvar_atendimento`, na mesma transação.
- **Visibilidade das solicitações**: solicitante vê as próprias; coordenador as do seu CRAS; admin todas. O `snapshot` (cópia do atendimento no momento do pedido) só é visível a quem já podia ver aquele atendimento naquele momento.
- **LGPD — exclusão minimiza o histórico**: trigger `atendimentos_minimiza_historico` (antes de qualquer DELETE em `atendimentos`, inclusive limpeza pelo SQL Editor) apaga NIS, código familiar, endereço, referência, contato, observações e ações realizadas do `snapshot` e dos `dados_propostos` das solicitações ligadas. Fica só o necessário para auditar a decisão: nome do RF, data, tipos, CRAS, funcionário, tempo, motivo e resposta.
- **Cronômetro (tempo gasto)** (regras da v2; a v3 alterou a tolerância — ver 3.1.2): para não-admin o servidor **define `fim_em = now()`** e recusa `inicio_em` no futuro (> 60 s), `inicio_em` com mais de 12 h, e `duracao_segundos` maior que `fim_em − inicio_em + 60 s` ou fora de 1..43200. O estado do cronômetro no navegador (localStorage) é tratado como entrada não confiável — o servidor é quem limita. Ver risco residual (seção 6).
- **Último administrador ativo** não pode ser rebaixado, inativado ou excluído pela aplicação (com trava contra corrida entre dois admins). O SQL Editor do painel continua podendo corrigir qualquer situação.

#### 3.1.2 Versão 3 — campos obrigatórios, cronômetro, perfil com foto (Storage)

- **Campos obrigatórios** (trigger `atendimentos_antes_gravar`, valem para toda gravação feita pela aplicação, inclusive admin; o SQL Editor fica livre): no INSERT, NIS com 11 dígitos, endereço e ações realizadas não vazios; no UPDATE nenhuma gravação pode **esvaziar** esses campos nem trocar o NIS por um inválido; a edição direta do admin (`salvar_atendimento` com `p_id`) exige os três preenchidos no resultado. **Nome do RF** sem dígitos e com ≥ 3 letras; **contato** só dígitos (DDD + número, 10 ou 11) — texto livre é recusado, não descartado. As mesmas regras valem em `solicitar_correcao` (proposta que esvazie NIS/endereço/ações, nome com número ou contato inválido é recusada). Registros antigos sem esses dados continuam válidos (sem `NOT NULL`); as regras de nome/contato só se aplicam quando o campo é inserido ou alterado.
- **Cronômetro**: o servidor continua definindo `fim_em = now()` e limitando `duracao_segundos` a 1..43200 (12 h). Tolerância de **10 min** para relógio do aparelho adiantado (`inicio_em` até `now() + 10 min`); `inicio_em` com mais de 12 h é recusado; `infinity`/`-infinity` recusados. Se a duração declarada passa do tempo decorrido desde `inicio_em`, o servidor **ajusta `inicio_em` para `fim_em − duração`** em vez de recusar. Isso **não amplia o limite**: a duração por registro continua ≤ 12 h e `inicio_em` nunca fica antes de `now() − 12 h` (provado no PGlite: início "no futuro" + 43200 s grava exatamente 12 h; 43201 s é recusado). Como o cliente já controlava `inicio_em` na v2, quem chama a API direto já podia declarar 12 h — ver risco residual.
- **Pausas automáticas (11:30 e 17:00, Fortaleza)** e o descarte do cronômetro de outro dia são regras **do navegador** (lógica pura em `lib/cronometro.ts`, calculada por timestamps, inclusive com a aba fechada). O estado no `localStorage` é **entrada não confiável**: `desserializar` valida tipos, números finitos e não negativos e a lista fechada de motivos; o servidor é quem impõe os limites. O botão Zerar foi removido; um cronômetro que o servidor recusaria (relógio inválido, > 12 h) é reiniciado ao tentar salvar.
- **Exclusão de atendimento**: o trigger `atendimentos_minimiza_historico` também marca as solicitações **pendentes** daquele atendimento como `rejeitada` (resposta "Atendimento excluído pelo administrador.", revisor = quem excluiu, data), além de remover os dados pessoais do snapshot/dados propostos.
- **Perfil** (`telefone`, `usuario`, `avatar_path`): o próprio usuário (ativo) altera nome, telefone, nome de usuário e foto; `papel`, `cras_id`, `ativo`, `email`, `id`, `created_at` continuam só admin (trigger `perfis_protege_campos`, testado também com UPDATE que mistura campo permitido + proibido). Trigger `perfis_normaliza` (`security definer`, `search_path = ''`, não executável via RPC): telefone só dígitos (10/11), `usuario` minúsculo `^[a-z0-9._]{3,30}$` (sem homóglifos Unicode), **único sem diferenciar maiúsculas** (índice único em `lower(usuario)` + checagem com mensagem amigável), `avatar_path` obrigatoriamente `<id do próprio perfil>/<arquivo>` sem subpastas nem `..` (trigger + `CHECK`): não dá para apontar a foto para o arquivo de outra pessoa. A RLS de `perfis` não mudou: funcionário vê só o próprio perfil; coordenador, os do seu CRAS; admin, todos — o **telefone** dos colegas não fica visível a funcionários.
- **Storage — bucket `avatares`**: **privado**, limite **1 MB**, `allowed_mime_types` = jpeg/png/webp (SVG/HTML recusados pelo tipo declarado). Políticas em `storage.objects`, todas `to authenticated` e restritas a `bucket_id = 'avatares'` (nada para `anon`, nada em outros buckets, inclusive para admin):
  - **Leitura**: perfil ativo e só as fotos dos perfis que ele **já pode ver** (a subconsulta em `public.perfis` passa pela RLS de perfis): a própria; coordenador, as do seu CRAS; admin, todas. A exibição usa `createSignedUrl` (1 h).
  - **Gravação/atualização**: somente o arquivo `<seu uid>/avatar.jpg|png|webp` (no máximo 3 arquivos por pessoa); renomear/mover para fora desse padrão é recusado. Admin grava no mesmo formato para qualquer uid.
  - **Exclusão**: só na própria pasta; admin apaga qualquer objeto do bucket (limpeza).
  - Inativo e anônimo: nada.
- **Grants v3**: nenhuma função nova exposta; `perfis_normaliza` revogada de `authenticated`; `anon`/`public` sem `execute` em nenhuma função de `public`; toda função `security definer` com `search_path = ''` (verificado por varredura em `pg_proc`).

Revisão de segurança da v3 (PGlite com schema `storage` simulado, migrations init + seguranca + v2 + v3 aplicada **2x**): achados e correções na seção 7.

Os ataques acima foram reproduzidos (e bloqueados) num Postgres local (PGlite) com papéis
`anon`/`authenticated` e `auth.uid()` simulados: 55 verificações na v1 e mais 39 ataques específicos da v2
(chaves proibidas na correção, atendimento alheio, enumeração, autoaprovação, aprovação dupla, pendente
duplicado, escrita direta, função interna, cronômetro forjado, datas absurdas, minimização após exclusão),
além do roteiro `supabase/tests/rls_test.sql`.

### 3.2 Site (web/)

- Usa **somente** a anon/publishable key. A `service_role` não aparece no código nem no workflow.
- **CSP** via `<meta>` no build: `default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`; `connect-src` **e `img-src`** são reescritos no build para a **origem exata** do projeto (`https://<ref>.supabase.co`); `img-src` aceita também `data:` e `blob:` (prévia local da foto) — imagens não executam script.
- **Foto do perfil**: o arquivo escolhido é validado (jpeg/png/webp, ≤ 5 MB, não vazio), decodificado por `createImageBitmap` e **redesenhado num canvas 256×256 JPEG** antes do envio — o reencode descarta EXIF/GPS e qualquer conteúdo que não seja pixel. Envio sempre para `<uid>/avatar.jpg` com `contentType: image/jpeg`; exibida por URL assinada (1 h, cache em memória) com `referrerPolicy="no-referrer"`; sem foto ou com erro, mostra as iniciais (texto escapado pelo React).
- `referrer` = `no-referrer` (o token do link de e-mail não vaza por cabeçalho Referer); sem analytics, fontes ou scripts de terceiros; sem *source maps* publicados.
- Sem `dangerouslySetInnerHTML`, `innerHTML`, `eval` ou `href` montado a partir de dados. Motivo, resposta, dados propostos e snapshot das correções são exibidos como texto (React escapa).
- Tema claro/escuro aplicado por módulo JS (`temaInicial.ts`), sem script inline — a CSP continua `script-src 'self'` sem `'unsafe-inline'`. Valores lidos do `localStorage` (tema, cronômetro, menu recolhido) são validados (lista fechada / tipos e limites) e só afetam a própria tela.
- Telas de admin (Correções, Administração) são escondidas na UI, mas a proteção real é o banco: um não-admin que abrir a rota não consegue ler nada além do seu escopo nem revisar.
- Fluxo de recuperação: o fragmento `#access_token=...` é lido e removido da URL; mensagens de erro do link são traduzidas (nunca refletidas cruas). A tela de nova senha mostra o e-mail da conta e oferece "sair". Após trocar a senha, as **outras sessões da conta são encerradas** (`signOut({ scope: 'others' })`).
- "Esqueci a senha" sempre responde a mesma mensagem (não revela se o e-mail existe).
- CSV com proteção contra injeção de fórmula.

### 3.3 GitHub

- Workflow com `permissions: {}` no topo; `build` só `contents: read`; `deploy` só `pages: write` + `id-token: write`.
- Actions fixadas por **SHA de commit**; `persist-credentials: false`; `npm ci` (lockfile) + `npm audit --audit-level=high --omit=dev` + testes antes do build.
- Secrets do deploy: só `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (ambos públicos por natureza).
- `.github/dependabot.yml` para atualizações de npm e Actions.
- **Preservação de dados (v5)** — `backup.yml`, `keepalive.yml`, `restaurar-teste.yml` + `scripts/backup/*` (detalhes na seção 8 e em `docs/BACKUP.md`):
  - `permissions: {}` no topo; por job só `contents: read` (checkout), `actions: read` (baixar artifact no teste de restauração) ou `actions: write` (job isolado, **sem secrets**, que só chama `PUT .../workflows/{id}/enable`); sem gatilho `pull_request`/`pull_request_target`; `if: github.ref == 'refs/heads/main'`; `concurrency`; `timeout-minutes`.
  - Secrets sensíveis só em **environments restritos à `main`**: `backup` (`SUPABASE_DB_URL`, `BACKUP_PASSPHRASE`) e `keepalive` (`KEEPALIVE_EMAIL`, `KEEPALIVE_PASSWORD`). Nenhuma `service_role` no GitHub (ADR-012).
  - Actions por SHA: `actions/checkout` v7.0.1, `supabase/setup-cli` v3.2.0 (CLI fixo `2.122.1`), `actions/upload-artifact` v7.0.2. Keepalive só com `curl` + `jq`.
  - Segredos nunca em log: sem `set -x`; `::add-mask::` para connection string, senha do banco decodificada, passphrase, token e refresh token; senha do GPG por **stdin** (`--passphrase-fd 0`); senha do banco por `PGPASSWORD` (a URL é decomposta em `PG*`); JSON de login montado pelo `jq` a partir de `env`; cabeçalhos `apikey`/`Authorization` via `curl -H @arquivo` (fora do argv). Exceção conhecida: `supabase db dump --db-url` recebe a URL por argv (o CLI não aceita por variável) — runner efêmero e de uso exclusivo, valor mascarado.
  - Logs só com status, tamanhos, sha256 e **contagens por tabela**; erros do CLI passam por filtro que remove URLs `postgres://` e só as 15 últimas linhas; erros do `psql` na restauração são cortados em 160 caracteres e só linhas `ERROR/psql:` (um erro de COPY poderia citar uma linha de dados).

---

## 4. Checklist de configuração (manual, uma vez)

### Supabase (painel)

- [ ] Rodar `20261228000000_init.sql`, **depois** `20261228010000_seguranca.sql`, depois `20261228020000_v2.sql`, depois `20261228030000_v3.sql`, depois `seed.sql` (todas idempotentes).
- [ ] **Storage** (após a v3): conferir em *Storage → Buckets* que `avatares` está **Private**, limite 1 MB e tipos `image/jpeg, image/png, image/webp`; em *Storage → Policies* devem existir só `avatares_select/insert/update/delete` para esse bucket. **Não** marcar o bucket como público.
- [ ] **Authentication → Sign In / Providers**: *Allow new users to sign up* **desligado**; *Anonymous sign-ins* **desligado**; *Confirm email* ligado; senha mínima **8+** (ideal 10+); *Secure email change* ligado; *Secure password change / reauthentication* ligado, se existir; *Leaked password protection* ligado, se existir no plano.
- [ ] **Email OTP Expiration** ≤ **3600 s**.
- [ ] **URL Configuration**: *Site URL* = `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`; *Redirect URLs* = esse endereço **exato**, sem `*`/`**`. Remover `localhost` depois dos testes.
- [ ] **Rate Limits**: manter os padrões (não aumentar).
- [ ] **Sessions** (se existir): detecção de reuso de refresh token ligada; *inactivity timeout* opcional (ex.: 8 h).
- [ ] **Advisors → Security Advisor**: rodar e não deixar alertas de "RLS disabled" ou "function search_path mutable".
- [ ] **Integrations / Data API**: expor só o schema `public` (padrão). Não criar *views* sem `security_invoker = true`.
- [ ] Nunca usar a `service_role`/secret key fora do painel. Se ela vazar: **Project Settings → API → Roll/Revoke** imediatamente.
- [ ] 2FA na conta do Supabase; só pessoas necessárias como membros da organização.
- [ ] Se configurar SMTP próprio (Brevo/Gmail), usar senha de app e guardá-la só no painel.

### GitHub

- [ ] *Settings → Actions → General → Workflow permissions*: **Read repository contents**.
- [ ] *Environments → github-pages*: deploy só da `main`.
- [ ] Ruleset na `main`: sem *force push* e sem exclusão.
- [ ] Dependabot alerts + security updates; Secret scanning + Push protection.
- [ ] 2FA na conta; *Enforce HTTPS* no Pages.

### Operação

- [ ] Um usuário por pessoa; nunca compartilhar login.
- [ ] Inativar no mesmo dia quem sair da equipe (o acesso cai no próximo clique). Para encerrar também o login, em **Authentication → Users** use *Ban user* ou exclua o usuário de autenticação (só se ele não tiver atendimentos; senão apenas inative).
- [ ] Revisar a lista de usuários e papéis a cada mês; manter **pelo menos 2 admins** ativos.

### Preservação de dados (v5) — ver `docs/BACKUP.md`

- [ ] Environment `backup` com *Deployment branches*: só `main`; secrets `SUPABASE_DB_URL` (Session pooler, porta 5432, senha URL-encoded) e `BACKUP_PASSPHRASE` (≥ 32 caracteres aleatórios; o guia gera 48 hex).
- [ ] `BACKUP_PASSPHRASE` guardada **fora do GitHub em 2 lugares** (cofre de senhas institucional + envelope lacrado no cofre da Secretaria).
- [ ] Environment `keepalive` (só `main`); secrets `KEEPALIVE_EMAIL`, `KEEPALIVE_PASSWORD`; usuário técnico criado no painel com senha aleatória e **imediatamente** `ativo = false`, `cras_id = null` (nunca reativar; nunca dar papel).
- [ ] Nenhum environment com "Required reviewers" que bloqueie o agendamento; nenhum secret de banco em *repository secrets*.
- [ ] Rodar Keepalive, Backup e Restaurar (teste) manualmente uma vez e confirmar ✓ verde.
- [ ] **Backup manual antes de toda migration** (11.0 regra 6).
- [ ] Mensal: Restaurar (teste) verde + cópia do artifact (cifrado) fora do GitHub; manter 12 meses e apagar as mais antigas.
- [ ] Semestral: abrir uma cópia no Windows (Gpg4win) para provar que a passphrase guardada está correta; apagar os arquivos abertos.
- [ ] Anual: trocar a senha do banco (Project Settings → Database → Reset) e atualizar `SUPABASE_DB_URL`.

---

## 5. LGPD — orientações

- **Bases legais**: tratamento de dados pessoais para **execução de políticas públicas** pela administração pública (art. 7º, III) e, no que houver dado sensível, **art. 11, II, "b"**; o tratamento deve servir à finalidade pública do CadÚnico/CRAS (arts. 23 a 30). Registrar o sistema no inventário de dados do município e informar o encarregado (DPO) municipal.
- **Finalidade e minimização**: registrar somente o necessário para comprovar e organizar o atendimento. Nos campos livres (*Observações*, *Ações realizadas*) **não** escrever informações de saúde, violência, orientação sexual, religião, dados de crianças além do necessário, senhas de cartão ou números de documentos que não são pedidos.
- **Acesso mínimo**: funcionário vê só os próprios registros; coordenador, só o seu CRAS; admin, tudo. Conceder `admin`/`coordenador` só a quem precisa.
- **CSV exportado** (Painel) **contém dados pessoais** (nome, NIS, endereço, contato). Baixar só quando necessário, salvar em pasta com acesso restrito (nunca em computador público, pendrive sem senha, WhatsApp, e-mail pessoal ou nuvem pessoal) e **apagar depois do uso** (inclusive da pasta Downloads e da lixeira). Prefira exportar só o período e o CRAS necessários.
- **Backups** (pg_dump/CSV do painel): mesma regra; manter só as últimas cópias necessárias, protegidas, e apagar as antigas.
- **Retenção**: definir com a gestão/DPO por quanto tempo os atendimentos ficam no sistema (sugestão: o prazo exigido pelas normas do CadÚnico/arquivo público municipal). Depois disso, o admin exclui os registros antigos pelo SQL Editor (ex.: `delete from public.atendimentos where data < '2021-01-01';`) após gerar os relatórios agregados (sem dados pessoais) que precisarem ser guardados.
- **Direitos do titular**: pedidos de acesso/correção de uma família são atendidos pelo CRAS; a correção de registros já salvos é feita pelo admin (diretamente ou aprovando a solicitação de correção do funcionário). Ao excluir um atendimento, os dados pessoais dele também saem do histórico de solicitações (fica só nome, data e tipos para auditoria).
- **Motivo/resposta das correções** são texto livre: não escrever ali dados sensíveis da família; descrever só o erro ("NIS digitado errado", "registro duplicado").
- **Computadores compartilhados**: sempre clicar em **Sair** ao terminar; não salvar a senha no navegador de máquinas de uso comum.

### Incidente de segurança (vazamento, acesso indevido, perda de celular/computador logado)

1. **Conter**: inativar o(s) usuário(s) envolvido(s) em *Administração* e, no Supabase, *Authentication → Users → (usuário) → Ban* / trocar a senha. Se suspeitar de vazamento de chave `service_role`/secret, gire as chaves em *Project Settings → API*. Se a conta do Supabase/GitHub foi comprometida, troque senhas e revise membros e 2FA.
2. **Preservar evidências**: no Supabase, *Logs → Auth / API* (o plano Free guarda por pouco tempo, ~1 dia: copie/print logo). Anote horários, usuários e o que foi acessado.
3. **Avaliar**: quais famílias/dados foram expostos, por quem, por quanto tempo.
4. **Comunicar**: o encarregado (DPO) do município. Havendo risco ou dano relevante aos titulares, o controlador (Prefeitura) comunica a **ANPD** e os titulares em **até 3 dias úteis** (Resolução CD/ANPD nº 15/2024).
5. **Corrigir e registrar** a causa e as medidas tomadas.

---

## 6. Riscos residuais aceitos (custo zero)

| Risco | Por que existe | Mitigação |
|---|---|---|
| **anon key pública** | É o modelo do Supabase para sites estáticos | Toda a segurança está na RLS; `anon` sem grants |
| **Sessão (JWT + refresh token) no `localStorage`** | Padrão do supabase-js sem servidor próprio; um XSS conseguiria lê-la | CSP restritiva, React sem HTML cru, sem scripts de terceiros, JWT de 1 h, "Sair" revoga a sessão |
| **Sem cabeçalhos HTTP próprios** (GitHub Pages não permite): sem `frame-ancestors`/`X-Frame-Options`, HSTS do domínio github.io | Hospedagem gratuita estática | CSP via `<meta>`; risco de *clickjacking* baixo (ações exigem digitação) |
| **Fixação de sessão via link de recuperação** (fluxo *implicit*) | O fluxo PKCE quebraria o "esqueci a senha" aberto em outro aparelho | Tela mostra o e-mail da conta + botão sair; Redirect URLs exatas |
| **Retrodatar atendimento** (qualquer data desde 2000 no dia do registro) | Necessário para lançar atendimentos esquecidos | `created_at` é imutável e fica registrado; coordenador pode conferir |
| **Tempo do cronômetro é declarado pelo navegador** | Sem servidor próprio não há relógio confiável do lado do cliente; o banco só vê `inicio_em` e `duracao_segundos` no momento de salvar | Servidor limita: fim = agora, início entre 12 h atrás e 10 min no futuro, duração 1 s..12 h. **v3**: se a duração passa do tempo decorrido, o início é recuado para `fim − duração` (tolerância a relógio adiantado) — o teto de 12 h por registro não muda, mas `inicio_em` gravado pode não ser o que o aparelho enviou. Alguém pode **declarar até 12 h** por registro chamando a API, inclusive em **registros sobrepostos** (dois de 12 h no mesmo dia = 24 h) e **atravessando o almoço/fim do expediente** (as pausas automáticas são só do navegador). Use o tempo como indicador gerencial, não como prova; para auditar, o admin pode rodar no SQL Editor a consulta de sobreposição abaixo |
| **Fotos de perfil** (bucket privado) | Quem pode ver o perfil pode ver a foto; URL assinada vale 1 h e funciona sem login enquanto não expira (se for copiada/compartilhada) | Bucket privado, URLs curtas, foto reduzida a 256×256 sem EXIF; foto é opcional (orientar: só rosto, sem documentos/crianças) |
| **Conteúdo do arquivo da foto não é inspecionado pelo servidor** | O Storage confere só o tipo **declarado** e o tamanho; quem usa a API direto pode enviar bytes que não são imagem (ou com EXIF) declarados como `image/jpeg` | Tipos limitados a jpeg/png/webp (nunca SVG/HTML), 1 MB, só no próprio arquivo `<uid>/avatar.*`, bucket privado; servido com `Content-Type` de imagem pelo domínio `*.supabase.co`, que não guarda a sessão do site (o token fica no `localStorage` do github.io); o site só exibe via `<img>` (sem execução) |
| **Nome de usuário revela existência** ("já está em uso") | Necessário para escolher um nome único | Só para usuário autenticado e ativo; nome de usuário não serve para login (login é por e-mail) e não revela e-mail |
| **Nome do RF com dígitos não-ASCII** (ex.: "１" de largura total) passa na regra "sem números" | A regra usa `[0-9]`, independente de locale | Só afeta a qualidade do cadastro (não é falha de acesso) |
| **Spam de solicitações** (pedir, cancelar, pedir de novo) | Sem rate limit por usuário no plano Free | Só 1 pendente por atendimento; tamanhos limitados; tudo fica com autor e data |
| **Snapshot mantém o estado antigo** | O histórico precisa mostrar o que foi pedido | Visível só a quem podia ver o atendimento; dados pessoais removidos quando o atendimento é excluído. Se o admin reatribuir um atendimento a outro funcionário/CRAS, o solicitante antigo continua vendo o snapshot dos próprios pedidos |
| **Inativado mantém o login** até o token expirar (mas sem acesso a dados) | Supabase Auth é separado do perfil | Acesso a dados cai no próximo request; usar *Ban user* para encerrar o login |
| **Limites do plano Free**: pausa após 7 dias sem uso, sem backup baixável automático, logs curtos (~1 dia), e-mail embutido só para testes, sem SLA | Custo zero | Keepalive 2×/semana; backup semanal cifrado + teste mensal de restauração (seção 8, `docs/BACKUP.md`); SMTP gratuito próprio |
| **Repositório público** | Pages grátis exige repo público | Nenhum dado, senha ou chave secreta no código |
| **Sem trilha de auditoria completa** (quem alterou o quê) | Mantido simples | `created_at`/`updated_at`; v2: alterações de não-admin só por solicitação (fica autor, motivo, revisor, resposta e data); edições **diretas** do admin não ficam registradas além do `updated_at` — conceder `admin` a poucas pessoas; logs da API no painel |

### Consulta de auditoria — tempos sobrepostos (SQL Editor)

```sql
select a.funcionario_id, a.id, b.id as sobreposto, a.inicio_em, a.fim_em, b.inicio_em as b_inicio, b.fim_em as b_fim
  from public.atendimentos a
  join public.atendimentos b
    on b.funcionario_id = a.funcionario_id and b.id <> a.id and a.id < b.id
   and tstzrange(a.inicio_em, a.fim_em) && tstzrange(b.inicio_em, b.fim_em)
 where a.inicio_em is not null and b.inicio_em is not null
   and a.data >= current_date - 30
 order by a.funcionario_id, a.inicio_em;
```

(Pequenas sobreposições de segundos/minutos são normais por diferença de relógio do aparelho; olhar as grandes.)

---

## 7. Revisão de segurança da versão 3 (28/12/2026)

Testes adversariais no PGlite (`storage.objects` simulado com RLS, papéis `anon`/`authenticated`, `auth.uid()` por claims), além dos roteiros de QA.

| # | Achado | Severidade | Prova | Correção |
|---|---|---|---|---|
| 1 | Política de gravação do bucket aceitava **qualquer nome** dentro da pasta do usuário (`<uid>/x.html`, `<uid>/a/b/c.jpg`, milhares de arquivos) → um funcionário podia **encher a cota de 1 GB** do plano Free (DoS do Storage para todos) e guardar arquivos arbitrários | Média | `insert into storage.objects ... '<uid>/x.html'` aceito na versão original | Gravação/renomeação só em `<uid>/avatar.{jpg,png,webp}` (≤ 3 arquivos por pessoa); admin no mesmo formato |
| 2 | Leitura do bucket liberada a **qualquer autenticado ativo** → funcionário via a foto de todos e, listando o bucket, obtinha os **ids de todos os usuários** (o perfil dos colegas não é visível a ele) | Baixa/Média (LGPD: imagem é dado pessoal) | funcionário lia 2 de 2 avatares | Leitura só das fotos dos perfis que a RLS de `perfis` já mostra (própria; coordenador: CRAS; admin: todas) |
| 3 | Ajuste de `inicio_em` (P8) | Informativo | 43200 s com início "no futuro" grava 12 h exatas; 43201 s recusado; `±infinity` recusados | Sem mudança: limite real continua 12 h por registro; sobreposição documentada como risco residual + consulta de auditoria |

Sem achados em: escalada via `usuario/telefone/avatar_path`, `avatar_path` para arquivo alheio, unicidade com maiúsculas, homóglifos no nome de usuário, perfil alheio, path traversal (`..`), outro bucket, inativo/anon no Storage, obrigatórios em trigger/`solicitar_correcao`, rejeição automática de pendentes na exclusão, grants/`search_path` das funções novas ou recriadas, CSP, `dangerouslySetInnerHTML`, leitura do `localStorage`.

---

## 8. Versão 5 — preservação de dados: keepalive, backup e restauração (28/12/2026)

Escopo: `.github/workflows/{keepalive,backup,restaurar-teste}.yml`, `scripts/backup/*`, `docs/BACKUP.md`
(ARQUITETURA 11.0 e 11.7; ADR-010, 011, 012, 014). A revisão adversarial do `v5.sql` está na seção 9.

### 8.1 Desenho

- **Backup** (semanal + manual): `supabase db dump` (CLI 2.122.1, procedimento oficial) → `roles.sql`, `schema.sql`,
  `data.sql` (COPY; inclui `auth.users` e metadados do Storage) + `auth_storage.sql` (gerado, ver 8.2 #2) + `manifest.json`
  (versão do Postgres, tamanho, contagens por tabela, assinatura de privilégios — **sem dados pessoais**) → `tar.gz` →
  GPG simétrico **AES-256**, S2K iterado SHA-512 (65 011 712), MDC (pacote CFB+MDC v4, abre em qualquer GnuPG ≥ 2.2 / Gpg4win) →
  conferência de que o arquivo abre → `sha256` → artifact `backup-AAAA-MM-DD` (só `.tar.gpg` + `.sha256`), 90 dias →
  `shred` dos arquivos em claro → `registros_operacao` (`ok`/`falha`, só números) **apenas se a tabela existir** (`to_regclass` + `\if`).
- **Keepalive**: usuário técnico inativo e sem CRAS → `POST /auth/v1/token` → `POST /rest/v1/rpc/hoje` → `POST /auth/v1/logout`.
  Nenhuma RPC para anon. Job separado, sem secrets, com `actions: write` reativa `keepalive`, `backup` e `restaurar-teste`
  (e o backup reativa os outros dois — redundância contra a desativação de cron após 60 dias).
- **Teste de restauração** (mensal + manual): baixa o artifact da última execução verde do Backup na `main`
  (`gh run download`, `actions: read`), confere `sha256`, decifra **só com a `BACKUP_PASSPHRASE`** (não referencia a connection
  string), confere manifesto × `data.sql`, sobe Supabase local descartável (Postgres do manifesto) e aplica, numa única
  transação, `pre_restauracao.sql` → `roles.sql` → `schema.sql` → `replica` → `data.sql` → `auth_storage.sql`; depois
  `sanidade.sql` (contagens = manifesto; RLS em todas as tabelas de `public`; funções-chave; **anon sem nenhum privilégio**;
  funções internas não executáveis por `authenticated`; triggers/políticas de auth/storage) e compara a **assinatura de
  privilégios** de anon/authenticated/PUBLIC com a de produção. Log: só "OK" / "FALHOU: <tabela/objeto e números>".

### 8.2 Achados (provados no PGlite — `scripts/backup/teste_sql.mjs`, 12/12 verificações)

| # | Achado | Severidade | Prova | Correção |
|---|---|---|---|---|
| 1 | **Escalada de privilégio após restaurar**: o Supabase tem *default privileges* que dão `GRANT ALL` em tabelas/funções novas do `public` a `anon` e `authenticated`. O `pg_dump` só emite GRANT/REVOKE relativos ao `acldefault`, não revoga o que não existia em produção. Restaurar o `schema.sql` num projeto novo devolveria a **anon** (qualquer pessoa com a chave do site) `EXECUTE` em `atendimento_gravar_interno` e nas funções de trigger, e `INSERT/DELETE` nas tabelas (contidos só pela RLS) | **Alta** (no dia da emergência) | Banco com os default privileges do Supabase + DDL/ACL como o dump emite: `anon executa interna, anon le/grava cras, authenticated executa interna, authenticated grava cras`; com `pre_restauracao.sql` antes: nenhum | `scripts/backup/pre_restauracao.sql` (revoga os default privileges antes do schema; é o procedimento oficial) obrigatório no teste mensal e no passo a passo de emergência; `sanidade.sql` falha se anon tiver qualquer privilégio; **assinatura** dos privilégios de anon/authenticated/PUBLIC (`assinatura_acl.sql`) gravada no manifesto e comparada após restaurar |
| 2 | **Backup "oficial" perde triggers de `auth.users` e políticas do Storage**: o `db dump` exclui os schemas `auth`/`storage`, então `on_auth_user_created`, `on_auth_user_email_changed` e `avatares_*` não estão no `schema.sql`. Projeto restaurado: usuário novo fica **sem perfil**; bucket sem regras | Média (disponibilidade/segurança pós-restauração) | Gerado `auth_storage.sql` (1 trigger, 2 políticas no modelo); após `drop`, reaplicado 2× (idempotente) recria os objetos com definição idêntica e o trigger volta a criar perfil | `extras_auth_storage.sql` gera, no momento do backup, `drop … if exists` + `create` de todo trigger em `auth.*`/`storage.*` que chama função do `public` e de toda política em `auth.*`/`storage.*` — acompanha migrations futuras sem manutenção manual; contagens no manifesto e conferidas na sanidade |
| 3 | **Tokens de sessão em backup público**: o dump padrão leva `auth.sessions`, `auth.refresh_tokens`, `auth.flow_state`, `auth.one_time_tokens`, `auth.mfa_amr_claims` e `auth.audit_log_entries` (IPs) | Baixa (cifrado) / LGPD (minimização) | Lista do CLI (`DATA_DUMP_KEPT_SCHEMAS` inclui `auth`) | Excluídas com `-x`; após restaurar todos entram de novo (as senhas/hashes de `auth.users` continuam) |
| 4 | Manifesto contado no banco ao vivo divergiria do dump se houver uso durante o backup (manual em horário de expediente) → falso alarme no teste | Baixa | — | Contagens tiradas do próprio `data.sql` (linhas de cada bloco `COPY`); a restauração confere manifesto × `data.sql` e banco restaurado × manifesto |
| 5 | Supabase CLI v3 (reescrita, padrão "latest") muda flags (`--db-url` obsoleto) e escolhe a imagem do `pg_dump` pelo `major_version` do config, não pelo servidor | Informativo | Código-fonte do CLI v3.8.0 | CLI **fixo em 2.122.1** (linha v2 de manutenção, Go, procedimento documentado); projeto temporário com `major_version` = versão do servidor lida antes do dump |
| 6 | `curl -H "Authorization: Bearer $TOKEN"` e `gpg --passphrase "$X"` exporiam segredos no argv/`ps` | Baixa (runner exclusivo) | — | Cabeçalhos por arquivo (`-H @arq`, 600), corpo do login pelo `jq` a partir de `env`, passphrase por stdin |

Sem achados em: `upload-artifact` sobe só os dois arquivos cifrados (caminhos explícitos, `if-no-files-found: error`);
arquivo adulterado (1 byte) é recusado pelo GPG (MDC) e pelo `sha256`; senha errada é recusada; `BACKUP_PASSPHRASE`
< 32 caracteres aborta o backup; connection string com símbolos URL-encoded é decodificada corretamente (`%40`→`@`, `%2F`, `%23`);
porta 6543/conexão direta geram aviso; URL do Supabase fora de `https://<ref>.supabase.co` é recusada no keepalive;
`shellcheck` 0.12 e `actionlint` 1.7.12 sem apontamentos.

### 8.3 Riscos residuais (preservação)

| Risco | Mitigação / observação |
|---|---|
| **`SUPABASE_DB_URL` dá acesso total** e fica no GitHub | Environment só da `main`, sem gatilho de PR, actions por SHA, job do backup sem `actions:write`; quem tem *write* no repositório pode alterar um workflow na `main` e ler o secret — manter só 1–2 pessoas com escrita, 2FA, ruleset na `main`; rotação anual da senha do banco |
| Artifacts e logs de repositório público são públicos (qualquer conta GitHub baixa) | AES-256 + passphrase de 192 bits; logs com contagens por tabela (revelam volume de atendimentos/usuários — não são dados pessoais) |
| **Perda da passphrase = perda de todos os backups** | 2 cópias fora do GitHub; exercício semestral de abrir uma cópia |
| Retenção de 90 dias no GitHub; perda de até 7 dias de lançamentos entre backups | Cópia mensal manual fora do GitHub (12 meses); backup manual antes de mudanças; Q4 (repositório privado com PAT) segue pendente |
| Fotos (Storage) fora do backup | Reenvio pelo usuário; `avatar_path` zerado no passo a passo (ADR-012) |
| Configurações do painel (Auth, Site URL, SMTP, rate limits) fora do backup | Checklist da seção 4 / DEPLOY.md refeito na emergência |
| Teste de restauração usa a imagem local do CLI; versões de `auth`/`storage` podem diferir do projeto hospedado (coluna nova no `auth.users`) | Falha aparece no teste mensal (e-mail) antes de uma emergência real |
| Cron do GitHub atrasa/pula; desativação após 60 dias | Horários "quebrados", reativação mútua via API, aviso de backup atrasado (> 8 dias) na Administração (frontend v5) |
| Usuário técnico do keepalive: se a senha vazar, o atacante obtém só a data; se alguém **ativar** esse perfil, vira login comum | Nunca ativar; revisão mensal de usuários (seção 4) |
| CLI v2 recebe só correções de segurança | Reavaliar migração para v3 (flags `--remote`, `config.jsonc`) em 2027, validando com o teste de restauração; Dependabot não atualiza a versão do CLI |
| `supabase db dump --db-url` recebe a URL por argv | Runner efêmero e exclusivo; valor mascarado; o CLI não oferece variável de ambiente para isso |
| Arquivos abertos no Windows (restauração/exercício) contêm dados pessoais em claro | BACKUP.md: só em computador institucional com senha, apagar com Shift+Delete e esvaziar a Lixeira; nunca enviar por e-mail/WhatsApp |

**Regra para migrations futuras**: objetos em `auth.*`/`storage.*` são capturados automaticamente por `auth_storage.sql`; se uma
migration criar objeto em **outro** schema gerenciado pelo Supabase (ex.: `cron`, `realtime`), estender
`scripts/backup/extras_auth_storage.sql` e `sanidade.sql`. Toda função interna nova deve entrar na lista do item 5 da `sanidade.sql`.

---

## 9. Revisão adversarial da migration v5 (`20261228050000_v5.sql`, 28/12/2026)

Método: atacante anônimo e funcionário/coordenador autenticado chamando a API direto (PGlite com papéis `anon`/`authenticated`,
`auth.uid()` por `request.jwt.claims`, default privileges do Supabase simulados). Cenários: admin, coordenadores de CRAS A e B,
funcionários, coordenador inativo e o **usuário técnico do keepalive** (inativo, sem CRAS). Suites que passam com a v5 aplicada 2× + seeds:
`supabase/tests/v5_test.sql`, `supabase/tests/rls_test.sql`, `scripts/backup/teste_sql.mjs` e a suite de segurança (`sec_v5.sql`, ~90 verificações).

| # | Achado | Severidade | Prova | Correção (no `v5.sql` ainda não aplicado) |
|---|---|---|---|---|
| 1 | O caminho "SQL Editor" das RPCs de gestão (age como admin, mês encerrado liberado) dependia **só** da ausência de `auth.uid()`/`request.jwt.claims`. Pelo PostgREST é inalcançável (ele sempre grava `request.jwt.claims` na transação, inclusive para anon/service_role; `anon` não tem EXECUTE; `authenticated` exige JWT assinado), mas qualquer contexto futuro com papel `authenticated` sem claims viraria admin | Baixa (defesa em profundidade) | `set role authenticated` + claims vazias: `salvar_feriado` e `salvar_meta` em mês encerrado **aceitos** antes da correção | `_sql_editor()` também exige `current_setting('role')` fora de `anon/authenticated/service_role` (o SET ROLE do PostgREST não muda dentro de `security definer`) e `session_user <> 'authenticator'`. Depois: `42501 Perfil inexistente ou inativo` |
| 2 | Flags de transação `app.encerrado_ok`, `app.motivo`, `app.melhoria_evento` | Sem achado | O PostgREST só define GUCs `request.*`, `role` e `search_path` (Accept-Profile restrito aos schemas expostos); `set_config` está em `pg_catalog` (não exposto) e nenhuma função exposta executa SQL dinâmico. Mesmo forjando os flags na sessão, `salvar_meta` de coordenador em mês encerrado continua `42501` (`_gestao_contexto` zera os flags no início de toda RPC) e `metas`/`melhoria_eventos`/`auditoria_gestao` não têm grant de escrita | — |
| 3 | `comentar_melhoria` sem limite: um usuário podia gravar milhares de comentários de 2000 caracteres (poluição da linha do tempo e consumo da cota de 500 MB do plano Free) | Baixa | Nenhuma verificação de volume no código; com a correção, o 51º comentário do dia é recusado | **50 comentários por dia por pessoa** (admin sem limite; trava consultiva por usuário): `P0001 'Limite de 50 comentários por dia atingido.'` |
| 4 | LGPD: `redigir_melhoria` não alcançava `justificativa_urgencia` e `motivo_prazo` (texto livre do solicitante, visível a todos quando a solicitação entra no roteiro) | Baixa | Dado pessoal nesses campos só sairia pelo SQL Editor | Parâmetros opcionais `p_justificativa_urgencia`, `p_motivo_prazo` (`null` mantém, texto vazio apaga); chamadas de 5 argumentos continuam válidas. **Mudança de contrato** a refletir em ARQUITETURA 11.6 |

Sem achados em: escalada funcionário→coordenador/admin em todas as RPCs; coordenador do CRAS B lendo ou gravando dados do CRAS A
(ausências, metas por `p_id` alheio, troca de servidor, lote parcial — tudo ou nada —, auditoria, `dias_disponiveis`, `desempenho_metas`,
`resumo_mensal`, `resumo_mensal_equipe`, `alertas_gestao`); Q3 (coordenador não registra a própria ausência nem a própria meta);
CID/observação em `saude`; agregados e auditoria sem NIS, código familiar ou nome de família; usuário técnico do keepalive e coordenador
inativo: zero linhas em todas as tabelas/RPCs de leitura e `42501` nas de escrita; `auditoria_gestao` e `melhoria_eventos` imutáveis até
para o dono (UPDATE/DELETE/TRUNCATE recusados); ocultar comentário grava `texto = null` e o autor não pode reescrevê-lo; Q5 (pedido recebido
invisível a colegas e a coordenador de outro CRAS); limite de 10 solicitações/dia; `registros_operacao` sem escrita pela API e leitura só admin;
nada executável por `anon`; nenhuma função interna ou de trigger executável por `authenticated`; toda `security definer` com `search_path = ''`;
seed `seed_v5_novidades.sql` sem dado pessoal, URL ou marcação.

`scripts/backup/sanidade.sql` passou a verificar as funções internas da v5 (e qualquer função de trigger do `public`), os triggers de
imutabilidade/auditoria e a ausência de INSERT/UPDATE/DELETE de `authenticated` nas tabelas novas e em `metas` — só quando a v5 existe
no backup (backups anteriores à v5 continuam passando).

### 9.1 Riscos residuais (v5)

| Risco | Mitigação / observação |
|---|---|
| **Auditoria imutável guarda para sempre** a categoria `saude` das ausências (dado referente à saúde, LGPD art. 11) e as observações de metas/ausências | Sem CID/diagnóstico (bloqueado); leitura só admin e coordenador do CRAS; definir retenção com o encarregado (DPO). Expurgo futuro exige migration com justificativa (o trigger de imutabilidade vale também para o dono) |
| Filtro de CID é heurístico (`F-32`, `depressão` em categoria `outro` passam) | Orientação na tela; admin corrige pelo SQL Editor; auditoria mostra quem escreveu |
| **Roteiro (Q5)**: ao entrar em `planejada`, toda a linha do tempo (inclusive perguntas/respostas da fase `recebida`/`aguardando_informacao`) e o nome do solicitante ficam visíveis a todos os perfis ativos | Admin revisa e usa `ocultar_comentario_melhoria`/`redigir_melhoria` **antes** de planejar; aviso fixo no formulário |
| Texto ocultado/redigido continua nos backups (até 90 dias + cópias mensais) | Backups cifrados; vencem pela retenção |
| Coordenador pode registrar meta/ausência de **outro coordenador ou do admin lotado no mesmo CRAS** (contrato: "perfis do seu CRAS") | Toda alteração fica em `auditoria_gestao` com autor; revisar se a gestão quiser restringir (migration futura) |
| Exclusão de usuário em *Authentication → Users* falha se ele tiver ausência, solicitação, comentário ou auditoria (FKs `on delete restrict`) | Intencional (preservação): inativar + *Ban user* |
| Exportações do roteiro (CSV/Markdown, frontend) carregam títulos digitados por usuários | Usar `web/src/lib/csv.ts` (neutraliza `= + - @`); no Markdown, escapar `< > [ ] ( )`; nunca renderizar como HTML |
| `service_role` é tratada como **não** admin nas RPCs de gestão (mais restrito que "SQL Editor/service" do contrato) | Intencional: até a v5 nenhuma chave `service_role` era usada; desde a v5.1 só a Edge Function `admin-usuarios` a usa, no servidor do Supabase, e só chama as duas RPCs da v5.1 (seção 10) |
| Mensagens distintas (`não pode comentar` × `não encontrada`) revelam a existência de um id de solicitação | Ids são UUID aleatórios; sem dado revelado |
| Janela entre aplicar a v5 e publicar o front v5: salvar meta pelo front v4 falha (`permission denied`) | Sem efeito nos dados; publicar o front logo em seguida |

**Ordem de implantação**: Backup manual verde → v4 (se ainda não) → `20261228050000_v5.sql` → `seed_v5_novidades.sql` → publicar o front v5.
Depois, *Advisors → Security Advisor* sem alertas e um Restaurar (teste) verde com um backup já contendo a v5.


## 10. Revisão adversarial da v5.1 — cadastro de usuários pelo app (28/12/2026)

Escopo: `supabase/migrations/20261228060000_v5_1.sql`, `supabase/functions/admin-usuarios/index.ts`, `supabase/tests/v5_1_test.sql`,
`docs/DEPLOY.md` 1.2.1, compatibilidade com `scripts/backup/*`. Método: funcionário/coordenador/admin inativo chamando a API direto,
atacante anônimo com a chave pública, admin mal-intencionado. Provas: PGlite com todas as migrations + seeds e a v5.1 aplicada 2×
(`v5_1_test.sql` 55 verificações, `rls_test.sql`, `v5_test.sql`, sanidade positiva/negativa, `teste_sql.mjs`) e Deno (14 testes da função
com cliente Supabase falso, `deno check` sem erros).

**Desenho**: a `service_role` existe só como variável do servidor da Edge Function (injetada pelo Supabase; nunca no repositório, no
GitHub ou no site — conferido por busca no repositório e no `web/dist`). A função confere o JWT (`auth.getUser`) e o perfil
(`papel = 'admin' and ativo and not trocar_senha`) **antes** de validar o corpo; as RPCs `admin_usuario_concluir_*` são `security definer`,
`search_path = ''`, executáveis **só** por `service_role` e repetem a checagem do autor (segunda barreira).

| # | Achado | Severidade | Prova | Correção (na v5.1 ainda não aplicada) |
|---|---|---|---|---|
| 1 | **Admin com senha provisória agia como autor.** Quem cadastra (ou redefine a senha de) outro admin conhece a senha provisória dele e podia, antes da primeira troca, entrar como ele e cadastrar/redefinir usuários: a auditoria registraria o outro admin como autor (repúdio/falsa autoria) | Média | `admin_usuario_concluir_redefinicao(<admin recém-criado>, f1)` **aceito** antes da correção | `_admin_usuario_exige_autor` recusa autor com `trocar_senha = true` (`42501 'Defina sua nova senha antes de gerenciar usuários.'`) e a função responde 403 com a mesma mensagem antes de qualquer outra ação. Testes `c22`, `c23` e Deno |
| 2 | **Marcador `app.senha_trocada` forjável por SQL.** A trigger `perfis_protege_campos` aceitava `trocar_senha` true→false do próprio perfil só com o GUC `app.senha_trocada = 'on'`. Pelo PostgREST é inalcançável (só grava GUCs `request.*`/`role`; `set_config` fica em `pg_catalog`, não exposto; nenhuma função exposta executa SQL dinâmico), mas qualquer sessão SQL com papel `authenticated` pulava a troca obrigatória sem trocar a senha | Baixa (defesa em profundidade) | `set_config('app.senha_trocada','on',true)` + `update perfis set trocar_senha=false` **aceito** com a senha provisória ainda vigente | A trigger também exige `not _senha_provisoria_vigente(id)` (mesma regra da RPC `senha_trocada`, agora num helper interno sem EXECUTE para a API). Teste `s2b` |
| 3 | Corpo da requisição lido inteiro antes do limite de 8 KB quando não há `Content-Length` (chunked) — antes até da autorização | Baixa (custo/memória) | Teste Deno com stream de 1 MB | Leitura em stream com corte em 8 KB (`lerCorpoLimitado`, 413) |
| 4 | `sanidade.sql` não conhecia os objetos da v5.1 | Baixa (preservação) | — | Novas checagens (só quando a v5.1 existe no backup): funções internas/só-service_role sem EXECUTE para `authenticated`, triggers de imutabilidade de `auditoria_usuarios`, nenhum INSERT/UPDATE/DELETE/TRUNCATE em `auditoria_usuarios` e nenhum privilégio em `senhas_provisorias` para `authenticated`. Provado positivo e negativo no PGlite |

Sem achados em: coordenador/funcionário/admin inativo/JWT de usuário inativo chamando a função (403 antes de validar o corpo; sem 409);
JWT inválido ou a chave `anon` como Bearer (401); RPCs `admin_usuario_concluir_*`, `_marca_senha`, `_senha_provisoria_vigente`,
`_admin_usuario_exige_autor` e funções de trigger sem EXECUTE para `anon`/`authenticated` (inclusive contra os default privileges do Supabase);
`senha_trocada` só altera o próprio perfil, recusa enquanto a senha provisória é a vigente, é idempotente e não deixa o marcador ligado;
`senhas_provisorias` guarda **sha256 do hash bcrypt** (não permite testar senhas sem o sal, que não sai do `auth.users`); auditoria imutável
(UPDATE/DELETE/TRUNCATE recusados até para `service_role`) e com CHECK que proíbe `senha`/`email`/`token` em `detalhes`; enumeração de e-mail
por 409 só depois da autorização de admin; CORS só para `SITE_ORIGINS` (nunca `*`, `Origin: null` recusado; CORS não é barreira de
autorização — o JWT é); senha provisória só na resposta 200 (`Cache-Control: no-store`), nunca em log, auditoria ou banco; logs só com
etapa e códigos técnicos; gerador: 14 caracteres de um alfabeto de 62 sem ambíguos (~83 bits), `crypto.getRandomValues` com rejeição
(sem viés) e Fisher-Yates; rollback do cadastro (RPC atômica; se falhar, `deleteUser`); redefinir só ativo e nunca a si mesmo (o usuário técnico
do keepalive, inativo, fica de fora); backup/restauração: as tabelas novas entram no dump do `public` e na contagem do manifesto,
`auth.sessions`/`auth.refresh_tokens` continuam fora do backup (a RPC de redefinição só as apaga no banco vivo, com fallback `-1`), colunas
`generated always as identity` seguem o mesmo padrão já restaurado da v5.

### 10.1 Riscos residuais (v5.1)

| Risco | Mitigação / observação |
|---|---|
| **Janela de personificação da senha provisória**: até a primeira troca, quem gerou a senha (admin) pode entrar como o usuário e usar a API inteira (a tela "Defina sua nova senha" é do frontend; o RLS não olha `trocar_senha`). A senha provisória não expira | Toda geração fica em `auditoria_usuarios`; entregar a senha pessoalmente/por telefone e pedir o primeiro acesso no mesmo dia; regenerar se não for usada. Consulta de pendências: `select p.nome, s.criada_em from public.senhas_provisorias s join public.perfis p on p.id = s.perfil_id where s.criada_em < now() - interval '3 days';`. Endurecimento futuro (exige coordenação com o front): `meu_papel()`/`meu_cras()` retornarem `null` enquanto `trocar_senha = true` |
| Admin pode criar outro admin e redefinir a senha de outro admin (contrato) | Admin já tem poder total; auditoria registra papel e autor; com o achado 1, o novo admin só age depois de trocar a senha. `perfis_protege_ultimo_admin` continua valendo |
| Tokens de acesso já emitidos valem até expirar (até 1 h) depois de uma redefinição; o PostgREST não consulta sessões | Para cortar acesso na hora, **inativar** o perfil (o RLS bloqueia imediatamente) e, se preciso, *Ban user* |
| Com `delete from auth.sessions` negado pelo Supabase, a resposta traz `sessoes_encerradas: false` | O Auth já encerra sessões na troca de senha pela API admin; inativar se houver suspeita |
| Qualquer pessoa com a chave pública pode **invocar** a função (recebe 401) e consumir a cota gratuita de invocações | Cota do plano Free alta para o porte; cada chamada sem admin custa uma consulta ao Auth e nada mais. Monitorar *Edge Functions → Invocations* |
| Sem limite de cadastros por dia (admin comprometido cria contas em massa) | Exige sessão de admin; auditoria; revisar `auditoria_usuarios` periodicamente |
| **LGPD**: `auditoria_usuarios` guarda autor, alvo, papel, CRAS e se havia telefone/usuário (booleanos), para sempre; as FKs `on delete restrict` impedem excluir em *Authentication → Users* quem foi cadastrado pelo app | Finalidade: prestação de contas da administração pública (art. 7º II/VI e art. 16 I); sem e-mail, telefone ou senha. Procedimento de saída: inativar + *Ban user*. Definir retenção com o encarregado (DPO); expurgo exige migration |
| A senha provisória aparece na tela do admin e pode ser copiada para mensageiros | Orientação na tela ("anote agora"); troca obrigatória no primeiro acesso |
| Logs da plataforma das Edge Functions (metadados de requisição) ficam sob controle do Supabase | A função não registra corpo, e-mail, senha nem token |

**Ordem de implantação**: Backup manual verde → `20261228060000_v5_1.sql` → `v5_1_test.sql` sem erro → publicar a Edge Function
(`verify_jwt` ligado) → segredo `SITE_ORIGINS` → publicar o site v5.1. Depois, *Security Advisor* sem alertas e um Restaurar (teste)
verde com um backup que já contenha a v5.1.

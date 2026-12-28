# Apontamento de Atendimentos — CadÚnico / CRAS

Sistema web gratuito para que os funcionários de cada CRAS registrem os atendimentos/tarefas
realizados no dia, substituindo o formulário Access "Registro de Atendimentos Realizados".

## 1. Restrição principal: custo zero

| Camada | Serviço | Plano | Limites relevantes |
|---|---|---|---|
| Banco + Auth + API | Supabase | Free | 500 MB banco, 50k usuários ativos/mês, projeto pausa após 7 dias sem uso (uso diário evita) |
| Frontend | GitHub Pages (via GitHub Actions) | Free (repositório público ou conta com Pages) | site estático |
| Código | GitHub | Free | — |

Sem servidor próprio, sem Edge Functions obrigatórias, sem domínio pago.
A chave usada no navegador é a **anon/publishable key** (pública por design); a segurança está nas
políticas RLS do Postgres. A **service_role key nunca entra no frontend nem no repositório**.

## 2. Estrutura do repositório

```
/ARQUITETURA.md          este contrato
/supabase/migrations/    SQL versionado (agente backend)
/supabase/seed.sql       CRAS de exemplo + tipos de atendimento
/supabase/tests/         testes SQL de RLS (agente QA)
/web/                    app Vite + React + TypeScript (agente frontend)
/.github/workflows/      deploy GitHub Pages
/docs/                   DEPLOY.md, SECURITY.md, QA.md
```

## 3. Papéis

- `funcionario`: cria e vê os próprios atendimentos; edita os próprios apenas no mesmo dia (data = hoje). Não exclui.
- `coordenador`: tudo do funcionário + vê todos os atendimentos e perfis do seu CRAS; painel/relatórios do CRAS.
- `admin`: tudo, em todos os CRAS; gerencia CRAS, tipos de atendimento e perfis (papel, CRAS, ativo); pode excluir.

Usuários são criados pelo admin no painel do Supabase (Authentication → Add user / Invite). Cadastro público
**desativado**. Um trigger em `auth.users` cria o `perfis` com `papel='funcionario'`, `cras_id=null`,
`ativo=true`. Sem CRAS atribuído o usuário não consegue registrar (o app mostra "aguardando liberação").
O primeiro admin é promovido por SQL (instrução em docs/DEPLOY.md).

## 4. Esquema (schema `public`) — CONTRATO entre backend e frontend

```sql
cras (
  id uuid pk default gen_random_uuid(),
  nome text not null unique,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
)

perfis (
  id uuid pk references auth.users(id) on delete cascade,
  nome text not null,                -- nome de exibição
  email text,                        -- cópia do e-mail para listagem
  cras_id uuid references cras(id),
  papel text not null default 'funcionario' check (papel in ('funcionario','coordenador','admin')),
  ativo boolean not null default true,
  created_at timestamptz not null default now()
)

tipos_atendimento (
  id bigint generated always as identity pk,
  grupo text not null,               -- ex.: 'INCLUSÃO', 'LIGAÇÕES', 'VISITAS'
  descricao text not null unique,    -- texto completo exibido, ex.: 'INCLUSÃO - FAMÍLIA DE BAIXA RENDA'
  ordem int not null default 0,
  ativo boolean not null default true
)

atendimentos (
  id uuid pk default gen_random_uuid(),
  data date not null default current_date,
  funcionario_id uuid not null default auth.uid() references perfis(id),
  cras_id uuid not null references cras(id),   -- preenchido por trigger com o CRAS do funcionário
  nis text,                          -- 11 dígitos, opcional
  codigo_familiar text,              -- até 11 dígitos, opcional
  nome_rf text not null,             -- nome do responsável familiar
  endereco text,
  referencia text,
  contato text,
  observacoes text,
  acoes_realizadas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
)

atendimento_tipos (
  atendimento_id uuid references atendimentos(id) on delete cascade,
  tipo_id bigint references tipos_atendimento(id),
  primary key (atendimento_id, tipo_id)
)
```

Regras de integridade (triggers, não confiar no cliente):
- `atendimentos.funcionario_id` = `auth.uid()` e `cras_id` = CRAS do perfil no INSERT (admin pode informar outros).
- Perfil inativo ou sem CRAS não insere.
- `updated_at` atualizado automaticamente.
- Usuário não-admin não pode alterar `papel`, `cras_id`, `ativo` do próprio perfil (pode alterar `nome`).

Funções auxiliares (security definer, `set search_path = ''`): `public.meu_papel()`, `public.meu_cras()`.

Relatório (RPC, respeita o escopo do papel):
```sql
public.relatorio_atendimentos(p_inicio date, p_fim date, p_cras uuid default null, p_funcionario uuid default null)
returns table (tipo_id bigint, grupo text, descricao text, cras_id uuid, cras_nome text,
               funcionario_id uuid, funcionario_nome text, total bigint)
```

## 5. Frontend (web/)

Vite + React + TypeScript + `@supabase/supabase-js` + `react-router-dom` (HashRouter, compatível com GitHub Pages).
Sem framework de UI pago; CSS próprio, responsivo (uso em celular e desktop), visual inspirado no formulário Access.
Variáveis: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (arquivo `.env.local`, exemplo em `.env.example`).

Telas:
1. **Login** (e-mail + senha; "esqueci a senha" via e-mail do Supabase).
2. **Novo atendimento** — campos do formulário original: Data (padrão hoje), NIS, Código Familiar, Nome RF,
   Tipo(s) de Atendimento (multisseleção com checkboxes, agrupados por `grupo`, com busca), Endereço,
   Referência para localização, Contato, Observações, Ações realizadas. Salvar / Salvar e novo.
3. **Meus atendimentos** — lista por data (padrão hoje), totais do dia, editar (se mesmo dia).
4. **Painel** (coordenador/admin) — filtros de período, CRAS, funcionário; totais por tipo e por funcionário;
   lista detalhada; exportar CSV.
5. **Administração** (admin) — CRAS, tipos de atendimento (ativar/desativar/adicionar), usuários (papel, CRAS, ativo).

## 6. Deploy

1. Criar projeto Supabase Free; rodar migrations + seed no SQL Editor (ou `supabase db push`).
2. Authentication: desativar "Allow new users to sign up"; senha mínima 8; configurar Site URL com a URL do Pages.
3. GitHub: repositório, secrets `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`, Pages com "GitHub Actions".
4. Push na `main` → workflow publica `web/dist`.

## 7. LGPD

Dados pessoais (nome, NIS, endereço, contato) de famílias vulneráveis: acesso mínimo por papel (RLS),
sem dados em logs/console, sem analytics de terceiros, HTTPS (Pages e Supabase), CSP restritiva via `<meta>`.

---

## 8. Versão 2 (28/12/2026) — CONTRATO das novas funções

Migration nova: `supabase/migrations/20261228020000_v2.sql` (idempotente, roda depois de init + seguranca;
o usuário já aplicou as duas no projeto real — NÃO editar as anteriores).

### 8.1 Edição bloqueada para não-admin + solicitações de correção
- Somente `admin` altera ou exclui atendimentos já salvos. `funcionario` e `coordenador` apenas CRIAM.
- Todas as escritas em `atendimentos` e `atendimento_tipos` passam a ser feitas SOMENTE por RPC
  (revogar insert/update/delete diretos de `authenticated` nessas duas tabelas).
- `salvar_atendimento(p_id, p_dados, p_tipos)` passa a ser `security definer` com autorização explícita:
  não-admin só pode `p_id is null` (inserir); `funcionario_id`/`cras_id` forçados pelo perfil; admin pode atualizar.
  Mesma assinatura (o frontend já usa).

```sql
solicitacoes_correcao (
  id uuid pk default gen_random_uuid(),
  atendimento_id uuid not null references atendimentos(id) on delete cascade,
  solicitante_id uuid not null default auth.uid() references perfis(id),
  tipo text not null default 'alteracao' check (tipo in ('alteracao','exclusao')),
  motivo text not null,                      -- 5..1000 caracteres
  dados_propostos jsonb,                     -- mesmas chaves de p_dados (só as que mudam); null em exclusao
  tipos_propostos bigint[],                  -- null = manter os tipos atuais
  status text not null default 'pendente' check (status in ('pendente','aprovada','rejeitada','cancelada')),
  revisor_id uuid references perfis(id),
  resposta text,                             -- justificativa do admin (obrigatória ao rejeitar)
  revisado_em timestamptz,
  created_at timestamptz not null default now()
)
```
RLS: solicitante vê as próprias; coordenador vê as do seu CRAS (via atendimento); admin vê todas.
Escrita somente por RPC:
- `solicitar_correcao(p_atendimento uuid, p_tipo text, p_motivo text, p_dados jsonb, p_tipos bigint[]) returns uuid`
  — só o dono do atendimento (ou coordenador do CRAS) e só 1 pendente por atendimento.
- `cancelar_correcao(p_id uuid) returns void` — solicitante, enquanto pendente.
- `revisar_correcao(p_id uuid, p_aprovar boolean, p_resposta text) returns void` — só admin; se aprovar,
  aplica (alteração via mesma lógica do salvar_atendimento como admin; exclusão apaga o atendimento) na mesma transação.

### 8.2 Tempo gasto (cronômetro)
Novas colunas em `atendimentos`:
```sql
inicio_em timestamptz,         -- quando o ▶ foi apertado pela primeira vez
fim_em timestamptz,            -- quando salvou
duracao_segundos integer       -- tempo ATIVO (descontando pausas), 1..43200 (12h)
```
`p_dados` aceita `inicio_em` e `duracao_segundos`. Para não-admin o servidor força `fim_em = now()` e
rejeita `inicio_em` no futuro, `inicio_em` mais antigo que 12h, ou `duracao_segundos > (fim_em - inicio_em) + 60s`.
Registros antigos ficam com null.

`relatorio_atendimentos` ganha a coluna `tempo_total_segundos bigint` no fim do retorno (drop + create,
mesmos parâmetros). Observação: um atendimento com 2 tipos conta seu tempo nos 2 tipos; o total geral de
tempo deve ser calculado por atendimento, não somando tipos.

### 8.3 Frontend
- Tema claro/escuro: variáveis CSS, botão no cabeçalho, padrão = `prefers-color-scheme`, salvo em localStorage.
- Datas sempre dd/mm/aaaa: campo de texto com máscara (componente `CampoData`), valor interno ISO; nunca `<input type=date>`.
- Cronômetro no formulário de novo atendimento: ▶ Iniciar / ⏸ Pausar / ▶ Retomar / ↺ Zerar, mostra hh:mm:ss;
  estado persistido em localStorage por usuário (sobrevive a recarregar a página); obrigatório ter iniciado para salvar;
  ao salvar envia `inicio_em` e `duracao_segundos` e zera.
- Meus atendimentos: sem botão Editar para não-admin; botão "Solicitar correção" (formulário com motivo, campos
  propostos e tipos, ou pedido de exclusão); mostra status das solicitações.
- Nova tela "Correções" (admin): lista pendentes com diferença atual × proposto, aprovar/rejeitar com resposta;
  contador de pendentes no menu. Funcionário/coordenador vê "Minhas solicitações".
- Painel: tempo total, tempo médio por atendimento, tempo por tipo e por funcionário; colunas de tempo no CSV.

---

## 9. Versão 3 (28/12/2026) — CONTRATO

Migration nova: `supabase/migrations/20261228030000_v3.sql` (idempotente; init, seguranca e v2 já aplicadas no real).

### 9.1 Campos obrigatórios no atendimento
`nis` (11 dígitos válidos), `endereco` e `acoes_realizadas` passam a ser obrigatórios (além de `nome_rf` e ≥1 tipo).
- Banco (trigger, gravações da aplicação): INSERT exige os três não vazios; UPDATE não pode deixá-los vazios
  (registros antigos sem valor só precisam ser preenchidos se o admin editar). `solicitar_correcao` não aceita
  proposta que esvazie esses campos. Registros antigos não são alterados (sem NOT NULL na coluna).
- Frontend: asterisco, validação e mensagens.

### 9.2 Cronômetro — pausas automáticas, sem "Zerar"
- Remover o botão Zerar.
- Pausa automática às **11:30** e às **17:00** no horário de Fortaleza (UTC−3 fixo, independente do fuso do aparelho):
  se estiver rodando ao cruzar esses horários, o tempo ativo conta só até o horário-limite e o estado vira "pausado"
  (inclusive se a aba estava fechada/suspensa — calcular por timestamps ao reabrir). O usuário retoma manualmente.
  Aviso visível: "Cronômetro pausado automaticamente às 11:30 (almoço)" / "às 17:00 (fim do expediente)".
- Cronômetro pausado de um dia anterior é descartado automaticamente ao abrir em outro dia (com aviso), porque o
  servidor recusa início com mais de 12h.
- Lógica pura em `lib/cronometro.ts` com testes.

### 9.3 Perfil do usuário
Novas colunas em `perfis`:
```sql
telefone text,          -- só dígitos, 10 ou 11 (DDD + número), opcional
usuario text,           -- nome de usuário único, minúsculo, ^[a-z0-9._]{3,30}$ (unique, case-insensitive)
avatar_path text        -- caminho no Storage: '<user_id>/avatar.<ext>'
```
- Usuário edita o próprio `nome`, `telefone`, `usuario`, `avatar_path` (trigger perfis_protege_campos atualizado);
  `email`, `papel`, `cras_id`, `ativo` continuam só admin. Admin edita tudo.
- Login continua por e-mail (login por nome de usuário exigiria expor e-mails a anônimos).
- Supabase Storage (Free, 1 GB): bucket **privado** `avatares`, limite 1 MB, tipos image/jpeg, image/png, image/webp.
  Políticas em `storage.objects` (revisão de segurança): perfil ativo LÊ só as fotos dos perfis que já pode ver
  (a própria; coordenador: as do seu CRAS; admin: todas); cada usuário grava/atualiza somente o arquivo
  `<seu uid>/avatar.jpg|png|webp` e apaga só na própria pasta; admin grava no mesmo formato para qualquer uid
  e apaga qualquer objeto do bucket.
- Frontend: tela "Meu perfil" (nome, nome de usuário, e-mail somente leitura, telefone com máscara (88) 99999-9999,
  foto com prévia; a imagem é recortada quadrada e reduzida para 256×256 JPEG no navegador antes do upload);
  exibição via `createSignedUrl` (cache curto em memória); avatar (foto ou iniciais) no cartão de perfil,
  na barra lateral e na lista de usuários da Administração (admin também edita telefone/usuário/foto).
  CSP: `img-src 'self' data: blob: https://<projeto>.supabase.co`.

---

## 10. Versão 4 (28/12/2026) — Gestão: metas, desempenho e relatórios — CONTRATO

Migration nova: `supabase/migrations/20261228040000_v4.sql` (idempotente; init, seguranca, v2 e v3 já aplicadas no real).

### 10.1 Metas individuais (mensais)
```sql
metas (
  id uuid pk default gen_random_uuid(),
  funcionario_id uuid not null references perfis(id) on delete restrict,
  mes date not null,                 -- sempre o dia 1 do mês (check extract(day from mes) = 1)
  indicador text not null check (indicador in ('atendimentos','horas')),
  tipo_id bigint references tipos_atendimento(id) on delete restrict,  -- null = todos os tipos
  alvo numeric(10,2) not null check (alvo > 0 and alvo <= 100000),
  observacao text,                   -- até 500
  criado_por uuid references perfis(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
)
-- único: (funcionario_id, mes, indicador, coalesce(tipo_id, 0))
```
- Ler: admin todas; coordenador as dos funcionários do seu CRAS (inclusive as próprias); funcionário as próprias.
- Escrever (insert/update/delete direto, via RLS): admin todas; coordenador só para perfis do seu CRAS que NÃO sejam ele mesmo
  (não define a própria meta). `criado_por`/`updated_at` por trigger. Nada para anon.
- Meta de período parcial = alvo × (dias úteis seg–sex do período dentro do mês ÷ dias úteis do mês). Feriados não são
  descontados (limitação resolvida na v5 — seção 11.2; a escrita direta em `metas` é substituída por RPC na 11.3). Meta diária = alvo ÷ dias úteis do mês.

### 10.2 Dados de desempenho (RPC, security invoker — RLS limita o escopo)
```sql
public.desempenho_diario(p_inicio date, p_fim date, p_cras uuid default null, p_funcionario uuid default null)
returns table (dia date, funcionario_id uuid, funcionario_nome text, cras_id uuid, cras_nome text,
               atendimentos bigint, segundos bigint)
public.desempenho_horario(p_inicio date, p_fim date, p_cras uuid default null, p_funcionario uuid default null)
returns table (dia_semana int,   -- 0=domingo..6=sábado, horário de Fortaleza, a partir de inicio_em (ou created_at)
               hora int,         -- 0..23
               atendimentos bigint)
```
Período máximo 366 dias (erro P0001 acima disso). Por tipo continua via `relatorio_atendimentos`.

### 10.3 Frontend — página "Gestão" (admin e coordenador)
- Filtros em uma linha: período (presets: este mês, mês passado, últimos 30 dias, este ano, personalizado dd/mm/aaaa), CRAS (admin), funcionário.
- Indicadores (cartões): total de atendimentos, % da meta atingida (geral), tempo total, tempo médio por atendimento, atendimentos por hora trabalhada.
- Gráficos (SVG próprio, sem dependência; hover com tooltip; tabela equivalente acessível; validados nos 2 temas):
  evolução diária × meta diária (linha, eixo único); atendimentos por funcionário com marcador da meta (barras/bullet);
  % da meta por funcionário com status; distribuição por tipo (barras horizontais); mapa de calor dia da semana × hora.
- Tabela de desempenho por funcionário: atendimentos, meta (proporcional), % atingido, status (≥100% "Meta atingida",
  80–99% "Atenção", <80% "Abaixo da meta" — ícone + texto, nunca só cor), horas, tempo médio, atend./hora, dias com registro.
- Gestão de metas: tabela por mês (funcionário × indicador × tipo opcional), criar/editar/excluir, "copiar metas do mês anterior",
  "aplicar a todos do CRAS".
- Exportação: CSV de cada tabela (desempenho, metas, diário) e "Relatório para impressão / PDF" (rota de impressão com
  CSS @media print: cabeçalho com período/CRAS/data de emissão, indicadores, gráficos, tabelas; usuário salva como PDF pelo navegador).
- Funcionário: cartão "Minha meta" (progresso do mês, meta diária) no início; o anel do banner usa a meta diária quando houver
  (senão a referência atual de 10).

---

## 11. Versão 5 (28/12/2026) — Gestão justa, Relatório Mensal, Melhorias e Novidades, preservação de dados — CONTRATO

Migration nova: `supabase/migrations/20261228050000_v5.sql` (idempotente; roda DEPOIS de init + seguranca + v2 + v3 + **v4**).
Carga opcional: `supabase/seed_v5_novidades.sql` (notas das versões v1–v4, `on conflict (numero) do nothing`).
Fonte dos requisitos: `docs/GESTAO_REQUISITOS.md` (G-E1..G-E7, G-I4 parcial, M-E1..M-E7). Decisões: `docs/DECISOES.md` (ADR-001..ADR-014).

### 11.0 Regras permanentes de preservação (valem para a v5 e todas as seguintes)
1. Migration já aplicada **nunca** é editada. Toda mudança é uma migration nova, **aditiva e idempotente**
   (`create table if not exists`, `add column if not exists`, constraints/índices dentro de `do $$ ... if not exists (select from pg_constraint/pg_indexes) ... $$`,
   `create or replace function`, `drop policy if exists` + `create policy`, `drop trigger if exists` + `create trigger`).
2. Proibido em migration: `drop table`, `drop column`, `rename` de tabela/coluna com dados, `truncate`, `delete`/`update` em massa
   sem `where` restrito e justificativa no ADR, `alter column ... type` com perda. Coluna obsoleta fica e é marcada em `comment on column ... 'OBSOLETA desde vX'`.
3. Troca de índice único: **cria o novo primeiro, depois** `drop index if exists` do antigo (nunca há janela sem unicidade).
4. FKs novas para `perfis`, `cras`, `tipos_atendimento` e entre tabelas de histórico: `on delete restrict`. Exclusão de cadastro = **desativar** (`ativo=false`).
   Exceção existente e mantida: exclusão de atendimento aprovada por admin (ver Q1 em 11.14 / ADR-013).
5. Tabelas de histórico (`auditoria_gestao`, `melhoria_eventos`) são **imutáveis**: sem grant de update/delete e trigger que recusa UPDATE/DELETE
   (exceto as colunas de ocultação/edição em 15 min de `melhoria_eventos`, só via RPC).
6. Antes de aplicar qualquer migration no banco real: rodar o workflow **Backup** manualmente e confirmar sucesso (DEPLOY.md).

### 11.1 Convenções da v5
- Escrita em toda tabela nova **somente por RPC `security definer`** com `set search_path = ''`, autorização explícita no início
  (`meu_papel()` nulo ⇒ `42501 'Perfil inexistente ou inativo.'`). Leitura direta por `select` com RLS para `authenticated`. Nada para `anon`/`public`.
- RPCs de **leitura agregada** são `security invoker` (a RLS existente define o escopo: F só os próprios; C o seu CRAS; A tudo; inativo nada).
- Códigos de erro: `42501` autorização; `P0001` validação; `23505` duplicidade. Mensagens em português, sem dados pessoais.
- Período máximo de qualquer RPC de período: 366 dias (`P0001 'O período máximo é de 366 dias.'`). Datas no fuso de Fortaleza (`public.hoje()`).
- **Mês encerrado** (função `public.periodo_encerrado(p_tipo text, p_data date) returns boolean`, stable, executável por authenticated):
  - `p_tipo = 'meta'`: encerrado quando `date_trunc('month', p_data) < date_trunc('month', hoje())` (fecha no dia 1 do mês seguinte).
  - `p_tipo = 'ausencia' | 'feriado'`: encerrado quando `hoje() > (date_trunc('month', p_data) + interval '1 month' + interval '4 days')::date`
    (carência até o dia 5 do mês seguinte, para atestados entregues com atraso). Ver Q2.
  - Em período encerrado: coordenador ⇒ `42501 'Mês encerrado: somente o administrador pode alterar, informando o motivo.'`;
    admin sem motivo ⇒ `P0001 'Informe o motivo (10 a 500 caracteres) para alterar dados de mês encerrado.'`.
  - Chamadas sem `auth.uid()` (SQL Editor/service) não são bloqueadas, mas ficam na auditoria com `autor_id null` e motivo `'(SQL Editor)'`.

### 11.2 Ausências e feriados (G-E1, G-E2)
```sql
feriados (
  id            bigint generated always as identity pk,
  data          date not null,
  descricao     text not null,               -- 3..120
  abrangencia   text not null check (abrangencia in ('nacional','estadual','municipal','ponto_facultativo')),
  cras_id       uuid references cras(id) on delete restrict,  -- null = todos os CRAS
  meio_periodo  boolean not null default false,               -- conta 0,5 dia
  recorrente    boolean not null default false,               -- mesma data todo ano (usado por copiar_feriados_ano)
  ativo         boolean not null default true,
  criado_por    uuid references perfis(id) on delete restrict default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
)
-- único parcial: (data, coalesce(cras_id,'00000000-0000-0000-0000-000000000000')) where ativo
-- índice: (data) where ativo

ausencias (
  id             uuid pk default gen_random_uuid(),
  funcionario_id uuid not null references perfis(id) on delete restrict,
  inicio         date not null,
  fim            date not null,              -- check fim >= inicio and fim - inicio <= 366
  categoria      text not null check (categoria in ('ferias','saude','licenca','capacitacao','servico_externo','outro')),
  meio_periodo   boolean not null default false,   -- check (not meio_periodo or inicio = fim): conta 0,5
  observacao     text,                       -- até 200; PROIBIDA quando categoria = 'saude' (LGPD: nunca CID/diagnóstico)
  ativo          boolean not null default true,    -- cancelar = desativar
  criado_por     uuid references perfis(id) on delete restrict default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
)
-- índice: (funcionario_id, inicio, fim) where ativo
```
RLS (select): `feriados` — qualquer perfil ativo. `ausencias` — admin todas; coordenador as de perfis do seu CRAS (inclusive as próprias);
funcionário as próprias. Sem políticas de escrita (só RPC).

RPCs (security definer):
| Assinatura | Quem | Erros principais |
|---|---|---|
| `salvar_feriado(p_id bigint, p_data date, p_descricao text, p_abrangencia text, p_cras uuid, p_meio_periodo boolean, p_recorrente boolean, p_motivo text default null) returns bigint` | admin | `42501 'Somente administradores cadastram feriados.'`; `23505 'Já existe feriado nesta data para este CRAS.'`; mês encerrado (11.1) |
| `desativar_feriado(p_id bigint, p_motivo text default null) returns void` | admin | `P0001 'Feriado não encontrado.'`; mês encerrado |
| `copiar_feriados_ano(p_ano_origem int, p_ano_destino int) returns int` | admin | copia só `recorrente and ativo`, ignora datas já existentes; devolve quantos criou |
| `salvar_ausencia(p_id uuid, p_funcionario uuid, p_inicio date, p_fim date, p_categoria text, p_meio_periodo boolean, p_observacao text, p_motivo text default null) returns uuid` | admin; coordenador só para perfis do seu CRAS **exceto ele mesmo** | `42501 'Só é possível registrar ausências de servidores do seu CRAS.'`; `42501 'A sua própria ausência deve ser registrada pelo administrador.'`; `P0001 'Já existe ausência ativa que se sobrepõe a este período.'`; `P0001 'Meio período só vale para um único dia.'`; `P0001 'Não informe diagnóstico ou CID: para atestado, deixe a observação em branco.'` (categoria saude com observação, ou observação casando com padrão de CID `\m[A-Z][0-9]{2}(\.[0-9])?\M`); mês encerrado |
| `desativar_ausencia(p_id uuid, p_motivo text default null) returns void` | idem | `P0001 'Ausência não encontrada.'`; mês encerrado |

Regra de mês encerrado em ausência que atravessa meses: os **dias alterados** (diferença simétrica entre o período antigo e o novo; na desativação, o período inteiro)
não podem cair em mês encerrado para o coordenador (ex.: encerrar antes uma licença iniciada em novembro é permitido em dezembro se só mudam dias de dezembro).

**Dia disponível** (por servidor e dia): `0` se sábado/domingo; senão `greatest(0, 1 − F − A)`, onde
F = maior fração dos feriados ativos da data aplicáveis (cras_id nulo ou = CRAS **atual** do servidor; integral 1, `meio_periodo` 0,5) e
A = maior fração das ausências ativas que cobrem a data (integral 1, meio período 0,5). Ponto facultativo conta como feriado.
Limitação documentada: usa o CRAS atual do perfil (não há histórico de lotação).

RPCs de leitura (security invoker; validações de período padrão):
```sql
public.dias_disponiveis(p_inicio date, p_fim date, p_cras uuid default null, p_funcionario uuid default null)
returns table (dia date, funcionario_id uuid, util boolean,          -- seg–sex
               feriado text,                -- descrição do feriado aplicável ou null
               ausencia text,               -- categoria da ausência ou null
               disponivel numeric(3,1))     -- 0 | 0.5 | 1
-- servidores = perfis visíveis com cras_id não nulo e (ativo ou com meta/atendimento no período). Paginável (.range), ordem (dia, funcionario_id).

public.desempenho_metas(p_inicio date, p_fim date, p_cras uuid default null, p_funcionario uuid default null)
returns table (meta_id uuid, funcionario_id uuid, funcionario_nome text, cras_id uuid, cras_nome text,
               mes date, indicador text, tipo_id bigint, grupo text, alvo numeric,
               dias_disponiveis_mes numeric,        -- do mês inteiro
               dias_disponiveis_periodo numeric,    -- interseção período × mês
               dias_ausencia_periodo numeric, ausencias_resumo text,   -- ex.: '5 dias (Férias)'
               alvo_ajustado numeric,               -- alvo × periodo ÷ mes (2 casas); 0 se mes = 0
               realizado numeric,                   -- atendimentos distintos (tipo/grupo/todos) ou horas (segundos/3600, por atendimento distinto)
               percentual numeric,                  -- realizado ÷ alvo_ajustado × 100 (null se alvo_ajustado = 0)
               projecao numeric,                    -- só mês corrente: realizado_ate_ontem ÷ disponiveis_ate_ontem × dias_disponiveis_mes; senão null
               status text)                         -- 'atingida' | 'no_ritmo' | 'em_risco' | 'atencao' | 'abaixo' | 'sem_dias'
-- uma linha por meta ATIVA × mês tocado pelo período. Status: mês corrente → atingida (realizado ≥ alvo do mês ajustado), em_risco
-- (projecao < 90% do alvo ajustado do mês), senão no_ritmo; mês fechado → atingida ≥100, atencao 80–99, abaixo <80; sem_dias se alvo_ajustado = 0.
```
`desempenho_diario`/`desempenho_horario` da v4 **não mudam** (compatibilidade). A tabela de desempenho, o cartão "Minha meta", o CSV e o PDF passam a usar
`desempenho_metas` (fonte única do cálculo). O cálculo proporcional em `web/src/lib/gestao.ts` deixa de ser usado para metas.

### 11.3 Indicadores corretos, meta por grupo e preservação das metas (G-E3, G-E6, G-I4 parcial)
Alterações aditivas:
```sql
alter table metas add column if not exists grupo text;                          -- null = sem grupo
alter table metas add column if not exists ativo boolean not null default true;  -- excluir = desativar
-- constraint metas_tipo_ou_grupo_check check (tipo_id is null or grupo is null)  (via DO block idempotente)
alter table tipos_atendimento add column if not exists marcadores text[] not null default '{}';  -- ex.: {BPC,TSEE}; check cardinality <= 10
```
Migração do índice único (idempotente, sem perda — todo conjunto único na chave antiga continua único na nova):
```sql
create unique index if not exists metas_unica_v5_idx
  on public.metas (funcionario_id, mes, indicador, coalesce(tipo_id, 0), coalesce(grupo, '')) where ativo;
drop index if exists public.metas_unica_idx;      -- só depois do create acima
```
- `metas_antes_gravar()` (v4) é **recriada** (`create or replace`) para: checar duplicidade com `grupo` e `ativo`; validar que `grupo` existe em
  `tipos_atendimento.grupo` (comparação sem diferenciar maiúsculas, gravando a grafia oficial); bloquear mês encerrado (11.1) salvo quando a RPC
  sinaliza autorização (`set_config('app.motivo', ..., true)` local à transação).
- **Escrita direta em `metas` é revogada** (`revoke insert, update, delete on metas from authenticated`; `drop policy if exists metas_insert/metas_update/metas_delete`).
  A política `metas_select` da v4 permanece. As leituras do cliente passam a filtrar `ativo = true`.
- RPCs (security definer; mesmas regras de papel da v4: admin todas; coordenador perfis do seu CRAS exceto ele mesmo):
  - `salvar_meta(p_id uuid, p_funcionario uuid, p_mes date, p_indicador text, p_tipo bigint, p_grupo text, p_alvo numeric, p_observacao text, p_motivo text default null) returns uuid`
    — erros da v4 + `P0001 'Escolha um tipo OU um grupo, não os dois.'`, `P0001 'Grupo inexistente.'`, `23505 'Já existe uma meta deste indicador (e tipo/grupo) para este funcionário neste mês.'`, mês encerrado.
  - `excluir_meta(p_id uuid, p_motivo text default null) returns void` — desativa (`ativo=false`); `P0001 'Meta não encontrada.'`; mês encerrado.
  - `salvar_metas_lote(p_metas jsonb, p_motivo text default null) returns int` — array (≤ 500) de objetos `{funcionario_id, mes, indicador, tipo_id, grupo, alvo, observacao}`;
    tudo ou nada; usado por "copiar do mês anterior" e "aplicar a todos do CRAS" (o cliente pula as que já existem antes de enviar).
- **Auditoria** (imutável):
```sql
auditoria_gestao (
  id          bigint generated always as identity pk,
  tabela      text not null check (tabela in ('metas','ausencias','feriados')),
  registro_id text not null,
  operacao    text not null check (operacao in ('insert','update','desativar')),
  cras_id     uuid references cras(id) on delete restrict,   -- CRAS do servidor (null em feriado geral) p/ RLS
  mes_ref     date not null,                                 -- 1º dia do mês afetado
  encerrado   boolean not null,                              -- alteração feita em período encerrado
  antes       jsonb, depois jsonb,                           -- linha completa (sem dados de família)
  motivo      text,                                          -- obrigatório quando encerrado (exceto SQL Editor)
  autor_id    uuid references perfis(id) on delete restrict,
  created_at  timestamptz not null default now()
)
-- índices: (tabela, registro_id, created_at); (mes_ref)
```
  Preenchida por triggers AFTER INSERT/UPDATE (security definer) em `metas`, `ausencias`, `feriados` — toda alteração, não só de mês encerrado.
  Trigger `auditoria_gestao_imutavel` recusa UPDATE/DELETE. RLS select: admin tudo; coordenador `cras_id = meu_cras()`.
- Indicadores no cliente (G-E3): "% da meta (geral)" = Σ realizado ÷ Σ alvo_ajustado **só** de metas `indicador='atendimentos' and tipo_id is null and grupo is null`;
  metas de grupo/tipo em linhas próprias; meta de horas rotulada "tempo cronometrado (informativa)" e fora do status geral; "Atendimentos por hora trabalhada"
  → **"Atendimentos por hora cronometrada"** com nota; novo cartão "% de atendimentos com tempo registrado". Formulário de meta oferece indicador `atendimentos` por padrão.
- `marcadores` editados pelo admin na tela de tipos (update direto já permitido ao admin pela RLS da v1); normalizados em maiúsculas no cliente.

### 11.4 Relatório Mensal para a Secretaria (G-E4)
```sql
public.resumo_mensal(p_mes date, p_cras uuid default null)        -- security invoker
returns table (mes date,            -- p_mes (normalizado p/ dia 1), mês anterior e mesmo mês do ano anterior
               nivel text,          -- 'total' | 'cras' | 'grupo' | 'tipo' | 'marcador'
               cras_id uuid, cras_nome text,   -- preenchidos só em nivel 'cras'
               grupo text, tipo_id bigint, descricao text, marcador text,
               atendimentos bigint,  -- atendimentos DISTINTOS no recorte (2 tipos do mesmo grupo contam 1 no grupo)
               familias bigint,      -- distintas por chave: dígitos(codigo_familiar) se houver, senão 'N'||dígitos(nis); sem ambos não entra
               sem_identificacao bigint,
               segundos bigint,      -- soma por atendimento distinto
               com_tempo bigint)     -- atendimentos com duracao_segundos
public.resumo_mensal_equipe(p_mes date, p_cras uuid default null)  -- security invoker, só p_mes
returns table (cras_id uuid, cras_nome text, servidores int, dias_disponiveis numeric, dias_ausencia numeric,
               ausencias_por_categoria jsonb,      -- {"ferias": 5, "saude": 2, ...} em dias
               meta_ajustada numeric, realizado_meta numeric,   -- só metas atendimentos/todos os tipos
               atendimentos_por_servidor_dia numeric,
               correcoes_aprovadas bigint,         -- revisadas como aprovadas no mês
               correcoes_pendentes bigint)         -- pendentes agora
```
- Agregação 100% no servidor; nenhuma coluna de dado pessoal de família sai do banco. `familias ≤ atendimentos` por construção.
  Limitação: a mesma família registrada uma vez por código e outra só por NIS conta 2.
- Rota `#/gestao/relatorio-mensal?mes=AAAA-MM&cras=<uuid|todos>&anexo=0|1` (A e C; C forçado ao seu CRAS), página própria com CSS `@media print`:
  cabeçalho (Município de Carnaubal, Secretaria, CRAS/"Todos", mês, emissão, emitido por), quadro-resumo, tabela por grupo com linhas de destaque por **marcador**
  (BPC, TSEE etc. — dependem do admin marcar os tipos), comparativo (mês × anterior × ano anterior, variação %, "—" sem base), por CRAS (relatório municipal),
  metas agregadas, qualidade (correções), campo "Observações da gestão" digitado na hora (**não é gravado**), rodapé e assinaturas.
  Anexo de desempenho por servidor (opcional) usa `desempenho_metas`. CSV com os mesmos números: `relatorio_mensal_AAAA-MM_<CRAS|Todos>.csv`.
  Botão "Relatório mensal" na página Gestão. Chamadas: `resumo_mensal`, `resumo_mensal_equipe` (+ `desempenho_metas` se anexo).

### 11.5 "Precisa de atenção" (G-E5) — cálculo no servidor, exibição no cliente
```sql
public.alertas_gestao(p_cras uuid default null)   -- security invoker; referência = mês corrente até ONTEM (hoje() - 1)
returns table (tipo text,          -- 'meta_em_risco' | 'dias_sem_registro' | 'queda_producao' | 'correcoes_paradas' | 'sem_meta'
               funcionario_id uuid, funcionario_nome text,   -- null em alertas de CRAS
               cras_id uuid, cras_nome text,
               valor numeric, referencia numeric,            -- ex.: projeção × alvo; dias seguidos; % de queda; pendentes
               detalhe jsonb)                                -- ex.: {"faltam": 60, "dias_restantes": 10, "por_dia": 6} | {"desde": "2026-12-08", "dias": 3}
```
Regras (no servidor, usando `dias_disponiveis`/`desempenho_metas`): meta em risco = status `em_risco` da meta geral; dias sem registro = ≥ 2 dias **disponíveis**
consecutivos (= 1) sem atendimento, no mês corrente até ontem (só a sequência mais recente); queda = taxa por dia disponível dos últimos 7 dias corridos < 75% da taxa
das 28 anteriores, com base ≥ 1 atendimento/dia (servidor e CRAS); correções paradas = pendentes criadas há > 2 dias úteis (descontando feriados), agregado por CRAS;
sem meta = perfil ativo com CRAS sem meta ativa `atendimentos`/todos para o mês corrente. Cliente: só ordena, formata texto ("faltam N atendimentos em M dias úteis → K por dia"),
ícone + texto, link para o detalhe; vazio ⇒ "Nada exige atenção agora." Chamado uma vez ao abrir a Gestão (não em polling).

### 11.6 Melhorias e Novidades (M-E1..M-E7) — tudo no Supabase, nada em issues do GitHub
```sql
versoes (
  id            bigint generated always as identity pk,
  numero        text not null unique check (numero ~ '^v[0-9]+(\.[0-9]+)?$'),
  titulo        text not null,              -- 3..120
  resumo        text not null,              -- até 2000, linguagem do serviço
  mudancas      jsonb not null default '{}',-- {"funcionario":[..],"coordenador":[..],"gestao":[..],"atencao":[..]} strings ≤ 300, ≤ 30 por lista
  publicada     boolean not null default false,
  publicada_em  timestamptz,
  criado_por    uuid references perfis(id) on delete restrict default auth.uid(),
  created_at    timestamptz not null default now(), updated_at timestamptz not null default now()
)
melhorias (
  id                     uuid pk default gen_random_uuid(),
  numero                 bigint generated always as identity unique,       -- exibido como #12
  solicitante_id         uuid not null references perfis(id) on delete restrict,
  solicitante_nome       text not null,      -- cópia do nome no envio (colegas não leem perfis alheios)
  cras_id                uuid references cras(id) on delete restrict,      -- CRAS do solicitante no envio
  titulo                 text not null,      -- 5..120
  tipo                   text not null check (tipo in ('problema','melhoria','nova_funcao','relatorio','duvida')),
  area                   text not null check (area in ('novo_atendimento','meus_atendimentos','correcoes','painel','gestao','administracao','perfil','melhorias','outra')),
  descricao              text not null,      -- 10..2000
  beneficio              text not null,      -- 5..1000
  alcance                text not null check (alcance in ('so_eu','meu_cras','todos')),
  prioridade_sugerida    text not null check (prioridade_sugerida in ('baixa','media','alta','urgente')),
  justificativa_urgencia text,               -- 10..500, obrigatória se urgente
  prazo_desejado         date, motivo_prazo text,   -- motivo ≤ 300
  estado                 text not null default 'recebida' check (estado in ('recebida','aguardando_informacao','em_analise','planejada',
                                                     'em_desenvolvimento','em_testes','entregue','recusada','duplicada')),
  prioridade_final       text check (prioridade_final in ('baixa','media','alta','urgente')),
  previsao               text,               -- ≤ 40, ex.: 'v6 – fev/2027'; obrigatória a partir de planejada
  como_testar            text,               -- ≤ 2000; obrigatória para em_testes
  versao_id              bigint references versoes(id) on delete restrict,  -- obrigatória para entregue
  duplicada_de           uuid references melhorias(id) on delete restrict, -- obrigatória para duplicada
  ordem                  int not null default 0,   -- ordenação do roteiro (admin)
  entregue_em            timestamptz,
  created_at             timestamptz not null default now(), updated_at timestamptz not null default now()
)
-- índices: (estado, ordem); (solicitante_id, created_at); (cras_id, estado)
melhoria_eventos (                           -- linha do tempo IMUTÁVEL (estados + comentários)
  id            bigint generated always as identity pk,
  melhoria_id   uuid not null references melhorias(id) on delete restrict,
  autor_id      uuid references perfis(id) on delete restrict,
  autor_nome    text not null,
  tipo          text not null check (tipo in ('criacao','estado','comentario','triagem','redacao','validacao')),
  estado_de     text, estado_para text,
  texto         text,                         -- ≤ 2000; null quando oculto
  editado_em    timestamptz,                  -- edição do autor permitida até created_at + 15 min
  oculto        boolean not null default false, oculto_motivo text, oculto_por uuid references perfis(id) on delete restrict, oculto_em timestamptz,
  created_at    timestamptz not null default now()
)
-- índice: (melhoria_id, created_at)
melhoria_leituras (usuario_id uuid references perfis(id) on delete restrict, melhoria_id uuid references melhorias(id) on delete restrict,
                   lido_ate timestamptz not null, primary key (usuario_id, melhoria_id))
versao_leituras   (usuario_id uuid references perfis(id) on delete restrict, versao_id bigint references versoes(id) on delete restrict,
                   lida_em timestamptz not null default now(), primary key (usuario_id, versao_id))
```
RLS (select; nenhuma política de escrita):
- `melhorias`: admin tudo; solicitante as próprias; coordenador as do seu CRAS; **qualquer perfil ativo** as em `planejada | em_desenvolvimento | em_testes | entregue` (roteiro).
- `melhoria_eventos`: as linhas cujas melhorias o usuário vê (subconsulta em `melhorias`, que já passa pela RLS).
- `versoes`: admin tudo; demais só `publicada`. `melhoria_leituras`/`versao_leituras`: só as próprias linhas (admin todas).
- Trigger `melhoria_eventos_imutavel`: recusa DELETE sempre; UPDATE só nas colunas `texto/editado_em` (janela de 15 min) ou `oculto*`, e só dentro das RPCs (flag local de transação).

Máquina de estados (validada em `mudar_estado_melhoria`; toda transição gera evento `estado`):
| De | Para (admin) | Exigência |
|---|---|---|
| recebida | aguardando_informacao, em_analise, planejada, recusada, duplicada | aguardando_informacao: comentário (pergunta) · planejada: `previsao` + `prioridade_final` · recusada: comentário (justificativa) · duplicada: `duplicada_de` (outra, não duplicada) |
| aguardando_informacao | em_analise, planejada, recusada, duplicada | idem |
| em_analise | aguardando_informacao, planejada, recusada, duplicada | idem |
| planejada | em_desenvolvimento, em_analise, recusada | — |
| em_desenvolvimento | em_testes, planejada | em_testes: `como_testar` |
| em_testes | entregue, em_desenvolvimento | entregue: `versao_id` (normalmente via `publicar_versao`) |
| entregue | em_analise | admin; ou o **solicitante** até 30 dias após `entregue_em`, com comentário ("não atendeu") |
| recusada, duplicada | em_analise | admin (reabrir) |
Erro genérico: `P0001 'Transição de estado não permitida: <de> → <para>.'`; exigências: `P0001 'Informe a justificativa da recusa.'`, `'Informe a versão ou o mês previsto.'`,
`'Informe como testar.'`, `'Informe a solicitação original.'`, `'Informe a pergunta ao solicitante.'`.

RPCs (security definer):
| Assinatura | Quem | Observações / erros |
|---|---|---|
| `criar_melhoria(p_titulo text, p_tipo text, p_area text, p_descricao text, p_beneficio text, p_alcance text, p_prioridade text, p_justificativa_urgencia text, p_prazo date, p_motivo_prazo text) returns table (id uuid, numero bigint)` | perfil ativo | grava `solicitante_nome`/`cras_id` do perfil e evento `criacao`; `P0001 'O título deve ter de 5 a 120 caracteres.'`, `'Justifique a prioridade urgente.'`, `'O prazo desejado não pode estar no passado.'`; limite `P0001 'Limite de 10 solicitações por dia atingido.'` |
| `comentar_melhoria(p_id uuid, p_texto text) returns bigint` | solicitante; admin; coordenador se vê a melhoria | `42501 'Você não pode comentar nesta solicitação.'`; 1..2000 |
| `editar_comentario_melhoria(p_evento bigint, p_texto text) returns void` | autor, até 15 min, não oculto | `P0001 'O prazo de 15 minutos para corrigir o comentário terminou.'` |
| `ocultar_comentario_melhoria(p_evento bigint, p_motivo text) returns void` | admin | `texto := null` (conteúdo descartado, minimização LGPD), linha preservada; motivo 5..300 |
| `redigir_melhoria(p_id uuid, p_titulo text, p_descricao text, p_beneficio text, p_motivo text, p_justificativa_urgencia text default null, p_motivo_prazo text default null) returns void` | admin | remove dado pessoal escrito por engano (null mantém, texto vazio apaga); evento `redacao` com o motivo (texto antigo não é guardado) |
| `mudar_estado_melhoria(p_id uuid, p_estado text, p_comentario text default null, p_previsao text default null, p_prioridade_final text default null, p_duplicada_de uuid default null, p_como_testar text default null) returns void` | admin (+ exceção do solicitante acima) | tabela de transições |
| `triar_melhoria(p_id uuid, p_prioridade_final text, p_previsao text, p_ordem int) returns void` | admin | evento `triagem` quando prioridade/previsão mudam |
| `marcar_melhoria_lida(p_id uuid) returns void` | quem vê a melhoria | upsert `lido_ate = now()` |
| `contador_melhorias() returns table (nao_lidas int, recebidas int)` | perfil ativo | `nao_lidas` = minhas melhorias com evento de outro autor após `lido_ate`; `recebidas` = estado recebida (só admin; 0 para os demais). Stable. |
| `salvar_versao(p_id bigint, p_numero text, p_titulo text, p_resumo text, p_mudancas jsonb) returns bigint` | admin | publicada continua editável (correção de texto); `23505 'Já existe esta versão.'` |
| `publicar_versao(p_id bigint, p_melhorias uuid[]) returns void` | admin | marca publicada; as melhorias listadas (em em_testes/em_desenvolvimento/planejada) vão a `entregue` com `versao_id`, `entregue_em` e evento; `P0001 'Versão já publicada.'` |
| `novidades_pendentes() returns table (id bigint, numero text, titulo text, publicada_em timestamptz, nao_lidas int)` | perfil ativo | a versão publicada mais recente não lida + total não lidas; vazio se nada |
| `marcar_versao_lida(p_id bigint) returns void` | perfil ativo | "abrir" ou "dispensar" o aviso |

Frontend: menu "Melhorias" (contador `nao_lidas + recebidas`, consultado no login e a cada troca de rota com cache de 60 s — sem polling contínuo) e "Novidades".
Rotas: `#/melhorias` (abas Minhas · Roteiro · Triagem[admin]), `#/melhorias/nova` (aviso fixo "Não escreva nome, NIS, CPF ou endereço de famílias."),
`#/melhorias/:numero` (detalhe + linha do tempo + ações conforme papel/estado; chama `marcar_melhoria_lida` ao abrir), `#/novidades`, `#/novidades/:numero`;
editor de versões na Administração (aba "Versões"). Aviso único após login no `Layout` ("Novidades da versão X — ver / dispensar") via `novidades_pendentes`.
Roteiro (colunas no desktop, lista no celular): Em testes · Em desenvolvimento · Próximas (agrupadas por `previsao`, ordem `prioridade_final`/`ordem`) · Em análise (só o que o usuário vê) ·
Entregues nos últimos 60 dias. Exportação CSV/Markdown do roteiro pelo admin (no cliente). Sem botão excluir em lugar nenhum.

### 11.7 Preservação de dados: keepalive, backup e restauração (workflows)
Objeto de banco (na v5): 
```sql
registros_operacao (
  id          bigint generated always as identity pk,
  tipo        text not null check (tipo in ('backup')),        -- novos tipos exigem migration futura
  status      text not null check (status in ('ok','falha')),
  detalhes    jsonb not null default '{}',   -- {run_id, arquivo_bytes, sha256, banco_bytes, contagens:{tabela:n}} — só números
  created_at  timestamptz not null default now()
)
-- RLS select: só admin. Sem grant de escrita a authenticated: o workflow grava com a connection string (papel postgres).
```
Administração mostra "Último backup: dd/mm/aaaa hh:mm (tamanho do banco X MB de 500 MB)" e um aviso ao admin se o último backup `ok` tiver > 8 dias
ou o banco > 400 MB.

**(a) Keepalive** — `.github/workflows/keepalive.yml`
- `schedule: '17 12 * * 1,4'` (seg e qui, 09:17 Fortaleza) + `workflow_dispatch`. `permissions: {}` no topo; job com `actions: write` (só para o passo de reativação).
- Environment `keepalive` (secrets `KEEPALIVE_EMAIL`, `KEEPALIVE_PASSWORD`) + repo secrets já existentes `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- Passos (só `curl` + `jq`, sem action de terceiros): `POST /auth/v1/token?grant_type=password` com um **usuário técnico** → `POST /rest/v1/rpc/hoje`
  (função existente, devolve só a data) → `POST /auth/v1/logout`. Nada é impresso além de "ok"/código HTTP; token mascarado com `::add-mask::`.
- Usuário técnico: criado no painel (Auth → Add user, senha aleatória ≥ 32), perfil com `ativo = false`, `cras_id = null`, nome "Sistema (keepalive)":
  `meu_papel()` é nulo ⇒ toda RLS/RPC devolve nada ou recusa. Se a senha vazar, o atacante só consegue a data de hoje.
- Anti-desativação do GitHub (repositório público sem commits por 60 dias desativa cron): último passo chama
  `PUT /repos/{repo}/actions/workflows/{keepalive.yml,backup.yml}/enable` com o `GITHUB_TOKEN`. Rede de segurança: aviso de backup atrasado na Administração.
- **Sem RPC para anon** (ADR-010).

**(b) Backup semanal** — `.github/workflows/backup.yml`
- `schedule: '23 6 * * 0'` (dom 03:23 Fortaleza) + `workflow_dispatch` (usar antes de toda migration). Environment `backup` (deploy só da `main`), secrets
  `SUPABASE_DB_URL` (connection string do **Session pooler**, porta 5432 — o runner não tem IPv6 para a conexão direta) e `BACKUP_PASSPHRASE`.
  `permissions: { contents: read }`; sem gatilho de `pull_request`; actions oficiais fixadas por SHA; nada de `set -x`.
- Passos: Supabase CLI (`supabase/setup-cli` por SHA, versão fixa) → `supabase db dump --db-url "$SUPABASE_DB_URL" -f roles.sql --role-only`,
  `-f schema.sql`, `-f data.sql --data-only --use-copy` (procedimento oficial; o pg_dump roda em container com a versão do servidor, inclui `auth.users` e
  metadados do Storage) → `manifest.json` (data, contagem de linhas por tabela de `public` e `auth.users`, `pg_database_size`, versão do Postgres) →
  `tar` → `gpg --batch --symmetric --cipher-algo AES256 --s2k-digest-algo SHA512 --s2k-count 65011712 --passphrase-fd 0` (senha por stdin, nunca em argv) →
  `sha256sum` → `actions/upload-artifact` (por SHA) `backup-AAAA-MM-DD.tar.gpg`, `retention-days: 90` (máximo em repositório público ≈ 13 cópias) →
  apaga os arquivos em claro (`shred`) → `psql` insere em `registros_operacao` (só se `to_regclass('public.registros_operacao')` existir — o workflow pode
  entrar **antes** da v5). Falha ⇒ insere `status='falha'` quando possível e o job fica vermelho (GitHub envia e-mail ao responsável).
- **Repositório público ⇒ artifacts e logs são públicos**: por isso criptografia obrigatória e logs só com contagens/status. Alternativa (Q4): enviar o mesmo `.tar.gpg`
  a um repositório **privado** `cadunico-backups` com PAT fine-grained (contents:write só nele) para retenção > 90 dias.
- Cópia fora do GitHub: 1×/mês o admin baixa o artifact mais recente e guarda (ainda criptografado) em mídia/armazenamento da Prefeitura. A senha do backup fica
  guardada **fora** do GitHub em dois lugares (cofre de senhas + envelope lacrado). Sem a senha, o backup é inútil.
- **Storage (avatares)**: não entra no backup (só metadados em `storage.objects`). Fotos são re-enviáveis e o app já volta às iniciais quando o arquivo não existe.
  Pós-restauração: script SQL de BACKUP.md zera `perfis.avatar_path` órfãos. Nenhuma chave service_role no GitHub (ADR-012).

**(c) Restauração testável** — `.github/workflows/restaurar-teste.yml` + `docs/BACKUP.md`
- `schedule: '41 7 1 * *'` (mensal) + `workflow_dispatch`. Environment `backup` (usa só `BACKUP_PASSPHRASE`; **não** usa a connection string). `permissions: { actions: read }`.
- Baixa o artifact mais recente (`gh run download`), decifra, valida `sha256`, sobe um Supabase local descartável em `$RUNNER_TEMP` (`supabase init` em pasta vazia +
  `supabase start -x` serviços não necessários, `major_version` igual ao do manifest), aplica
  `psql --single-transaction -v ON_ERROR_STOP=1 -f roles.sql -f schema.sql -c 'SET session_replication_role = replica' -f data.sql`, roda
  `scripts/backup/sanidade.sql` (contagens = manifest; RLS habilitada em todas as tabelas de `public`; funções-chave existem) e imprime só "OK"/"FALHOU tabela X".
  Não grava no banco real (não tem a credencial dele): o resultado fica no histórico do Actions (falha = e-mail do GitHub).
- `docs/BACKUP.md`: restauração de desastre passo a passo (novo projeto Free → mesma sequência `psql` contra a connection string nova → conferir Auth settings
  (cadastro desligado, Site URL) → recriar bucket se faltar → atualizar `VITE_SUPABASE_URL`/`ANON_KEY` → re-deploy), restauração parcial de uma tabela a partir
  do `data.sql` em banco temporário (nunca sobrescrever produção às cegas), e o exercício manual semestral.

### 11.8 Rotas e telas novas/alteradas (resumo)
| Rota / tela | Papel | Chamadas |
|---|---|---|
| `#/gestao` (v4) + bloco "Precisa de atenção" | A, C | `alertas_gestao` |
| `#/gestao` tabela/cartões/gráficos | A, C | `desempenho_metas`, `dias_disponiveis` (marcas no gráfico), `desempenho_diario`, `relatorio_atendimentos`, `select feriados/ausencias` |
| `#/gestao` aba Metas | A, C | `select metas (ativo)`, `salvar_meta`, `excluir_meta`, `salvar_metas_lote`, `select auditoria_gestao` (histórico da meta) |
| `#/gestao` aba Equipe e ausências | A, C | `select ausencias`, `salvar_ausencia`, `desativar_ausencia` |
| `#/gestao/relatorio-mensal` (impressão) | A, C | `resumo_mensal`, `resumo_mensal_equipe`, `desempenho_metas` |
| Início — cartão "Minha meta" | todos | `desempenho_metas` (p_funcionario = eu, mês corrente) |
| `#/admin` abas Feriados, Tipos (marcadores), Versões, Último backup | A | `select/ salvar_feriado/ desativar_feriado/ copiar_feriados_ano`, `update tipos_atendimento.marcadores`, `salvar_versao/ publicar_versao`, `select registros_operacao` |
| `#/melhorias`, `#/melhorias/nova`, `#/melhorias/:numero` | todos | 11.6 |
| `#/novidades`, `#/novidades/:numero`, aviso no Layout | todos | `select versoes`, `novidades_pendentes`, `marcar_versao_lida` |
F que acessa `#/gestao*` é redirecionado (G-E7). Nenhum CSV/PDF da Gestão contém NIS, nome do RF, endereço ou contato.

### 11.9 Grants da v5
`revoke all on <tabelas novas> from anon, public, authenticated; grant select on <tabelas novas> to authenticated;` (RLS filtra).
`revoke insert, update, delete on metas from authenticated`. `grant execute` em cada RPC pública listada acima **só** a `authenticated`;
funções de trigger/internas com `revoke execute ... from authenticated, anon, public`. Repetir os `alter default privileges` da v4.

### 11.10 Divisão de tarefas por agente (arquivos exclusivos — ninguém edita arquivo de outro)
| Agente | Arquivos | Entrega |
|---|---|---|
| **backend** | `supabase/migrations/20261228050000_v5.sql`, `supabase/seed_v5_novidades.sql` | tudo de 11.1–11.7 (objetos de banco) e 11.9; comentários de cabeçalho como nas anteriores |
| **seguranca** | `.github/workflows/keepalive.yml`, `.github/workflows/backup.yml`, `.github/workflows/restaurar-teste.yml`, `scripts/backup/*` (inclui `sanidade.sql`), `docs/BACKUP.md`, `docs/SECURITY.md` (seção v5 + checklist), `docs/DEPLOY.md` (passos v4→v5, secrets, usuário técnico, Parte 4 reescrita) | workflows + revisão adversarial do `v5.sql` (relatório de achados ao backend, que corrige) |
| **frontend** | `web/src/lib/types.ts`, `web/src/lib/dadosGestao.ts`, `web/src/lib/gestao.ts`, `web/src/lib/relatorioMensal.ts` (novo), `web/src/lib/melhorias.ts` (novo), `web/src/lib/novidades.ts` (novo), `web/src/pages/Gestao*.tsx` (v4), `web/src/pages/RelatorioMensal.tsx`, `web/src/pages/Melhorias.tsx`, `web/src/pages/NovaMelhoria.tsx`, `web/src/pages/MelhoriaDetalhe.tsx`, `web/src/pages/Novidades.tsx`, `web/src/pages/Administracao.tsx`, `web/src/components/gestao/*` (novos: `AlertasAtencao`, `TabelaAusencias`, `FormAusencia`, `HistoricoMeta`), `web/src/components/admin/*` (novos: `Feriados`, `Versoes`, `StatusBackup`), `web/src/components/AvisoNovidades.tsx`, `web/src/components/Layout.tsx`, `web/src/App.tsx`, `web/src/styles.css`, testes de componente `web/src/**/*.test.tsx` dos arquivos que criar | telas 11.8 |
| **qa** | `supabase/tests/v5_test.sql` (novo; RLS, transições, mês encerrado, imutabilidade, índice único, cálculo 154,5), `web/tests/*.test.ts` novos (`relatorioMensal`, `melhorias`, `indicadores`), `docs/QA.md` (roteiro v5 + exercício de restauração) | critérios de aceite G-E1..G-E7, M-E1..M-E7 |
| **arquiteto** | `ARQUITETURA.md`, `docs/DECISOES.md` | contrato e ADRs (mudança de contrato só por aqui) |

Ordem e paralelismo:
1. **Já** (independe da v5; prioridade máxima por preservação): seguranca entrega `backup.yml` + `keepalive.yml` + `docs/BACKUP.md`; usuário configura secrets e roda o backup manual.
2. Em paralelo: backend escreve `v5.sql`; qa escreve `v5_test.sql` a partir deste contrato; frontend começa por `types.ts`, `lib/melhorias.ts`, `lib/novidades.ts`
   e telas de Melhorias/Novidades (contra o contrato, com mocks) — **depois** de a v4 do frontend estar concluída (mesmos arquivos de Gestão).
3. backend conclui → seguranca revisa o SQL → qa roda `v5_test.sql` (Supabase local/PGlite) → backend corrige.
4. frontend integra Gestão (ausências, metas por RPC, desempenho_metas, alertas, relatório mensal) → qa roteiro manual → seguranca `restaurar-teste.yml` validado com um backup real.
5. Implantação (usuário): backup manual → aplicar v4 (se ainda não) → aplicar v5 → `seed_v5_novidades.sql` → publicar o front v5 **logo em seguida**
   (entre aplicar a v5 e publicar o front, salvar meta pelo front v4 falha com erro de permissão — os dados não são afetados).

### 11.11 Configuração manual pelo usuário
- GitHub → Settings → Environments → `backup` (deployment branch: `main`): secrets `SUPABASE_DB_URL` (Supabase → Connect → Session pooler, senha do banco
  URL-encoded) e `BACKUP_PASSPHRASE` (≥ 32 caracteres aleatórios; guardar também fora do GitHub em 2 lugares).
- Environment `keepalive`: secrets `KEEPALIVE_EMAIL`, `KEEPALIVE_PASSWORD`; criar o usuário técnico no Supabase (Auth → Add user, auto-confirm) e rodar no SQL Editor
  `update public.perfis set ativo = false, cras_id = null, nome = 'Sistema (keepalive)' where email = '<e-mail técnico>';`.
- Repo secrets `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` já existem (reutilizados). Settings → Actions → "Read repository contents" continua (os jobs pedem o que precisam).
- Rodar `show server_version;` no SQL Editor e informar (versão do Postgres do restore de teste).
- Rodar o workflow Backup manualmente antes de aplicar v4/v5; depois aplicar v5 e o seed de novidades; 1×/mês baixar o backup e guardar fora do GitHub.
- Admin: marcar os tipos com marcadores (BPC, TSEE, ...) e cadastrar os feriados de 2027 (nacionais, estadual do CE, municipais de Carnaubal).

### 11.12 Limites do plano Free e riscos (v5)
| Item | Limite / risco | Mitigação |
|---|---|---|
| Pausa por inatividade | 7 dias sem uso; pausado > 90 dias não restaura pelo painel | keepalive 2×/semana + backup semanal |
| Cron do GitHub | atrasa/pula em horários de pico; desativado após 60 dias sem atividade no repo público | 2 execuções/semana, horários "quebrados", reativação via API, aviso "backup atrasado" na Administração |
| Banco 500 MB | ~1 KB por atendimento com índices ⇒ ~75 MB/ano para 20 servidores × 15/dia; tabelas novas são pequenas | `banco_bytes` no registro do backup; aviso ao admin > 400 MB |
| Storage 1 GB | avatares 256 px (~30 KB) | inalterado; sem anexos em Melhorias na v5 |
| Egress | dump semanal (poucos MB) + relatórios agregados no servidor | consultas agregadas, contador com cache de 60 s, sem polling |
| Artifacts/logs públicos | qualquer pessoa logada no GitHub baixa artifacts de repo público | AES-256 com senha forte; logs só com status/contagens |
| Credencial do banco no GitHub | `SUPABASE_DB_URL` dá acesso total | environment restrito à `main`, sem PR trigger, actions por SHA, rotação anual da senha do banco (atualizar o secret) |
| Sem PITR/backup baixável no Free | perda entre backups (até 7 dias) | backup manual antes de mudanças; Q4 |
| Cálculos de disponibilidade | usam o CRAS atual do servidor (sem histórico de lotação) | documentado |

### 11.13 Fora do escopo da v5
G-I1 (comparativos entre CRAS — o relatório mensal já traz por CRAS), G-I2, G-I3, G-I5, G-I6, G-I7 (além do CSV existente), M-I1..M-I5, M-D1..M-D3, G-D*.
Exclusão lógica de atendimentos (Q1).

### 11.14 Decisões pendentes do usuário (padrão adotado até resposta)
- **Q1** Exclusão de atendimento: manter física (padrão v5) ou passar a exclusão lógica na v6?
- **Q2** Fechamento: metas no dia 1; ausências/feriados até o dia 5 do mês seguinte (padrão). Outro prazo?
- **Q3** Coordenador registra a própria ausência? (padrão: não, o admin registra).
- **Q4** Destino do backup: artifact 90 dias + cópia mensal manual (padrão) ou também repositório privado com PAT?
- **Q5** Roteiro de melhorias visível a todos com nome do solicitante a partir de "Planejada" (padrão)?

---

## 12. Versão 5.1 — Cadastro de usuários pelo app — CONTRATO

Aplicada depois da v5. Migration `supabase/migrations/20261228060000_v5_1.sql` (idempotente, aditiva) +
Edge Function `supabase/functions/admin-usuarios/index.ts` (Deno; plano Free inclui Edge Functions).

### 12.1 Banco
- `perfis.trocar_senha boolean not null default false`. Só admin (ou a Edge Function com service_role) liga;
  o próprio usuário só desliga via RPC. Atualizar `perfis_protege_campos` (preservando a lógica vigente) para que
  não-admin não altere `trocar_senha` diretamente.
- RPC `public.senha_trocada() returns void` — security definer, search_path '', autenticado ativo OU inativo? (apenas
  o próprio perfil; funciona para qualquer usuário autenticado com perfil) — põe `trocar_senha = false` do próprio perfil.
- Tabela imutável `auditoria_usuarios (id bigint identity pk, em timestamptz default now(), autor_id uuid references perfis
  on delete restrict, alvo_id uuid references perfis on delete restrict, acao text check in ('criar','redefinir_senha'),
  detalhes jsonb)` — RLS: só admin lê; ninguém grava pela API (só service_role da função); triggers impedem update/delete.
  Nunca guardar senha nem e-mail completo em `detalhes` (só papel/cras).

### 12.2 Edge Function `admin-usuarios` (verify_jwt = true)
- Segredos (Supabase → Edge Functions → Secrets): `SUPABASE_SERVICE_ROLE_KEY` (já injetado pelo Supabase como
  variável padrão), `SITE_ORIGINS` (ex.: `https://codigogenial.github.io,http://localhost:5173`).
- CORS: só origens de `SITE_ORIGINS`; métodos POST/OPTIONS.
- Autorização: lê o JWT do header Authorization, `auth.getUser(jwt)`, confere em `perfis` (via service_role)
  `papel = 'admin' and ativo`. Senão 403 `{erro:"Somente administradores ativos podem gerenciar usuários."}`.
  Admin com `trocar_senha = true` também recebe 403 `{erro:"Defina sua nova senha antes de gerenciar usuários."}`
  (revisão de segurança: impede agir em nome de um admin recém-criado com a senha provisória). Corpo limitado a 8 KB (413).
- POST `{acao:"criar", nome, email, telefone?, usuario?, papel, cras_id}`:
  valida (e-mail, nome 3–120, papel ∈ funcionario|coordenador|admin, cras_id existente e ativo (obrigatório exceto admin),
  telefone 10–11 dígitos, usuario ^[a-z0-9._]{3,30}$); gera senha provisória forte (12+ caracteres, crypto.getRandomValues,
  sem caracteres ambíguos); `auth.admin.createUser({email, password, email_confirm:true, user_metadata:{nome, usuario}})`;
  atualiza `perfis` (nome, papel, cras_id, telefone, usuario, trocar_senha=true); grava auditoria; responde
  `{id, senha_provisoria}`. Se o perfil falhar, desfaz (apaga o usuário recém-criado). E-mail já existente → 409
  `{erro:"Já existe um usuário com este e-mail."}`.
- POST `{acao:"redefinir_senha", user_id}`: nova senha provisória, `trocar_senha=true`, encerra as sessões do usuário
  (`auth.admin.signOut` / revogar refresh tokens), auditoria; responde `{senha_provisoria}`. Não permite redefinir o
  usuário técnico do keepalive (perfil inativo sem CRAS com nome 'Sistema (keepalive)')? — permitir só para perfis ativos.
- Erros sempre `{erro:"<mensagem em português>"}`; nunca logar senha, e-mail ou token.

### 12.3 Frontend
- Administração → Usuários: botão "Novo usuário" (formulário: nome, e-mail, telefone, nome de usuário, papel, CRAS) →
  `supabase.functions.invoke('admin-usuarios', {body})`; mostra a senha provisória UMA vez (botão copiar, aviso
  "anote agora; ela não será exibida de novo"); botão "Gerar nova senha provisória" por usuário (com confirmação).
- Usuário com `perfil.trocar_senha = true` é levado a uma tela obrigatória "Defina sua nova senha" (mín. 8, confirmação,
  diferente da provisória) antes de qualquer outra rota → `auth.updateUser({password})` e depois `rpc('senha_trocada')`.
- CSP: `connect-src` já cobre `https://<projeto>.supabase.co` (functions/v1 está no mesmo host).

-- =============================================================================
-- Apontamento de Atendimentos — Versão 5 (roda DEPOIS de init + seguranca + v2 + v3 + v4)
-- Contrato: /ARQUITETURA.md, seção 11 (11.0 a 11.14). Decisões: /docs/DECISOES.md (ADR-001..014).
-- Idempotente e SÓ ADITIVA: pode ser executada mais de uma vez no SQL Editor sem erro;
-- não apaga nem renomeia tabela/coluna e não altera dados existentes (as metas já gravadas
-- ficam com ativo = true e grupo = null).
--
-- ANTES DE APLICAR NO BANCO REAL: rode o workflow "Backup" manualmente e confirme o sucesso.
--
-- 1. Fechamento de mês: periodo_encerrado() + auxiliares internos (motivo, SQL Editor).
-- 2. tipos_atendimento.marcadores (BPC, TSEE, ...), normalizados em maiúsculas.
-- 3. feriados e ausencias (RLS só de leitura; escrita só por RPC security definer).
-- 4. metas: grupo, ativo (excluir = desativar), novo índice único metas_unica_v5_idx
--    (criado ANTES de remover o antigo), trigger recriado, escrita direta REVOGADA.
-- 5. auditoria_gestao (imutável) alimentada por triggers em metas/ausencias/feriados.
-- 6. RPCs de escrita: feriados, ausências e metas (mês encerrado só admin com motivo).
-- 7. RPCs de leitura (security invoker): dias_disponiveis, desempenho_metas,
--    resumo_mensal, resumo_mensal_equipe, alertas_gestao.
-- 8. Melhorias e Novidades: versoes, melhorias, melhoria_eventos (imutável),
--    melhoria_leituras, versao_leituras + RPCs (máquina de estados no servidor).
-- 9. registros_operacao (backup gravado pelo workflow com a connection string).
-- 10. Grants (nada para anon; funções internas e de trigger sem execute).
--
-- Padrões das decisões pendentes (ARQUITETURA 11.14), fáceis de mudar numa migration futura:
--   Q2 -> constante c_carencia_dias em public.periodo_encerrado (metas fecham no dia 1;
--         ausências/feriados ficam abertos até o dia 5 do mês seguinte).
--   Q3 -> coordenador não registra a própria ausência (public.salvar_ausencia).
--   Q5 -> roteiro visível a todos a partir de "planejada": função única
--         public.melhoria_no_roteiro(estado), usada pela política melhorias_select.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Fechamento de mês e auxiliares
-- -----------------------------------------------------------------------------

-- Q2: prazos de fechamento. Para mudar, crie uma migration nova com create or replace.
create or replace function public.periodo_encerrado(p_tipo text, p_data date)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  -- ausência/feriado: abertos até o dia (1 + c_carencia_dias) do mês seguinte = dia 5.
  c_carencia_dias constant int := 4;
  v_hoje date := public.hoje();
begin
  if p_tipo is null or p_tipo not in ('meta', 'ausencia', 'feriado') then
    raise exception 'Tipo de período inválido.' using errcode = 'P0001';
  end if;
  if p_data is null then
    return false;
  end if;
  if p_tipo = 'meta' then
    return date_trunc('month', p_data) < date_trunc('month', v_hoje);
  end if;
  return v_hoje > (date_trunc('month', p_data) + interval '1 month'
                   + make_interval(days => c_carencia_dias))::date;
end;
$$;

comment on function public.periodo_encerrado(text, date) is
  'v5: true quando o mês da data está encerrado para o tipo (meta: a partir do dia 1 do mês seguinte; ausencia/feriado: após o dia 5 do mês seguinte).';

-- Chamada feita pelo SQL Editor / conexão direta (sem JWT nenhum). Requisições do
-- PostgREST sempre trazem request.jwt.claims (inclusive anon e service_role).
-- Defesa em profundidade (revisão de segurança): mesmo sem claims, NUNCA é "SQL Editor"
-- quando o papel efetivo da sessão (SET ROLE do PostgREST; não muda dentro de security
-- definer) é um papel da API, ou quando a conexão é do PostgREST (authenticator).
create or replace function public._sql_editor()
returns boolean
language sql
stable
set search_path = ''
as $$
  select (select auth.uid()) is null
     and nullif(current_setting('request.jwt.claims', true), '') is null
     and nullif(current_setting('request.jwt.claim.role', true), '') is null
     and coalesce(nullif(current_setting('role', true), ''), 'none') not in ('anon', 'authenticated', 'service_role')
     and session_user::text not in ('authenticator', 'anon', 'authenticated', 'service_role');
$$;

-- Papel efetivo nas RPCs de gestão: SQL Editor age como admin (autor null na auditoria).
create or replace function public._gestao_papel()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when public._sql_editor() then 'admin' else public.meu_papel() end;
$$;

-- Início de toda RPC de escrita da gestão: guarda o motivo (local à transação) para a
-- auditoria e zera a autorização de mês encerrado.
create or replace function public._gestao_contexto(p_motivo text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_motivo text := nullif(trim(coalesce(p_motivo, '')), '');
begin
  if char_length(v_motivo) > 500 then
    raise exception 'O motivo deve ter no máximo 500 caracteres.' using errcode = 'P0001';
  end if;
  perform set_config('app.motivo', coalesce(v_motivo, ''), true);
  perform set_config('app.encerrado_ok', '', true);
end;
$$;

-- Mês encerrado: coordenador bloqueado; admin precisa de motivo (10..500); SQL Editor passa.
-- Quando autoriza, sinaliza ao trigger de metas (app.encerrado_ok, local à transação).
create or replace function public._gestao_exige_aberto(p_tipo text, p_data date, p_papel text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_data is null or not public.periodo_encerrado(p_tipo, p_data) then
    return;
  end if;
  if public._sql_editor() then
    perform set_config('app.encerrado_ok', '1', true);
    return;
  end if;
  if coalesce(p_papel, '') <> 'admin' then
    raise exception 'Mês encerrado: somente o administrador pode alterar, informando o motivo.'
      using errcode = '42501';
  end if;
  if char_length(coalesce(current_setting('app.motivo', true), '')) < 10 then
    raise exception 'Informe o motivo (10 a 500 caracteres) para alterar dados de mês encerrado.'
      using errcode = 'P0001';
  end if;
  perform set_config('app.encerrado_ok', '1', true);
end;
$$;

-- Ausência: primeiro dia ALTERADO (diferença simétrica entre o período antigo e o novo;
-- na desativação, o período inteiro). Como os meses encerrados são sempre os mais antigos,
-- basta testar o menor dia alterado. null = nenhum dia alterado (ex.: só a observação).
create or replace function public._ausencia_min_alterado(
  p_old_ini date, p_old_fim date, p_old_ativo boolean,
  p_new_ini date, p_new_fim date, p_new_ativo boolean,
  p_mudou_tudo boolean
)
returns date
language sql
immutable
set search_path = ''
as $$
  select case
    when not coalesce(p_old_ativo, false) and not coalesce(p_new_ativo, false) then null
    when not coalesce(p_old_ativo, false) then p_new_ini
    when not coalesce(p_new_ativo, false) then p_old_ini
    when p_mudou_tudo then least(p_old_ini, p_new_ini)
    when p_old_ini <> p_new_ini then least(p_old_ini, p_new_ini)
    when p_old_fim <> p_new_fim then least(p_old_fim, p_new_fim) + 1
    else null
  end;
$$;

-- updated_at / created_at (tabelas novas da v5).
create or replace function public.v5_antes_gravar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  else
    new.created_at := now();
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- feriados / ausencias / versoes: + criado_por (autor original preservado).
create or replace function public.v5_antes_gravar_autor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.id         := old.id;
    new.created_at := old.created_at;
    new.criado_por := old.criado_por;
  else
    new.created_at := now();
    new.criado_por := coalesce((select auth.uid()), new.criado_por);
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- TRUNCATE em tabela de histórico.
create or replace function public.historico_sem_truncate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'O histórico não pode ser apagado.' using errcode = 'P0001';
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Marcadores dos tipos de atendimento (BPC, TSEE, ...)
-- -----------------------------------------------------------------------------
alter table public.tipos_atendimento add column if not exists marcadores text[] not null default '{}';

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'tipos_atendimento_marcadores_check'
                    and conrelid = 'public.tipos_atendimento'::regclass) then
    alter table public.tipos_atendimento add constraint tipos_atendimento_marcadores_check
      check (cardinality(marcadores) <= 10);
  end if;
end $$;

create or replace function public.tipos_normaliza_marcadores()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.marcadores := coalesce((
    select array_agg(distinct m order by m)
      from (select upper(trim(x)) as m from unnest(coalesce(new.marcadores, '{}'::text[])) as x) s
     where m is not null and m <> ''
  ), '{}'::text[]);
  if exists (select 1 from unnest(new.marcadores) as m where char_length(m) > 30) then
    raise exception 'Cada marcador deve ter no máximo 30 caracteres.' using errcode = 'P0001';
  end if;
  if cardinality(new.marcadores) > 10 then
    raise exception 'Informe no máximo 10 marcadores por tipo de atendimento.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists tipos_normaliza_marcadores on public.tipos_atendimento;
create trigger tipos_normaliza_marcadores
  before insert or update of marcadores on public.tipos_atendimento
  for each row execute function public.tipos_normaliza_marcadores();

-- -----------------------------------------------------------------------------
-- 3. Feriados e ausências
-- -----------------------------------------------------------------------------
create table if not exists public.feriados (
  id           bigint generated always as identity primary key,
  data         date not null,
  descricao    text not null constraint feriados_descricao_check check (char_length(descricao) between 3 and 120),
  abrangencia  text not null constraint feriados_abrangencia_check
               check (abrangencia in ('nacional', 'estadual', 'municipal', 'ponto_facultativo')),
  cras_id      uuid references public.cras(id) on delete restrict,   -- null = todos os CRAS
  meio_periodo boolean not null default false,                       -- conta 0,5 dia
  recorrente   boolean not null default false,                       -- usado por copiar_feriados_ano
  ativo        boolean not null default true,
  criado_por   uuid references public.perfis(id) on delete restrict default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.feriados is
  'v5: feriados e pontos facultativos (cras_id null = todos). Escrita só por RPC (salvar_feriado/desativar_feriado/copiar_feriados_ano).';

create unique index if not exists feriados_unica_idx
  on public.feriados (data, coalesce(cras_id, '00000000-0000-0000-0000-000000000000'::uuid)) where ativo;
create index if not exists feriados_data_idx on public.feriados (data) where ativo;

drop trigger if exists feriados_antes_gravar on public.feriados;
create trigger feriados_antes_gravar
  before insert or update on public.feriados
  for each row execute function public.v5_antes_gravar_autor();

create table if not exists public.ausencias (
  id             uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references public.perfis(id) on delete restrict,
  inicio         date not null,
  fim            date not null,
  categoria      text not null constraint ausencias_categoria_check
                 check (categoria in ('ferias', 'saude', 'licenca', 'capacitacao', 'servico_externo', 'outro')),
  meio_periodo   boolean not null default false,
  observacao     text constraint ausencias_observacao_check
                 check (observacao is null or (char_length(observacao) <= 200 and categoria <> 'saude')),
  ativo          boolean not null default true,
  criado_por     uuid references public.perfis(id) on delete restrict default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint ausencias_periodo_check check (fim >= inicio and fim - inicio <= 366),
  constraint ausencias_meio_periodo_check check (not meio_periodo or inicio = fim)
);

comment on table public.ausencias is
  'v5: ausências de servidores (férias, saúde, ...). Nunca CID/diagnóstico. Cancelar = desativar. Escrita só por RPC.';

create index if not exists ausencias_func_periodo_idx
  on public.ausencias (funcionario_id, inicio, fim) where ativo;

drop trigger if exists ausencias_antes_gravar on public.ausencias;
create trigger ausencias_antes_gravar
  before insert or update on public.ausencias
  for each row execute function public.v5_antes_gravar_autor();

alter table public.feriados  enable row level security;
alter table public.ausencias enable row level security;

drop policy if exists feriados_select on public.feriados;
create policy feriados_select on public.feriados
  for select to authenticated
  using ((select public.meu_papel()) is not null);

drop policy if exists ausencias_select on public.ausencias;
create policy ausencias_select on public.ausencias
  for select to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or (funcionario_id = (select auth.uid()) and (select public.meu_papel()) is not null)
    or (
      (select public.meu_papel()) = 'coordenador'
      and exists (select 1 from public.perfis p
                   where p.id = ausencias.funcionario_id
                     and p.cras_id = (select public.meu_cras()))
    )
  );
-- Sem políticas de escrita: somente RPC.

-- -----------------------------------------------------------------------------
-- 4. Metas: grupo, ativo, índice único novo, trigger recriado, escrita só por RPC
-- -----------------------------------------------------------------------------
alter table public.metas add column if not exists grupo text;                          -- null = sem grupo
alter table public.metas add column if not exists ativo boolean not null default true;  -- excluir = desativar

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'metas_tipo_ou_grupo_check' and conrelid = 'public.metas'::regclass) then
    alter table public.metas add constraint metas_tipo_ou_grupo_check
      check (tipo_id is null or grupo is null);
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'metas_grupo_check' and conrelid = 'public.metas'::regclass) then
    alter table public.metas add constraint metas_grupo_check
      check (grupo is null or char_length(grupo) between 1 and 120);
  end if;
end $$;

-- Troca do índice único: o NOVO primeiro (todo conjunto único na chave antiga continua
-- único na nova), só depois o antigo sai. Nunca há janela sem unicidade.
create unique index if not exists metas_unica_v5_idx
  on public.metas (funcionario_id, mes, indicador, coalesce(tipo_id, 0), coalesce(grupo, '')) where ativo;
drop index if exists public.metas_unica_idx;

comment on column public.metas.grupo is 'v5: meta por grupo de tipos (exclusivo com tipo_id); grafia oficial de tipos_atendimento.grupo.';
comment on column public.metas.ativo is 'v5: excluir meta = desativar (ativo = false). Leituras do app filtram ativo = true.';

create or replace function public.metas_antes_gravar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  v_papel      text;
  v_cras       uuid;
  v_cras_alvo  uuid;
  v_grupo      text;
begin
  if v_uid is not null then
    v_papel := public.meu_papel();
    v_cras  := public.meu_cras();
    if v_papel is null then
      raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
    end if;
    if v_papel not in ('admin', 'coordenador') then
      raise exception 'Somente coordenadores e administradores podem definir metas.' using errcode = '42501';
    end if;
    if v_papel = 'coordenador' then
      if new.funcionario_id = v_uid then
        raise exception 'Você não pode definir a sua própria meta.' using errcode = '42501';
      end if;
      select p.cras_id into v_cras_alvo from public.perfis p where p.id = new.funcionario_id;
      if v_cras is null or v_cras_alvo is distinct from v_cras then
        raise exception 'Só é possível definir metas para funcionários do seu CRAS.' using errcode = '42501';
      end if;
    end if;
  end if;

  if new.mes is null then
    raise exception 'Informe o mês da meta.' using errcode = 'P0001';
  end if;
  new.mes := date_trunc('month', new.mes)::date;

  if new.indicador is null or new.indicador not in ('atendimentos', 'horas') then
    raise exception 'Indicador inválido (use atendimentos ou horas).' using errcode = 'P0001';
  end if;

  if new.alvo is null or new.alvo <= 0 or new.alvo > 100000 then
    raise exception 'O alvo da meta deve ser maior que zero e no máximo 100000.' using errcode = 'P0001';
  end if;

  new.observacao := nullif(trim(new.observacao), '');
  if char_length(new.observacao) > 500 then
    raise exception 'A observação deve ter no máximo 500 caracteres.' using errcode = 'P0001';
  end if;

  new.ativo := coalesce(new.ativo, true);
  new.grupo := nullif(trim(new.grupo), '');
  if new.tipo_id is not null and new.grupo is not null then
    raise exception 'Escolha um tipo OU um grupo, não os dois.' using errcode = 'P0001';
  end if;
  if new.grupo is not null then
    select t.grupo into v_grupo
      from public.tipos_atendimento t
     where lower(trim(t.grupo)) = lower(new.grupo)
     order by t.ativo desc, t.ordem, t.id
     limit 1;
    if v_grupo is null then
      raise exception 'Grupo inexistente.' using errcode = 'P0001';
    end if;
    new.grupo := v_grupo;
  end if;

  -- Mês encerrado: só passa se a RPC autorizou (admin com motivo / SQL Editor).
  if v_uid is not null
     and coalesce(current_setting('app.encerrado_ok', true), '') <> '1'
     and (public.periodo_encerrado('meta', new.mes)
          or (tg_op = 'UPDATE' and public.periodo_encerrado('meta', old.mes))) then
    raise exception 'Mês encerrado: somente o administrador pode alterar, informando o motivo.'
      using errcode = '42501';
  end if;

  if new.ativo and exists (
    select 1 from public.metas m
     where m.ativo
       and m.funcionario_id = new.funcionario_id
       and m.mes = new.mes
       and m.indicador = new.indicador
       and coalesce(m.tipo_id, 0) = coalesce(new.tipo_id, 0)
       and coalesce(m.grupo, '') = coalesce(new.grupo, '')
       and m.id <> new.id
  ) then
    raise exception 'Já existe uma meta deste indicador (e tipo/grupo) para este funcionário neste mês.'
      using errcode = '23505';
  end if;

  if tg_op = 'INSERT' then
    new.criado_por := coalesce(v_uid, new.criado_por);
    new.created_at := now();
  else
    new.id         := old.id;
    new.created_at := old.created_at;
    -- Mantém o autor original. Aceita apenas null (ON DELETE SET NULL do perfil autor, v4).
    if new.criado_por is not null then
      new.criado_por := old.criado_por;
    end if;
  end if;
  new.updated_at := now();

  return new;
end;
$$;

drop trigger if exists metas_antes_gravar on public.metas;
create trigger metas_antes_gravar
  before insert or update on public.metas
  for each row execute function public.metas_antes_gravar();

-- Escrita direta revogada (ADR-005). A política metas_select (v4) permanece.
drop policy if exists metas_insert on public.metas;
drop policy if exists metas_update on public.metas;
drop policy if exists metas_delete on public.metas;
revoke insert, update, delete, truncate on table public.metas from authenticated;

-- -----------------------------------------------------------------------------
-- 5. Auditoria da gestão (imutável)
-- -----------------------------------------------------------------------------
create table if not exists public.auditoria_gestao (
  id          bigint generated always as identity primary key,
  tabela      text not null constraint auditoria_gestao_tabela_check check (tabela in ('metas', 'ausencias', 'feriados')),
  registro_id text not null,
  operacao    text not null constraint auditoria_gestao_operacao_check check (operacao in ('insert', 'update', 'desativar')),
  cras_id     uuid references public.cras(id) on delete restrict,
  mes_ref     date not null,
  encerrado   boolean not null,
  antes       jsonb,
  depois      jsonb,
  motivo      text,
  autor_id    uuid references public.perfis(id) on delete restrict,
  created_at  timestamptz not null default now()
);

comment on table public.auditoria_gestao is
  'v5: histórico imutável de toda alteração em metas, ausencias e feriados (triggers AFTER). Sem dados de famílias.';

create index if not exists auditoria_gestao_registro_idx on public.auditoria_gestao (tabela, registro_id, created_at);
create index if not exists auditoria_gestao_mes_idx      on public.auditoria_gestao (mes_ref);

create or replace function public.auditoria_gestao_registrar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_autor  uuid;
  v_old    jsonb;
  v_new    jsonb := to_jsonb(new);
  v_op     text := 'insert';
  v_tipo   text;
  v_data   date;
  v_ref    date;
  v_cras   uuid;
  v_motivo text;
begin
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old);
    if (v_old - 'updated_at') = (v_new - 'updated_at') then
      return null;  -- nada mudou de fato
    end if;
    v_op := case when old.ativo and not new.ativo then 'desativar' else 'update' end;
  end if;

  if tg_table_name = 'metas' then
    v_tipo := 'meta';
    v_data := case when tg_op = 'UPDATE' then least(old.mes, new.mes) else new.mes end;
    v_ref  := v_data;
    select p.cras_id into v_cras from public.perfis p where p.id = new.funcionario_id;
  elsif tg_table_name = 'ausencias' then
    v_tipo := 'ausencia';
    if tg_op = 'UPDATE' then
      v_data := public._ausencia_min_alterado(
        old.inicio, old.fim, old.ativo, new.inicio, new.fim, new.ativo,
        old.categoria is distinct from new.categoria
        or old.meio_periodo is distinct from new.meio_periodo
        or old.funcionario_id is distinct from new.funcionario_id);
    else
      v_data := case when new.ativo then new.inicio end;
    end if;
    v_ref := coalesce(v_data, new.inicio);
    select p.cras_id into v_cras from public.perfis p where p.id = new.funcionario_id;
  else
    v_tipo := 'feriado';
    v_data := case when tg_op = 'UPDATE' then least(old.data, new.data) else new.data end;
    v_ref  := v_data;
    v_cras := new.cras_id;
  end if;

  v_motivo := nullif(current_setting('app.motivo', true), '');
  if v_uid is null and v_motivo is null then
    v_motivo := '(SQL Editor)';
  end if;
  select p.id into v_autor from public.perfis p where p.id = v_uid;

  insert into public.auditoria_gestao
    (tabela, registro_id, operacao, cras_id, mes_ref, encerrado, antes, depois, motivo, autor_id)
  values
    (tg_table_name, new.id::text, v_op, v_cras, date_trunc('month', v_ref)::date,
     coalesce(public.periodo_encerrado(v_tipo, v_data), false), v_old, v_new, v_motivo, v_autor);
  return null;
end;
$$;

create or replace function public.auditoria_gestao_imutavel()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'A auditoria da gestão não pode ser alterada nem apagada.' using errcode = 'P0001';
end;
$$;

drop trigger if exists auditoria_gestao_imutavel on public.auditoria_gestao;
create trigger auditoria_gestao_imutavel
  before update or delete on public.auditoria_gestao
  for each row execute function public.auditoria_gestao_imutavel();
drop trigger if exists auditoria_gestao_sem_truncate on public.auditoria_gestao;
create trigger auditoria_gestao_sem_truncate
  before truncate on public.auditoria_gestao
  for each statement execute function public.historico_sem_truncate();

drop trigger if exists metas_auditoria on public.metas;
create trigger metas_auditoria
  after insert or update on public.metas
  for each row execute function public.auditoria_gestao_registrar();
drop trigger if exists ausencias_auditoria on public.ausencias;
create trigger ausencias_auditoria
  after insert or update on public.ausencias
  for each row execute function public.auditoria_gestao_registrar();
drop trigger if exists feriados_auditoria on public.feriados;
create trigger feriados_auditoria
  after insert or update on public.feriados
  for each row execute function public.auditoria_gestao_registrar();

alter table public.auditoria_gestao enable row level security;
drop policy if exists auditoria_gestao_select on public.auditoria_gestao;
create policy auditoria_gestao_select on public.auditoria_gestao
  for select to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or ((select public.meu_papel()) = 'coordenador' and cras_id = (select public.meu_cras()))
  );

-- -----------------------------------------------------------------------------
-- 6. RPCs de escrita: feriados, ausências, metas
-- -----------------------------------------------------------------------------

-- 6.1 Feriados (admin)
create or replace function public.salvar_feriado(
  p_id           bigint,
  p_data         date,
  p_descricao    text,
  p_abrangencia  text,
  p_cras         uuid,
  p_meio_periodo boolean,
  p_recorrente   boolean,
  p_motivo       text default null
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_papel text := public._gestao_papel();
  v_old   public.feriados%rowtype;
  v_desc  text := nullif(trim(coalesce(p_descricao, '')), '');
  v_id    bigint;
begin
  if v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if v_papel <> 'admin' then
    raise exception 'Somente administradores cadastram feriados.' using errcode = '42501';
  end if;
  perform public._gestao_contexto(p_motivo);

  if p_id is not null then
    select f.* into v_old from public.feriados f where f.id = p_id and f.ativo for update;
    if v_old.id is null then
      raise exception 'Feriado não encontrado.' using errcode = 'P0001';
    end if;
  end if;
  if p_data is null then
    raise exception 'Informe a data do feriado.' using errcode = 'P0001';
  end if;
  if v_desc is null or char_length(v_desc) not between 3 and 120 then
    raise exception 'A descrição do feriado deve ter de 3 a 120 caracteres.' using errcode = 'P0001';
  end if;
  if p_abrangencia is null or p_abrangencia not in ('nacional', 'estadual', 'municipal', 'ponto_facultativo') then
    raise exception 'Abrangência inválida (nacional, estadual, municipal ou ponto facultativo).' using errcode = 'P0001';
  end if;
  if p_cras is not null and not exists (select 1 from public.cras c where c.id = p_cras) then
    raise exception 'CRAS não encontrado.' using errcode = 'P0001';
  end if;

  perform public._gestao_exige_aberto('feriado', p_data, v_papel);
  if p_id is not null then
    perform public._gestao_exige_aberto('feriado', v_old.data, v_papel);
  end if;

  if exists (select 1 from public.feriados f
              where f.ativo and f.data = p_data
                and f.cras_id is not distinct from p_cras
                and f.id is distinct from p_id) then
    raise exception 'Já existe feriado nesta data para este CRAS.' using errcode = '23505';
  end if;

  begin
    if p_id is null then
      insert into public.feriados (data, descricao, abrangencia, cras_id, meio_periodo, recorrente)
      values (p_data, v_desc, p_abrangencia, p_cras, coalesce(p_meio_periodo, false), coalesce(p_recorrente, false))
      returning id into v_id;
    else
      update public.feriados
         set data = p_data, descricao = v_desc, abrangencia = p_abrangencia, cras_id = p_cras,
             meio_periodo = coalesce(p_meio_periodo, false), recorrente = coalesce(p_recorrente, false)
       where id = p_id
      returning id into v_id;
    end if;
  exception when unique_violation then
    raise exception 'Já existe feriado nesta data para este CRAS.' using errcode = '23505';
  end;

  perform set_config('app.encerrado_ok', '', true);
  return v_id;
end;
$$;

create or replace function public.desativar_feriado(p_id bigint, p_motivo text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_papel text := public._gestao_papel();
  v_old   public.feriados%rowtype;
begin
  if v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if v_papel <> 'admin' then
    raise exception 'Somente administradores cadastram feriados.' using errcode = '42501';
  end if;
  perform public._gestao_contexto(p_motivo);
  select f.* into v_old from public.feriados f where f.id = p_id and f.ativo for update;
  if v_old.id is null then
    raise exception 'Feriado não encontrado.' using errcode = 'P0001';
  end if;
  perform public._gestao_exige_aberto('feriado', v_old.data, v_papel);
  update public.feriados set ativo = false where id = p_id;
  perform set_config('app.encerrado_ok', '', true);
end;
$$;

-- Copia os feriados recorrentes e ativos de um ano para outro. Ignora datas que já
-- têm feriado ativo (mesmo CRAS), 29/02 em ano não bissexto e datas de mês encerrado.
create or replace function public.copiar_feriados_ano(p_ano_origem int, p_ano_destino int)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_papel text := public._gestao_papel();
  r       record;
  v_data  date;
  v_n     int := 0;
begin
  if v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if v_papel <> 'admin' then
    raise exception 'Somente administradores cadastram feriados.' using errcode = '42501';
  end if;
  if p_ano_origem is null or p_ano_destino is null
     or p_ano_origem not between 2000 and 2100 or p_ano_destino not between 2000 and 2100 then
    raise exception 'Ano inválido.' using errcode = 'P0001';
  end if;
  if p_ano_origem = p_ano_destino then
    raise exception 'Os anos de origem e de destino devem ser diferentes.' using errcode = 'P0001';
  end if;
  perform public._gestao_contexto(null);

  for r in
    select f.* from public.feriados f
     where f.ativo and f.recorrente
       and f.data between make_date(p_ano_origem, 1, 1) and make_date(p_ano_origem, 12, 31)
     order by f.data, f.id
  loop
    if extract(month from r.data) = 2 and extract(day from r.data) = 29
       and extract(day from (make_date(p_ano_destino, 3, 1) - 1)) <> 29 then
      continue;
    end if;
    v_data := make_date(p_ano_destino, extract(month from r.data)::int, extract(day from r.data)::int);
    if public.periodo_encerrado('feriado', v_data) then
      continue;
    end if;
    if exists (select 1 from public.feriados f
                where f.ativo and f.data = v_data and f.cras_id is not distinct from r.cras_id) then
      continue;
    end if;
    insert into public.feriados (data, descricao, abrangencia, cras_id, meio_periodo, recorrente)
    values (v_data, r.descricao, r.abrangencia, r.cras_id, r.meio_periodo, true);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- 6.2 Ausências (admin; coordenador só do seu CRAS e não a própria — Q3)
create or replace function public._ausencia_autoriza(p_funcionario uuid, p_papel text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cras_alvo uuid;
begin
  if p_papel = 'admin' then
    return;
  end if;
  if p_papel is distinct from 'coordenador' then
    raise exception 'Somente coordenadores e administradores registram ausências.' using errcode = '42501';
  end if;
  if p_funcionario = (select auth.uid()) then
    raise exception 'A sua própria ausência deve ser registrada pelo administrador.' using errcode = '42501';
  end if;
  select p.cras_id into v_cras_alvo from public.perfis p where p.id = p_funcionario;
  if public.meu_cras() is null or v_cras_alvo is distinct from public.meu_cras() then
    raise exception 'Só é possível registrar ausências de servidores do seu CRAS.' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.salvar_ausencia(
  p_id           uuid,
  p_funcionario  uuid,
  p_inicio       date,
  p_fim          date,
  p_categoria    text,
  p_meio_periodo boolean,
  p_observacao   text,
  p_motivo       text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_papel text := public._gestao_papel();
  v_old   public.ausencias%rowtype;
  v_func  uuid;
  v_obs   text := nullif(trim(coalesce(p_observacao, '')), '');
  v_meio  boolean := coalesce(p_meio_periodo, false);
  v_dia   date;
  v_id    uuid;
begin
  if v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if v_papel not in ('admin', 'coordenador') then
    raise exception 'Somente coordenadores e administradores registram ausências.' using errcode = '42501';
  end if;
  perform public._gestao_contexto(p_motivo);

  if p_id is not null then
    select a.* into v_old from public.ausencias a where a.id = p_id and a.ativo for update;
    if v_old.id is null then
      raise exception 'Ausência não encontrada.' using errcode = 'P0001';
    end if;
    perform public._ausencia_autoriza(v_old.funcionario_id, v_papel);
    if p_funcionario is not null and p_funcionario <> v_old.funcionario_id then
      raise exception 'Não é possível trocar o servidor de uma ausência: cancele esta e registre outra.'
        using errcode = 'P0001';
    end if;
  end if;

  v_func := coalesce(p_funcionario, v_old.funcionario_id);
  if v_func is null then
    raise exception 'Informe o servidor.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.perfis p where p.id = v_func) then
    raise exception 'Servidor não encontrado.' using errcode = 'P0001';
  end if;
  perform public._ausencia_autoriza(v_func, v_papel);

  if p_inicio is null or p_fim is null then
    raise exception 'Informe o início e o fim da ausência.' using errcode = 'P0001';
  end if;
  if p_fim < p_inicio then
    raise exception 'A data final não pode ser anterior à data inicial.' using errcode = 'P0001';
  end if;
  if p_fim - p_inicio > 366 then
    raise exception 'O período máximo é de 366 dias.' using errcode = 'P0001';
  end if;
  if p_categoria is null
     or p_categoria not in ('ferias', 'saude', 'licenca', 'capacitacao', 'servico_externo', 'outro') then
    raise exception 'Categoria de ausência inválida.' using errcode = 'P0001';
  end if;
  if v_meio and p_inicio <> p_fim then
    raise exception 'Meio período só vale para um único dia.' using errcode = 'P0001';
  end if;
  -- LGPD: nunca diagnóstico/CID. Atestado (saude) não aceita observação.
  if v_obs is not null
     and (p_categoria = 'saude' or v_obs ~* '\m[A-Z][0-9]{2}(\.[0-9])?\M' or v_obs ~* '\mcid\M') then
    raise exception 'Não informe diagnóstico ou CID: para atestado, deixe a observação em branco.'
      using errcode = 'P0001';
  end if;
  if char_length(v_obs) > 200 then
    raise exception 'A observação deve ter no máximo 200 caracteres.' using errcode = 'P0001';
  end if;

  -- Serializa gravações do mesmo servidor (sobreposição).
  perform pg_advisory_xact_lock(hashtext('ausencias:' || v_func::text));
  if exists (select 1 from public.ausencias a
              where a.ativo and a.funcionario_id = v_func
                and a.id is distinct from p_id
                and a.inicio <= p_fim and a.fim >= p_inicio) then
    raise exception 'Já existe ausência ativa que se sobrepõe a este período.' using errcode = 'P0001';
  end if;

  if p_id is null then
    v_dia := p_inicio;
  else
    v_dia := public._ausencia_min_alterado(
      v_old.inicio, v_old.fim, true, p_inicio, p_fim, true,
      v_old.categoria is distinct from p_categoria or v_old.meio_periodo is distinct from v_meio);
  end if;
  perform public._gestao_exige_aberto('ausencia', v_dia, v_papel);

  if p_id is null then
    insert into public.ausencias (funcionario_id, inicio, fim, categoria, meio_periodo, observacao)
    values (v_func, p_inicio, p_fim, p_categoria, v_meio, v_obs)
    returning id into v_id;
  else
    update public.ausencias
       set inicio = p_inicio, fim = p_fim, categoria = p_categoria, meio_periodo = v_meio, observacao = v_obs
     where id = p_id
    returning id into v_id;
  end if;

  perform set_config('app.encerrado_ok', '', true);
  return v_id;
end;
$$;

create or replace function public.desativar_ausencia(p_id uuid, p_motivo text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_papel text := public._gestao_papel();
  v_old   public.ausencias%rowtype;
begin
  if v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if v_papel not in ('admin', 'coordenador') then
    raise exception 'Somente coordenadores e administradores registram ausências.' using errcode = '42501';
  end if;
  perform public._gestao_contexto(p_motivo);
  select a.* into v_old from public.ausencias a where a.id = p_id and a.ativo for update;
  if v_old.id is null then
    raise exception 'Ausência não encontrada.' using errcode = 'P0001';
  end if;
  perform public._ausencia_autoriza(v_old.funcionario_id, v_papel);
  perform public._gestao_exige_aberto('ausencia', v_old.inicio, v_papel);
  update public.ausencias set ativo = false where id = p_id;
  perform set_config('app.encerrado_ok', '', true);
end;
$$;

-- 6.3 Metas (admin todas; coordenador perfis do seu CRAS exceto ele mesmo)
create or replace function public._meta_autoriza(p_funcionario uuid, p_papel text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cras_alvo uuid;
begin
  if p_papel = 'admin' then
    return;
  end if;
  if p_papel is distinct from 'coordenador' then
    raise exception 'Somente coordenadores e administradores podem definir metas.' using errcode = '42501';
  end if;
  if p_funcionario = (select auth.uid()) then
    raise exception 'Você não pode definir a sua própria meta.' using errcode = '42501';
  end if;
  select p.cras_id into v_cras_alvo from public.perfis p where p.id = p_funcionario;
  if public.meu_cras() is null or v_cras_alvo is distinct from public.meu_cras() then
    raise exception 'Só é possível definir metas para funcionários do seu CRAS.' using errcode = '42501';
  end if;
end;
$$;

create or replace function public._meta_gravar(
  p_id          uuid,
  p_funcionario uuid,
  p_mes         date,
  p_indicador   text,
  p_tipo        bigint,
  p_grupo       text,
  p_alvo        numeric,
  p_observacao  text,
  p_papel       text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_old   public.metas%rowtype;
  v_mes   date;
  v_grupo text := nullif(trim(coalesce(p_grupo, '')), '');
  v_id    uuid;
begin
  if p_papel is null or p_papel not in ('admin', 'coordenador') then
    raise exception 'Somente coordenadores e administradores podem definir metas.' using errcode = '42501';
  end if;
  if p_id is not null then
    select m.* into v_old from public.metas m where m.id = p_id and m.ativo for update;
    if v_old.id is null then
      raise exception 'Meta não encontrada.' using errcode = 'P0001';
    end if;
    perform public._meta_autoriza(v_old.funcionario_id, p_papel);
  end if;
  if p_funcionario is null then
    raise exception 'Informe o funcionário.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.perfis p where p.id = p_funcionario) then
    raise exception 'Funcionário não encontrado.' using errcode = 'P0001';
  end if;
  perform public._meta_autoriza(p_funcionario, p_papel);
  if p_mes is null then
    raise exception 'Informe o mês da meta.' using errcode = 'P0001';
  end if;
  v_mes := date_trunc('month', p_mes)::date;
  if p_tipo is not null and v_grupo is not null then
    raise exception 'Escolha um tipo OU um grupo, não os dois.' using errcode = 'P0001';
  end if;
  if p_tipo is not null and not exists (select 1 from public.tipos_atendimento t where t.id = p_tipo) then
    raise exception 'Tipo de atendimento inexistente.' using errcode = 'P0001';
  end if;
  if v_grupo is not null and not exists (
       select 1 from public.tipos_atendimento t where lower(trim(t.grupo)) = lower(v_grupo)) then
    raise exception 'Grupo inexistente.' using errcode = 'P0001';
  end if;

  perform public._gestao_exige_aberto('meta', v_mes, p_papel);
  if p_id is not null then
    perform public._gestao_exige_aberto('meta', v_old.mes, p_papel);
  end if;

  begin
    if p_id is null then
      insert into public.metas (funcionario_id, mes, indicador, tipo_id, grupo, alvo, observacao)
      values (p_funcionario, v_mes, p_indicador, p_tipo, v_grupo, p_alvo, p_observacao)
      returning id into v_id;
    else
      update public.metas
         set funcionario_id = p_funcionario, mes = v_mes, indicador = p_indicador, tipo_id = p_tipo,
             grupo = v_grupo, alvo = p_alvo, observacao = p_observacao
       where id = p_id
      returning id into v_id;
    end if;
  exception when unique_violation then
    raise exception 'Já existe uma meta deste indicador (e tipo/grupo) para este funcionário neste mês.'
      using errcode = '23505';
  end;

  perform set_config('app.encerrado_ok', '', true);
  return v_id;
end;
$$;

create or replace function public.salvar_meta(
  p_id          uuid,
  p_funcionario uuid,
  p_mes         date,
  p_indicador   text,
  p_tipo        bigint,
  p_grupo       text,
  p_alvo        numeric,
  p_observacao  text,
  p_motivo      text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_papel text := public._gestao_papel();
begin
  if v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  perform public._gestao_contexto(p_motivo);
  return public._meta_gravar(p_id, p_funcionario, p_mes, p_indicador, p_tipo, p_grupo, p_alvo, p_observacao, v_papel);
end;
$$;

create or replace function public.excluir_meta(p_id uuid, p_motivo text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_papel text := public._gestao_papel();
  v_old   public.metas%rowtype;
begin
  if v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if v_papel not in ('admin', 'coordenador') then
    raise exception 'Somente coordenadores e administradores podem definir metas.' using errcode = '42501';
  end if;
  perform public._gestao_contexto(p_motivo);
  select m.* into v_old from public.metas m where m.id = p_id and m.ativo for update;
  if v_old.id is null then
    raise exception 'Meta não encontrada.' using errcode = 'P0001';
  end if;
  perform public._meta_autoriza(v_old.funcionario_id, v_papel);
  perform public._gestao_exige_aberto('meta', v_old.mes, v_papel);
  update public.metas set ativo = false where id = p_id;
  perform set_config('app.encerrado_ok', '', true);
end;
$$;

-- Lote (≤ 500), tudo ou nada.
create or replace function public.salvar_metas_lote(p_metas jsonb, p_motivo text default null)
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_papel text := public._gestao_papel();
  v_item  jsonb;
  v_pos   int := 0;
  v_func  uuid;
  v_mes   date;
  v_tipo  bigint;
  v_alvo  numeric;
begin
  if v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if v_papel not in ('admin', 'coordenador') then
    raise exception 'Somente coordenadores e administradores podem definir metas.' using errcode = '42501';
  end if;
  if p_metas is null or jsonb_typeof(p_metas) <> 'array'
     or jsonb_array_length(p_metas) = 0 or jsonb_array_length(p_metas) > 500 then
    raise exception 'Envie de 1 a 500 metas.' using errcode = 'P0001';
  end if;
  perform public._gestao_contexto(p_motivo);

  for v_item in select e from jsonb_array_elements(p_metas) as e loop
    v_pos := v_pos + 1;
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Meta inválida na posição % do lote.', v_pos using errcode = 'P0001';
    end if;
    begin
      v_func := (v_item ->> 'funcionario_id')::uuid;
      v_mes  := (v_item ->> 'mes')::date;
      v_tipo := (v_item ->> 'tipo_id')::bigint;
      v_alvo := (v_item ->> 'alvo')::numeric;
    exception when others then
      raise exception 'Meta inválida na posição % do lote.', v_pos using errcode = 'P0001';
    end;
    perform public._meta_gravar(null, v_func, v_mes, v_item ->> 'indicador', v_tipo,
                                v_item ->> 'grupo', v_alvo, v_item ->> 'observacao', v_papel);
  end loop;
  return v_pos;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. RPCs de leitura (security invoker: a RLS define o escopo; inativo => nada)
-- -----------------------------------------------------------------------------

-- Dia disponível por servidor: 0 no fim de semana; senão greatest(0, 1 − F − A).
-- Coluna extra (aditiva ao contrato): base = dia útil descontado só o feriado
-- (0 | 0,5 | 1); base − disponivel = parcela de ausência do dia.
create or replace function public.dias_disponiveis(
  p_inicio      date,
  p_fim         date,
  p_cras        uuid default null,
  p_funcionario uuid default null
)
returns table (
  dia            date,
  funcionario_id uuid,
  util           boolean,
  feriado        text,
  ausencia       text,
  disponivel     numeric(3,1),
  base           numeric(3,1)
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_inicio is null or p_fim is null then
    raise exception 'Informe a data inicial e a data final do período.' using errcode = 'P0001';
  end if;
  if p_fim < p_inicio then
    raise exception 'A data final não pode ser anterior à data inicial.' using errcode = 'P0001';
  end if;
  if p_fim - p_inicio + 1 > 366 then
    raise exception 'O período máximo é de 366 dias.' using errcode = 'P0001';
  end if;
  if (select public.meu_papel()) is null then
    return;
  end if;

  return query
  with srv as (
    select p.id, p.cras_id
      from public.perfis p
     where p.cras_id is not null
       and (p_cras is null or p.cras_id = p_cras)
       and (p_funcionario is null or p.id = p_funcionario)
       and (p.ativo
            or exists (select 1 from public.metas m
                        where m.funcionario_id = p.id and m.ativo
                          and m.mes between date_trunc('month', p_inicio)::date and p_fim)
            or exists (select 1 from public.atendimentos a
                        where a.funcionario_id = p.id and a.data between p_inicio and p_fim))
  ),
  dias as (
    select g::date as d, extract(isodow from g) < 6 as u
      from generate_series(p_inicio::timestamp, p_fim::timestamp, interval '1 day') as g
  )
  select dd.d,
         s.id,
         dd.u,
         f.descricao,
         au.categoria,
         (case when not dd.u then 0
               else greatest(0, 1 - coalesce(f.fracao, 0) - coalesce(au.fracao, 0)) end)::numeric(3,1),
         (case when not dd.u then 0
               else greatest(0, 1 - coalesce(f.fracao, 0)) end)::numeric(3,1)
    from dias dd
   cross join srv s
    left join lateral (
      select max(case when fe.meio_periodo then 0.5 else 1 end) as fracao,
             (array_agg(fe.descricao order by fe.meio_periodo, fe.cras_id nulls last, fe.id))[1] as descricao
        from public.feriados fe
       where fe.ativo and fe.data = dd.d
         and (fe.cras_id is null or fe.cras_id = s.cras_id)
    ) f on true
    left join lateral (
      select max(case when a2.meio_periodo then 0.5 else 1 end) as fracao,
             (array_agg(a2.categoria order by a2.meio_periodo, a2.inicio))[1] as categoria
        from public.ausencias a2
       where a2.ativo and a2.funcionario_id = s.id
         and dd.d between a2.inicio and a2.fim
    ) au on true
   order by dd.d, s.id;
end;
$$;

comment on function public.dias_disponiveis(date, date, uuid, uuid) is
  'v5: disponibilidade por dia × servidor (feriados + ausências). security invoker; até 366 dias. Usa o CRAS atual do servidor.';

-- Meta × mês tocado pelo período, com a meta ajustada pela disponibilidade.
-- alvo_ajustado = alvo × dias_disponiveis_periodo ÷ dias_uteis_mes, onde dias_uteis_mes =
-- dias úteis do mês descontados os feriados (coluna extra no fim). Assim 200 × 17/22 = 154,55
-- (critério G-E1) e o feriado reduz a meta diária de todos (G-E2).
create or replace function public.desempenho_metas(
  p_inicio      date,
  p_fim         date,
  p_cras        uuid default null,
  p_funcionario uuid default null
)
returns table (
  meta_id                  uuid,
  funcionario_id           uuid,
  funcionario_nome         text,
  cras_id                  uuid,
  cras_nome                text,
  mes                      date,
  indicador                text,
  tipo_id                  bigint,
  grupo                    text,
  alvo                     numeric,
  dias_disponiveis_mes     numeric,
  dias_disponiveis_periodo numeric,
  dias_ausencia_periodo    numeric,
  ausencias_resumo         text,
  alvo_ajustado            numeric,
  realizado                numeric,
  percentual               numeric,
  projecao                 numeric,
  status                   text,
  dias_uteis_mes           numeric
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_hoje      date := public.hoje();
  v_mes_atual date := date_trunc('month', public.hoje())::date;
begin
  if p_inicio is null or p_fim is null then
    raise exception 'Informe a data inicial e a data final do período.' using errcode = 'P0001';
  end if;
  if p_fim < p_inicio then
    raise exception 'A data final não pode ser anterior à data inicial.' using errcode = 'P0001';
  end if;
  if p_fim - p_inicio + 1 > 366 then
    raise exception 'O período máximo é de 366 dias.' using errcode = 'P0001';
  end if;
  if (select public.meu_papel()) is null then
    return;
  end if;

  return query
  with meses as (
    select g::date as m_ini, (g + interval '1 month' - interval '1 day')::date as m_fim
      from generate_series(date_trunc('month', p_inicio), date_trunc('month', p_fim), interval '1 month') as g
  ),
  mt as (
    select m.id, m.funcionario_id as func, m.mes as m_mes, m.indicador as ind, m.tipo_id as tipo,
           m.grupo as grp, m.alvo as alv, me.m_ini, me.m_fim,
           greatest(p_inicio, me.m_ini) as per_ini, least(p_fim, me.m_fim) as per_fim
      from public.metas m
      join meses me on me.m_ini = m.mes
     where m.ativo
       and (p_funcionario is null or m.funcionario_id = p_funcionario)
       and (p_cras is null or exists (select 1 from public.perfis p
                                       where p.id = m.funcionario_id and p.cras_id = p_cras))
  ),
  dd as (
    select me.m_ini as dm, x.dia as d, x.funcionario_id as func, x.disponivel as disp, x.base as bas,
           x.ausencia as aus
      from meses me
     cross join lateral public.dias_disponiveis(me.m_ini, me.m_fim, p_cras, p_funcionario) as x
     where exists (select 1 from mt where mt.m_ini = me.m_ini)
  ),
  ag as (
    select mt.id,
           coalesce(sum(dd.disp), 0)::numeric as disp_mes,
           coalesce(sum(dd.bas), 0)::numeric as base_mes,
           coalesce(sum(dd.disp) filter (where dd.d between mt.per_ini and mt.per_fim), 0)::numeric as disp_per,
           coalesce(sum(dd.bas - dd.disp) filter (where dd.d between mt.per_ini and mt.per_fim), 0)::numeric as aus_per,
           coalesce(sum(dd.disp) filter (where dd.d < v_hoje), 0)::numeric as disp_ate_ontem
      from mt
      left join dd on dd.dm = mt.m_ini and dd.func = mt.func
     group by mt.id
  ),
  aus_cat as (
    select mt.id, dd.aus as cat, sum(dd.bas - dd.disp)::numeric(10,1) as dias
      from mt
      join dd on dd.dm = mt.m_ini and dd.func = mt.func
             and dd.d between mt.per_ini and mt.per_fim and dd.aus is not null
     group by mt.id, dd.aus
    having sum(dd.bas - dd.disp) > 0
  ),
  aus_txt as (
    select c.id,
           sum(c.dias)::numeric(10,1) as tot,
           count(*) as ncat,
           string_agg(
             (case c.cat when 'ferias' then 'Férias' when 'saude' then 'Saúde' when 'licenca' then 'Licença'
                         when 'capacitacao' then 'Capacitação' when 'servico_externo' then 'Serviço externo'
                         else 'Outro' end)
             || ' ' || replace(rtrim(rtrim(c.dias::text, '0'), '.'), '.', ','),
             '; ' order by c.dias desc, c.cat) as partes,
           max(case c.cat when 'ferias' then 'Férias' when 'saude' then 'Saúde' when 'licenca' then 'Licença'
                          when 'capacitacao' then 'Capacitação' when 'servico_externo' then 'Serviço externo'
                          else 'Outro' end) as rotulo
      from aus_cat c
     group by c.id
  ),
  ra as (
    select mt.id, a.id as at_id, a.data as d, a.duracao_segundos as seg
      from mt
      join public.atendimentos a
        on a.funcionario_id = mt.func and a.data between mt.m_ini and mt.m_fim
     where (mt.tipo is null and mt.grp is null)
        or (mt.tipo is not null and exists (
              select 1 from public.atendimento_tipos x
               where x.atendimento_id = a.id and x.tipo_id = mt.tipo))
        or (mt.grp is not null and exists (
              select 1 from public.atendimento_tipos x
                join public.tipos_atendimento t on t.id = x.tipo_id
               where x.atendimento_id = a.id and t.grupo = mt.grp))
  ),
  rl as (
    select mt.id,
           count(ra.at_id) filter (where ra.d between mt.per_ini and mt.per_fim)::numeric as n_per,
           coalesce(sum(ra.seg) filter (where ra.d between mt.per_ini and mt.per_fim), 0)::numeric as s_per,
           count(ra.at_id) filter (where ra.d < v_hoje)::numeric as n_ontem,
           coalesce(sum(ra.seg) filter (where ra.d < v_hoje), 0)::numeric as s_ontem,
           count(ra.at_id)::numeric as n_mes,
           coalesce(sum(ra.seg), 0)::numeric as s_mes
      from mt
      left join ra on ra.id = mt.id
     group by mt.id
  ),
  calc as (
    select mt.*, ag.disp_mes, ag.base_mes, ag.disp_per, ag.aus_per, ag.disp_ate_ontem,
           case when ag.base_mes = 0 then 0::numeric
                else round(mt.alv * ag.disp_per / ag.base_mes, 2) end as alvo_aj,
           case when ag.base_mes = 0 then 0::numeric
                else round(mt.alv * ag.disp_mes / ag.base_mes, 2) end as alvo_mes_aj,
           case when mt.ind = 'atendimentos' then rl.n_per   else round(rl.s_per / 3600.0, 2) end as real_per,
           case when mt.ind = 'atendimentos' then rl.n_ontem else round(rl.s_ontem / 3600.0, 2) end as real_ontem,
           case when mt.ind = 'atendimentos' then rl.n_mes   else round(rl.s_mes / 3600.0, 2) end as real_mes,
           case when tx.id is null then null
                when tx.ncat = 1 then replace(rtrim(rtrim(tx.tot::text, '0'), '.'), '.', ',')
                                      || case when tx.tot <= 1 then ' dia (' else ' dias (' end || tx.rotulo || ')'
                else replace(rtrim(rtrim(tx.tot::text, '0'), '.'), '.', ',') || ' dias (' || tx.partes || ')'
           end as resumo
      from mt
      join ag on ag.id = mt.id
      join rl on rl.id = mt.id
      left join aus_txt tx on tx.id = mt.id
  ),
  fin as (
    select c.*,
           case when c.alvo_aj = 0 then null else round(c.real_per / c.alvo_aj * 100, 1) end as pct,
           case when c.m_ini = v_mes_atual and c.disp_ate_ontem > 0
                then round(c.real_ontem / c.disp_ate_ontem * c.disp_mes, 1) end as proj
      from calc c
  )
  select f.id, f.func, coalesce(p.nome, '(funcionário de outro CRAS)'), p.cras_id, cr.nome,
         f.m_mes, f.ind, f.tipo, f.grp, f.alv,
         f.disp_mes, f.disp_per, f.aus_per, f.resumo,
         f.alvo_aj, f.real_per, f.pct, f.proj,
         case
           when f.alvo_aj = 0 then 'sem_dias'
           when f.m_ini < v_mes_atual then
             case when f.pct >= 100 then 'atingida' when f.pct >= 80 then 'atencao' else 'abaixo' end
           when f.real_mes >= f.alvo_mes_aj then 'atingida'
           when f.proj is not null and f.proj < 0.9 * f.alvo_mes_aj then 'em_risco'
           else 'no_ritmo'
         end,
         f.base_mes
    from fin f
    left join public.perfis p on p.id = f.func
    left join public.cras cr  on cr.id = p.cras_id
   order by cr.nome nulls last, p.nome nulls last, f.m_mes, f.ind, f.grp nulls first, f.tipo nulls first;
end;
$$;

comment on function public.desempenho_metas(date, date, uuid, uuid) is
  'v5: metas ativas × mês com meta ajustada por feriados/ausências, realizado, projeção e status. Fonte única do cálculo.';

-- Relatório Mensal: agregados (mês, mês anterior, mesmo mês do ano anterior).
-- Família = 'C' + dígitos do código familiar sem zeros à esquerda; senão 'N' + dígitos do NIS.
create or replace function public.resumo_mensal(p_mes date, p_cras uuid default null)
returns table (
  mes               date,
  nivel             text,
  cras_id           uuid,
  cras_nome         text,
  grupo             text,
  tipo_id           bigint,
  descricao         text,
  marcador          text,
  atendimentos      bigint,
  familias          bigint,
  sem_identificacao bigint,
  segundos          bigint,
  com_tempo         bigint
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_m0 date;
begin
  if p_mes is null then
    raise exception 'Informe o mês.' using errcode = 'P0001';
  end if;
  if (select public.meu_papel()) is null then
    return;
  end if;
  v_m0 := date_trunc('month', p_mes)::date;

  return query
  with ms as (
    select v_m0 as m
    union all select (v_m0 - interval '1 month')::date
    union all select (v_m0 - interval '1 year')::date
  ),
  b as (
    select ms.m, a.id as at_id, a.cras_id as cr, a.duracao_segundos as seg,
           case
             when nullif(ltrim(regexp_replace(coalesce(a.codigo_familiar, ''), '[^0-9]', '', 'g'), '0'), '') is not null
               then 'C' || ltrim(regexp_replace(a.codigo_familiar, '[^0-9]', '', 'g'), '0')
             when nullif(regexp_replace(coalesce(a.nis, ''), '[^0-9]', '', 'g'), '') is not null
               then 'N' || regexp_replace(a.nis, '[^0-9]', '', 'g')
           end as fam
      from ms
      join public.atendimentos a
        on a.data >= ms.m and a.data < (ms.m + interval '1 month')::date
     where p_cras is null or a.cras_id = p_cras
  ),
  bt as (
    select distinct b.m, b.at_id, t.id as tid, t.grupo as grp, t.descricao as dsc, t.marcadores as mks
      from b
      join public.atendimento_tipos x on x.atendimento_id = b.at_id
      join public.tipos_atendimento t on t.id = x.tipo_id
  ),
  bg as (select distinct bt.m, bt.at_id, bt.grp from bt),
  bm as (select distinct bt.m, bt.at_id, u.mk from bt cross join lateral unnest(bt.mks) as u(mk))
  select b.m, 'total'::text, null::uuid, null::text, null::text, null::bigint, null::text, null::text,
         count(*)::bigint, count(distinct b.fam)::bigint, count(*) filter (where b.fam is null)::bigint,
         coalesce(sum(b.seg), 0)::bigint, count(b.seg)::bigint
    from b group by b.m
  union all
  select b.m, 'cras', b.cr, c.nome, null, null, null, null,
         count(*), count(distinct b.fam), count(*) filter (where b.fam is null),
         coalesce(sum(b.seg), 0)::bigint, count(b.seg)
    from b left join public.cras c on c.id = b.cr
   group by b.m, b.cr, c.nome
  union all
  select b.m, 'grupo', null, null, bg.grp, null, null, null,
         count(*), count(distinct b.fam), count(*) filter (where b.fam is null),
         coalesce(sum(b.seg), 0)::bigint, count(b.seg)
    from b join bg on bg.m = b.m and bg.at_id = b.at_id
   group by b.m, bg.grp
  union all
  select b.m, 'tipo', null, null, bt.grp, bt.tid, bt.dsc, null,
         count(*), count(distinct b.fam), count(*) filter (where b.fam is null),
         coalesce(sum(b.seg), 0)::bigint, count(b.seg)
    from b join bt on bt.m = b.m and bt.at_id = b.at_id
   group by b.m, bt.grp, bt.tid, bt.dsc
  union all
  select b.m, 'marcador', null, null, null, null, null, bm.mk,
         count(*), count(distinct b.fam), count(*) filter (where b.fam is null),
         coalesce(sum(b.seg), 0)::bigint, count(b.seg)
    from b join bm on bm.m = b.m and bm.at_id = b.at_id
   group by b.m, bm.mk
   order by 1 desc, 2, 4, 5, 7, 8;
end;
$$;

comment on function public.resumo_mensal(date, uuid) is
  'v5: Relatório Mensal agregado (total/cras/grupo/tipo/marcador) com famílias distintas; security invoker; nenhum dado pessoal sai do banco.';

create or replace function public.resumo_mensal_equipe(p_mes date, p_cras uuid default null)
returns table (
  cras_id                       uuid,
  cras_nome                     text,
  servidores                    int,
  dias_disponiveis              numeric,
  dias_ausencia                 numeric,
  ausencias_por_categoria       jsonb,
  meta_ajustada                 numeric,
  realizado_meta                numeric,
  atendimentos_por_servidor_dia numeric,
  correcoes_aprovadas           bigint,
  correcoes_pendentes           bigint
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_ini date;
  v_fim date;
begin
  if p_mes is null then
    raise exception 'Informe o mês.' using errcode = 'P0001';
  end if;
  if (select public.meu_papel()) is null then
    return;
  end if;
  v_ini := date_trunc('month', p_mes)::date;
  v_fim := (v_ini + interval '1 month' - interval '1 day')::date;

  return query
  with dd as (
    select x.funcionario_id as func, x.disponivel as disp, x.base as bas, x.ausencia as aus, p.cras_id as cr
      from public.dias_disponiveis(v_ini, v_fim, p_cras, null) as x
      join public.perfis p on p.id = x.funcionario_id
  ),
  dc as (
    select dd.cr, count(distinct dd.func)::int as nserv, sum(dd.disp)::numeric as disp,
           sum(dd.bas - dd.disp)::numeric as aus
      from dd group by dd.cr
  ),
  cat as (
    select y.cr, jsonb_object_agg(y.aus, y.dias) as j
      from (select dd.cr, dd.aus, sum(dd.bas - dd.disp)::numeric as dias
              from dd where dd.aus is not null
             group by dd.cr, dd.aus
            having sum(dd.bas - dd.disp) > 0) y
     group by y.cr
  ),
  mt as (
    select dm.cras_id as cr, sum(dm.alvo_ajustado) as meta, sum(dm.realizado) as real
      from public.desempenho_metas(v_ini, v_fim, p_cras, null) as dm
     where dm.indicador = 'atendimentos' and dm.tipo_id is null and dm.grupo is null
     group by dm.cras_id
  ),
  atd as (
    select a.cras_id as cr, count(*)::numeric as n
      from public.atendimentos a
     where a.data between v_ini and v_fim and (p_cras is null or a.cras_id = p_cras)
     group by a.cras_id
  ),
  cor as (
    select coalesce(s.cras_id, a.cras_id) as cr,
           count(*) filter (where s.status = 'aprovada'
                              and (s.revisado_em at time zone 'America/Fortaleza')::date between v_ini and v_fim) as aprov,
           count(*) filter (where s.status = 'pendente') as pend
      from public.solicitacoes_correcao s
      left join public.atendimentos a on a.id = s.atendimento_id
     group by 1
  )
  select c.id, c.nome, coalesce(dc.nserv, 0), coalesce(dc.disp, 0), coalesce(dc.aus, 0),
         coalesce(cat.j, '{}'::jsonb), coalesce(mt.meta, 0), coalesce(mt.real, 0),
         case when coalesce(dc.disp, 0) = 0 then null else round(coalesce(atd.n, 0) / dc.disp, 2) end,
         coalesce(cor.aprov, 0)::bigint, coalesce(cor.pend, 0)::bigint
    from public.cras c
    left join dc  on dc.cr  = c.id
    left join cat on cat.cr = c.id
    left join mt  on mt.cr  = c.id
    left join atd on atd.cr = c.id
    left join cor on cor.cr = c.id
   where (p_cras is null or c.id = p_cras)
     and (coalesce(dc.nserv, 0) > 0 or coalesce(atd.n, 0) > 0
          or coalesce(cor.aprov, 0) > 0 or coalesce(cor.pend, 0) > 0)
   order by c.nome;
end;
$$;

comment on function public.resumo_mensal_equipe(date, uuid) is
  'v5: equipe por CRAS no mês (servidores, dias disponíveis/ausência, metas gerais, produtividade por servidor-dia, correções).';

-- "Precisa de atenção": só admin/coordenador (funcionário recebe vazio). Referência:
-- mês corrente até ONTEM. Sem polling: o app chama ao abrir a Gestão.
--   meta_em_risco     valor = projeção; referencia = meta ajustada do mês;
--                     detalhe {faltam, dias_restantes, por_dia}
--   dias_sem_registro valor = dias; referencia = 2; detalhe {desde, dias}
--   queda_producao    valor = % de queda; referencia = taxa base (atend./dia disponível);
--                     detalhe {taxa_recente, taxa_base, dias_recentes, dias_base}
--   correcoes_paradas valor = pendentes há > 2 dias úteis; referencia = 2; detalhe {mais_antiga}
--   sem_meta          valor/referencia null; detalhe {mes}
create or replace function public.alertas_gestao(p_cras uuid default null)
returns table (
  tipo             text,
  funcionario_id   uuid,
  funcionario_nome text,
  cras_id          uuid,
  cras_nome        text,
  valor            numeric,
  referencia       numeric,
  detalhe          jsonb
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_papel text := public.meu_papel();
  v_hoje  date := public.hoje();
  v_ontem date := public.hoje() - 1;
  v_m     date := date_trunc('month', public.hoje())::date;
  v_mfim  date := (date_trunc('month', public.hoje()) + interval '1 month' - interval '1 day')::date;
begin
  if v_papel is null or v_papel not in ('admin', 'coordenador') then
    return;
  end if;

  -- 1. Meta geral em risco (projeção < 90% da meta ajustada do mês).
  return query
  select 'meta_em_risco'::text, dm.funcionario_id, dm.funcionario_nome, dm.cras_id, dm.cras_nome,
         dm.projecao, dm.alvo_ajustado,
         jsonb_build_object(
           'faltam', ceil(greatest(dm.alvo_ajustado - dm.realizado, 0)),
           'dias_restantes', r.rest,
           'por_dia', case when r.rest > 0 then ceil(greatest(dm.alvo_ajustado - dm.realizado, 0) / r.rest) end)
    from public.desempenho_metas(v_m, v_mfim, p_cras, null) as dm
    join public.perfis p on p.id = dm.funcionario_id and p.ativo
    left join lateral (
      select coalesce(sum(x.disponivel), 0)::numeric as rest
        from public.dias_disponiveis(v_hoje, v_mfim, null, dm.funcionario_id) as x
    ) r on true
   where dm.status = 'em_risco'
     and dm.indicador = 'atendimentos' and dm.tipo_id is null and dm.grupo is null;

  -- 2. Dias disponíveis (= 1) seguidos sem atendimento: só a sequência mais recente.
  if v_ontem >= v_m then
    return query
    with dd as (
      select x.dia as d, x.funcionario_id as func, x.disponivel as disp
        from public.dias_disponiveis(v_m, v_ontem, p_cras, null) as x
    ),
    srv as (
      select p.id, p.nome, p.cras_id as cr
        from public.perfis p
       where p.ativo and p.cras_id is not null
         and p.id in (select dd.func from dd)
    ),
    ult as (
      select s.id, (select max(a.data) from public.atendimentos a
                     where a.funcionario_id = s.id and a.data between v_m and v_ontem) as u
        from srv s
    ),
    seq as (
      select ult.id, count(*)::numeric as n, min(dd.d) as desde
        from ult
        join dd on dd.func = ult.id and dd.disp = 1 and (ult.u is null or dd.d > ult.u)
       group by ult.id
    )
    select 'dias_sem_registro'::text, s.id, s.nome, s.cr, c.nome, seq.n, 2::numeric,
           jsonb_build_object('desde', seq.desde, 'dias', seq.n)
      from seq
      join srv s on s.id = seq.id
      left join public.cras c on c.id = s.cr
     where seq.n >= 2;
  end if;

  -- 3. Queda de produção: taxa dos últimos 7 dias corridos < 75% da taxa das 28 anteriores
  --    (por dia disponível), base ≥ 1 atendimento/dia. Servidor e CRAS.
  return query
  with dd as (
    select x.dia as d, x.funcionario_id as func, x.disponivel as disp
      from public.dias_disponiveis(v_hoje - 35, v_ontem, p_cras, null) as x
  ),
  srv as (
    select p.id, p.nome, p.cras_id as cr
      from public.perfis p
     where p.ativo and p.cras_id is not null and p.id in (select dd.func from dd)
  ),
  disp as (
    select dd.func,
           coalesce(sum(dd.disp) filter (where dd.d >= v_hoje - 7), 0)::numeric as dr,
           coalesce(sum(dd.disp) filter (where dd.d <  v_hoje - 7), 0)::numeric as db
      from dd group by dd.func
  ),
  atd as (
    select a.funcionario_id as func,
           count(*) filter (where a.data >= v_hoje - 7)::numeric as nr,
           count(*) filter (where a.data <  v_hoje - 7)::numeric as nb
      from public.atendimentos a
     where a.data between v_hoje - 35 and v_ontem
     group by a.funcionario_id
  ),
  ind as (
    select s.id, s.nome, s.cr, d.dr, d.db, coalesce(t.nr, 0) as nr, coalesce(t.nb, 0) as nb
      from srv s
      join disp d on d.func = s.id
      left join atd t on t.func = s.id
  ),
  porcras as (
    select i.cr, sum(i.dr) as dr, sum(i.db) as db, sum(i.nr) as nr, sum(i.nb) as nb
      from ind i group by i.cr
  ),
  todos as (
    select i.id, i.nome, i.cr, i.dr, i.db, i.nr, i.nb from ind i
    union all
    select null::uuid, null::text, pc.cr, pc.dr, pc.db, pc.nr, pc.nb from porcras pc
  )
  select 'queda_producao'::text, t.id, t.nome, t.cr, c.nome,
         round((1 - (t.nr / t.dr) / (t.nb / t.db)) * 100, 1),
         round(t.nb / t.db, 2),
         jsonb_build_object('taxa_recente', round(t.nr / t.dr, 2), 'taxa_base', round(t.nb / t.db, 2),
                            'dias_recentes', t.dr, 'dias_base', t.db)
    from todos t
    left join public.cras c on c.id = t.cr
   where t.dr > 0 and t.db > 0
     and t.nb / t.db >= 1
     and t.nr / t.dr < 0.75 * (t.nb / t.db);

  -- 4. Correções pendentes há mais de 2 dias úteis (descontando feriados), por CRAS.
  return query
  select 'correcoes_paradas'::text, null::uuid, null::text, c.id, c.nome,
         count(*)::numeric, 2::numeric,
         jsonb_build_object('mais_antiga', min((s.created_at at time zone 'America/Fortaleza')::date))
    from public.solicitacoes_correcao s
    left join public.atendimentos a on a.id = s.atendimento_id
    join public.cras c on c.id = coalesce(s.cras_id, a.cras_id)
   where s.status = 'pendente'
     and (p_cras is null or c.id = p_cras)
     and (select count(*)
            from generate_series(((s.created_at at time zone 'America/Fortaleza')::date + 1)::timestamp,
                                 v_hoje::timestamp, interval '1 day') as g
           where extract(isodow from g) < 6
             and not exists (select 1 from public.feriados f
                              where f.ativo and not f.meio_periodo and f.data = g::date
                                and (f.cras_id is null or f.cras_id = c.id))) > 2
   group by c.id, c.nome;

  -- 5. Perfil ativo com CRAS sem meta geral (atendimentos, todos os tipos) no mês corrente.
  return query
  select 'sem_meta'::text, p.id, p.nome, p.cras_id, c.nome, null::numeric, null::numeric,
         jsonb_build_object('mes', v_m)
    from public.perfis p
    left join public.cras c on c.id = p.cras_id
   where p.ativo and p.cras_id is not null
     and (p_cras is null or p.cras_id = p_cras)
     and not exists (select 1 from public.metas m
                      where m.funcionario_id = p.id and m.ativo and m.mes = v_m
                        and m.indicador = 'atendimentos' and m.tipo_id is null and m.grupo is null);
end;
$$;

comment on function public.alertas_gestao(uuid) is
  'v5: alertas "Precisa de atenção" calculados no servidor (admin/coordenador; funcionário recebe vazio).';

-- -----------------------------------------------------------------------------
-- 8. Melhorias e Novidades
-- -----------------------------------------------------------------------------
create table if not exists public.versoes (
  id           bigint generated always as identity primary key,
  numero       text not null unique constraint versoes_numero_check check (numero ~ '^v[0-9]+(\.[0-9]+)?$'),
  titulo       text not null constraint versoes_titulo_check check (char_length(titulo) between 3 and 120),
  resumo       text not null constraint versoes_resumo_check check (char_length(resumo) between 1 and 2000),
  mudancas     jsonb not null default '{}' constraint versoes_mudancas_check check (jsonb_typeof(mudancas) = 'object'),
  publicada    boolean not null default false,
  publicada_em timestamptz,
  criado_por   uuid references public.perfis(id) on delete restrict default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.versoes is 'v5: notas de versão ("Novidades"). Escrita só por RPC (salvar_versao/publicar_versao).';

create table if not exists public.melhorias (
  id                     uuid primary key default gen_random_uuid(),
  numero                 bigint generated always as identity unique,
  solicitante_id         uuid not null references public.perfis(id) on delete restrict,
  solicitante_nome       text not null,
  cras_id                uuid references public.cras(id) on delete restrict,
  titulo                 text not null constraint melhorias_titulo_check check (char_length(titulo) between 5 and 120),
  tipo                   text not null constraint melhorias_tipo_check
                         check (tipo in ('problema', 'melhoria', 'nova_funcao', 'relatorio', 'duvida')),
  area                   text not null constraint melhorias_area_check
                         check (area in ('novo_atendimento', 'meus_atendimentos', 'correcoes', 'painel', 'gestao',
                                         'administracao', 'perfil', 'melhorias', 'outra')),
  descricao              text not null constraint melhorias_descricao_check check (char_length(descricao) between 10 and 2000),
  beneficio              text not null constraint melhorias_beneficio_check check (char_length(beneficio) between 5 and 1000),
  alcance                text not null constraint melhorias_alcance_check check (alcance in ('so_eu', 'meu_cras', 'todos')),
  prioridade_sugerida    text not null constraint melhorias_prioridade_sugerida_check
                         check (prioridade_sugerida in ('baixa', 'media', 'alta', 'urgente')),
  justificativa_urgencia text constraint melhorias_justificativa_check
                         check (justificativa_urgencia is null or char_length(justificativa_urgencia) between 10 and 500),
  prazo_desejado         date,
  motivo_prazo           text constraint melhorias_motivo_prazo_check check (motivo_prazo is null or char_length(motivo_prazo) <= 300),
  estado                 text not null default 'recebida' constraint melhorias_estado_check
                         check (estado in ('recebida', 'aguardando_informacao', 'em_analise', 'planejada',
                                           'em_desenvolvimento', 'em_testes', 'entregue', 'recusada', 'duplicada')),
  prioridade_final       text constraint melhorias_prioridade_final_check
                         check (prioridade_final in ('baixa', 'media', 'alta', 'urgente')),
  previsao               text constraint melhorias_previsao_check check (previsao is null or char_length(previsao) <= 40),
  como_testar            text constraint melhorias_como_testar_check check (como_testar is null or char_length(como_testar) <= 2000),
  versao_id              bigint references public.versoes(id) on delete restrict,
  duplicada_de           uuid references public.melhorias(id) on delete restrict,
  ordem                  int not null default 0,
  entregue_em            timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

comment on table public.melhorias is 'v5: pedidos de melhoria/problemas. Escrita só por RPC; máquina de estados em mudar_estado_melhoria.';

create index if not exists melhorias_estado_ordem_idx  on public.melhorias (estado, ordem);
create index if not exists melhorias_solicitante_idx   on public.melhorias (solicitante_id, created_at);
create index if not exists melhorias_cras_estado_idx   on public.melhorias (cras_id, estado);

create table if not exists public.melhoria_eventos (
  id            bigint generated always as identity primary key,
  melhoria_id   uuid not null references public.melhorias(id) on delete restrict,
  autor_id      uuid references public.perfis(id) on delete restrict,
  autor_nome    text not null,
  tipo          text not null constraint melhoria_eventos_tipo_check
                check (tipo in ('criacao', 'estado', 'comentario', 'triagem', 'redacao', 'validacao')),
  estado_de     text,
  estado_para   text,
  texto         text constraint melhoria_eventos_texto_check check (texto is null or char_length(texto) <= 2000),
  editado_em    timestamptz,
  oculto        boolean not null default false,
  oculto_motivo text,
  oculto_por    uuid references public.perfis(id) on delete restrict,
  oculto_em     timestamptz,
  created_at    timestamptz not null default now()
);

comment on table public.melhoria_eventos is 'v5: linha do tempo IMUTÁVEL das melhorias (só texto em 15 min pelo autor e ocultação pelo admin, via RPC).';

create index if not exists melhoria_eventos_melhoria_idx on public.melhoria_eventos (melhoria_id, created_at);

create table if not exists public.melhoria_leituras (
  usuario_id  uuid not null references public.perfis(id) on delete restrict,
  melhoria_id uuid not null references public.melhorias(id) on delete restrict,
  lido_ate    timestamptz not null,
  primary key (usuario_id, melhoria_id)
);

create table if not exists public.versao_leituras (
  usuario_id uuid not null references public.perfis(id) on delete restrict,
  versao_id  bigint not null references public.versoes(id) on delete restrict,
  lida_em    timestamptz not null default now(),
  primary key (usuario_id, versao_id)
);

drop trigger if exists versoes_antes_gravar on public.versoes;
create trigger versoes_antes_gravar
  before insert or update on public.versoes
  for each row execute function public.v5_antes_gravar_autor();
drop trigger if exists melhorias_antes_gravar on public.melhorias;
create trigger melhorias_antes_gravar
  before insert or update on public.melhorias
  for each row execute function public.v5_antes_gravar();

-- Linha do tempo imutável: DELETE nunca; UPDATE só texto/editado_em ou oculto*, e só
-- dentro das RPCs (flag local de transação app.melhoria_evento).
create or replace function public.melhoria_eventos_imutavel()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'O histórico das solicitações não pode ser apagado.' using errcode = 'P0001';
  end if;
  if coalesce(current_setting('app.melhoria_evento', true), '') <> '1'
     or (new.id, new.melhoria_id, new.autor_id, new.autor_nome, new.tipo, new.estado_de, new.estado_para, new.created_at)
        is distinct from
        (old.id, old.melhoria_id, old.autor_id, old.autor_nome, old.tipo, old.estado_de, old.estado_para, old.created_at) then
    raise exception 'O histórico das solicitações não pode ser alterado.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists melhoria_eventos_imutavel on public.melhoria_eventos;
create trigger melhoria_eventos_imutavel
  before update or delete on public.melhoria_eventos
  for each row execute function public.melhoria_eventos_imutavel();
drop trigger if exists melhoria_eventos_sem_truncate on public.melhoria_eventos;
create trigger melhoria_eventos_sem_truncate
  before truncate on public.melhoria_eventos
  for each statement execute function public.historico_sem_truncate();

-- Q5: estados visíveis a todos os perfis ativos no roteiro. Para mudar, crie uma
-- migration nova com create or replace desta função (a política usa só ela).
create or replace function public.melhoria_no_roteiro(p_estado text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_estado in ('planejada', 'em_desenvolvimento', 'em_testes', 'entregue');
$$;

alter table public.versoes           enable row level security;
alter table public.melhorias         enable row level security;
alter table public.melhoria_eventos  enable row level security;
alter table public.melhoria_leituras enable row level security;
alter table public.versao_leituras   enable row level security;

drop policy if exists melhorias_select on public.melhorias;
create policy melhorias_select on public.melhorias
  for select to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or (
      (select public.meu_papel()) is not null
      and (
        solicitante_id = (select auth.uid())
        or ((select public.meu_papel()) = 'coordenador' and cras_id = (select public.meu_cras()))
        or public.melhoria_no_roteiro(estado)
      )
    )
  );

drop policy if exists melhoria_eventos_select on public.melhoria_eventos;
create policy melhoria_eventos_select on public.melhoria_eventos
  for select to authenticated
  using (exists (select 1 from public.melhorias m where m.id = melhoria_eventos.melhoria_id));

drop policy if exists versoes_select on public.versoes;
create policy versoes_select on public.versoes
  for select to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or ((select public.meu_papel()) is not null and publicada)
  );

drop policy if exists melhoria_leituras_select on public.melhoria_leituras;
create policy melhoria_leituras_select on public.melhoria_leituras
  for select to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or (usuario_id = (select auth.uid()) and (select public.meu_papel()) is not null)
  );

drop policy if exists versao_leituras_select on public.versao_leituras;
create policy versao_leituras_select on public.versao_leituras
  for select to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or (usuario_id = (select auth.uid()) and (select public.meu_papel()) is not null)
  );

-- Mesmo critério da política melhorias_select (usado dentro das RPCs security definer).
create or replace function public._melhoria_visivel(p_solicitante uuid, p_cras uuid, p_estado text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.meu_papel() = 'admin'
      or (public.meu_papel() is not null
          and (p_solicitante = (select auth.uid())
               or (public.meu_papel() = 'coordenador' and p_cras = public.meu_cras())
               or public.melhoria_no_roteiro(p_estado)));
$$;

create or replace function public._meu_nome()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.nome from public.perfis p where p.id = (select auth.uid());
$$;

create or replace function public.criar_melhoria(
  p_titulo                 text,
  p_tipo                   text,
  p_area                   text,
  p_descricao              text,
  p_beneficio              text,
  p_alcance                text,
  p_prioridade             text,
  p_justificativa_urgencia text,
  p_prazo                  date,
  p_motivo_prazo           text
)
returns table (id uuid, numero bigint)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_papel  text := public.meu_papel();
  v_tit    text := nullif(trim(coalesce(p_titulo, '')), '');
  v_desc   text := nullif(trim(coalesce(p_descricao, '')), '');
  v_ben    text := nullif(trim(coalesce(p_beneficio, '')), '');
  v_just   text := nullif(trim(coalesce(p_justificativa_urgencia, '')), '');
  v_mprazo text := nullif(trim(coalesce(p_motivo_prazo, '')), '');
  v_nome   text;
  v_cras   uuid;
  v_id     uuid;
  v_num    bigint;
begin
  if v_uid is null or v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if v_tit is null or char_length(v_tit) not between 5 and 120 then
    raise exception 'O título deve ter de 5 a 120 caracteres.' using errcode = 'P0001';
  end if;
  if p_tipo is null or p_tipo not in ('problema', 'melhoria', 'nova_funcao', 'relatorio', 'duvida') then
    raise exception 'Tipo de solicitação inválido.' using errcode = 'P0001';
  end if;
  if p_area is null or p_area not in ('novo_atendimento', 'meus_atendimentos', 'correcoes', 'painel', 'gestao',
                                      'administracao', 'perfil', 'melhorias', 'outra') then
    raise exception 'Área inválida.' using errcode = 'P0001';
  end if;
  if v_desc is null or char_length(v_desc) not between 10 and 2000 then
    raise exception 'A descrição deve ter de 10 a 2000 caracteres.' using errcode = 'P0001';
  end if;
  if v_ben is null or char_length(v_ben) not between 5 and 1000 then
    raise exception 'O benefício esperado deve ter de 5 a 1000 caracteres.' using errcode = 'P0001';
  end if;
  if p_alcance is null or p_alcance not in ('so_eu', 'meu_cras', 'todos') then
    raise exception 'Alcance inválido.' using errcode = 'P0001';
  end if;
  if p_prioridade is null or p_prioridade not in ('baixa', 'media', 'alta', 'urgente') then
    raise exception 'Prioridade inválida.' using errcode = 'P0001';
  end if;
  if p_prioridade = 'urgente' then
    if v_just is null or char_length(v_just) not between 10 and 500 then
      raise exception 'Justifique a prioridade urgente.' using errcode = 'P0001';
    end if;
  else
    v_just := null;
  end if;
  if p_prazo is not null and p_prazo < public.hoje() then
    raise exception 'O prazo desejado não pode estar no passado.' using errcode = 'P0001';
  end if;
  if char_length(v_mprazo) > 300 then
    raise exception 'O motivo do prazo deve ter no máximo 300 caracteres.' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext('melhorias:' || v_uid::text));
  if (select count(*) from public.melhorias m
       where m.solicitante_id = v_uid
         and (m.created_at at time zone 'America/Fortaleza')::date = public.hoje()) >= 10 then
    raise exception 'Limite de 10 solicitações por dia atingido.' using errcode = 'P0001';
  end if;

  select p.nome, p.cras_id into v_nome, v_cras from public.perfis p where p.id = v_uid;

  insert into public.melhorias (solicitante_id, solicitante_nome, cras_id, titulo, tipo, area, descricao,
                                beneficio, alcance, prioridade_sugerida, justificativa_urgencia,
                                prazo_desejado, motivo_prazo)
  values (v_uid, v_nome, v_cras, v_tit, p_tipo, p_area, v_desc, v_ben, p_alcance, p_prioridade, v_just,
          p_prazo, case when p_prazo is null then null else v_mprazo end)
  returning melhorias.id, melhorias.numero into v_id, v_num;

  insert into public.melhoria_eventos (melhoria_id, autor_id, autor_nome, tipo, estado_para)
  values (v_id, v_uid, v_nome, 'criacao', 'recebida');

  return query select v_id, v_num;
end;
$$;

create or replace function public.comentar_melhoria(p_id uuid, p_texto text)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_papel text := public.meu_papel();
  v_m     public.melhorias%rowtype;
  v_txt   text := nullif(trim(coalesce(p_texto, '')), '');
  v_id    bigint;
begin
  if v_uid is null or v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  select m.* into v_m from public.melhorias m where m.id = p_id;
  if v_m.id is null then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  if not (v_papel = 'admin'
          or v_m.solicitante_id = v_uid
          or (v_papel = 'coordenador' and public._melhoria_visivel(v_m.solicitante_id, v_m.cras_id, v_m.estado))) then
    raise exception 'Você não pode comentar nesta solicitação.' using errcode = '42501';
  end if;
  if v_txt is null or char_length(v_txt) > 2000 then
    raise exception 'O comentário deve ter de 1 a 2000 caracteres.' using errcode = 'P0001';
  end if;
  -- Anti-spam (revisão de segurança): 50 comentários por dia por pessoa (admin sem limite).
  if v_papel <> 'admin' then
    perform pg_advisory_xact_lock(hashtext('melhoria_comentarios:' || v_uid::text));
    if (select count(*) from public.melhoria_eventos e
         where e.autor_id = v_uid and e.tipo = 'comentario'
           and (e.created_at at time zone 'America/Fortaleza')::date = public.hoje()) >= 50 then
      raise exception 'Limite de 50 comentários por dia atingido.' using errcode = 'P0001';
    end if;
  end if;
  insert into public.melhoria_eventos (melhoria_id, autor_id, autor_nome, tipo, texto)
  values (p_id, v_uid, public._meu_nome(), 'comentario', v_txt)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.editar_comentario_melhoria(p_evento bigint, p_texto text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_e   public.melhoria_eventos%rowtype;
  v_txt text := nullif(trim(coalesce(p_texto, '')), '');
begin
  if v_uid is null or public.meu_papel() is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  select e.* into v_e from public.melhoria_eventos e where e.id = p_evento for update;
  if v_e.id is null then
    raise exception 'Comentário não encontrado.' using errcode = 'P0001';
  end if;
  if v_e.autor_id is distinct from v_uid or v_e.tipo <> 'comentario' then
    raise exception 'Você só pode corrigir os seus próprios comentários.' using errcode = '42501';
  end if;
  if v_e.oculto then
    raise exception 'Comentário oculto não pode ser corrigido.' using errcode = 'P0001';
  end if;
  if now() > v_e.created_at + interval '15 minutes' then
    raise exception 'O prazo de 15 minutos para corrigir o comentário terminou.' using errcode = 'P0001';
  end if;
  if v_txt is null or char_length(v_txt) > 2000 then
    raise exception 'O comentário deve ter de 1 a 2000 caracteres.' using errcode = 'P0001';
  end if;
  perform set_config('app.melhoria_evento', '1', true);
  update public.melhoria_eventos set texto = v_txt, editado_em = now() where id = p_evento;
  perform set_config('app.melhoria_evento', '', true);
end;
$$;

create or replace function public.ocultar_comentario_melhoria(p_evento bigint, p_motivo text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_e   public.melhoria_eventos%rowtype;
  v_mot text := nullif(trim(coalesce(p_motivo, '')), '');
begin
  if v_uid is null or public.meu_papel() is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if public.meu_papel() <> 'admin' then
    raise exception 'Somente administradores ocultam comentários.' using errcode = '42501';
  end if;
  if v_mot is null or char_length(v_mot) not between 5 and 300 then
    raise exception 'Informe o motivo (5 a 300 caracteres).' using errcode = 'P0001';
  end if;
  select e.* into v_e from public.melhoria_eventos e where e.id = p_evento for update;
  if v_e.id is null then
    raise exception 'Comentário não encontrado.' using errcode = 'P0001';
  end if;
  if v_e.oculto then
    raise exception 'Este comentário já está oculto.' using errcode = 'P0001';
  end if;
  perform set_config('app.melhoria_evento', '1', true);
  update public.melhoria_eventos
     set texto = null, oculto = true, oculto_motivo = v_mot, oculto_por = v_uid, oculto_em = now()
   where id = p_evento;
  perform set_config('app.melhoria_evento', '', true);
end;
$$;

-- Admin remove dado pessoal escrito por engano: o texto antigo NÃO é guardado.
-- Revisão de segurança (LGPD): também alcança justificativa_urgencia e motivo_prazo
-- (texto livre do solicitante, visível no roteiro). null = mantém; texto vazio = apaga.
-- Remove a assinatura de 5 argumentos de rascunhos aplicados só em bancos de teste.
drop function if exists public.redigir_melhoria(uuid, text, text, text, text);
create or replace function public.redigir_melhoria(
  p_id                     uuid,
  p_titulo                 text,
  p_descricao              text,
  p_beneficio              text,
  p_motivo                 text,
  p_justificativa_urgencia text default null,
  p_motivo_prazo           text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_m    public.melhorias%rowtype;
  v_tit  text := nullif(trim(coalesce(p_titulo, '')), '');
  v_desc text := nullif(trim(coalesce(p_descricao, '')), '');
  v_ben  text := nullif(trim(coalesce(p_beneficio, '')), '');
  v_mot  text := nullif(trim(coalesce(p_motivo, '')), '');
begin
  if v_uid is null or public.meu_papel() is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if public.meu_papel() <> 'admin' then
    raise exception 'Somente administradores editam o texto da solicitação.' using errcode = '42501';
  end if;
  select m.* into v_m from public.melhorias m where m.id = p_id for update;
  if v_m.id is null then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  if v_mot is null or char_length(v_mot) not between 5 and 300 then
    raise exception 'Informe o motivo (5 a 300 caracteres).' using errcode = 'P0001';
  end if;
  v_tit  := coalesce(v_tit, v_m.titulo);
  v_desc := coalesce(v_desc, v_m.descricao);
  v_ben  := coalesce(v_ben, v_m.beneficio);
  if char_length(v_tit) not between 5 and 120 then
    raise exception 'O título deve ter de 5 a 120 caracteres.' using errcode = 'P0001';
  end if;
  if char_length(v_desc) not between 10 and 2000 then
    raise exception 'A descrição deve ter de 10 a 2000 caracteres.' using errcode = 'P0001';
  end if;
  if char_length(v_ben) not between 5 and 1000 then
    raise exception 'O benefício esperado deve ter de 5 a 1000 caracteres.' using errcode = 'P0001';
  end if;
  if p_justificativa_urgencia is not null
     and char_length(nullif(trim(p_justificativa_urgencia), '')) not between 10 and 500 then
    raise exception 'A justificativa da urgência deve ter de 10 a 500 caracteres (ou fique em branco para apagar).' using errcode = 'P0001';
  end if;
  if char_length(nullif(trim(coalesce(p_motivo_prazo, '')), '')) > 300 then
    raise exception 'O motivo do prazo deve ter no máximo 300 caracteres.' using errcode = 'P0001';
  end if;
  update public.melhorias
     set titulo = v_tit, descricao = v_desc, beneficio = v_ben,
         justificativa_urgencia = case when p_justificativa_urgencia is null then justificativa_urgencia
                                       else nullif(trim(p_justificativa_urgencia), '') end,
         motivo_prazo           = case when p_motivo_prazo is null then motivo_prazo
                                       else nullif(trim(p_motivo_prazo), '') end
   where id = p_id;
  insert into public.melhoria_eventos (melhoria_id, autor_id, autor_nome, tipo, texto)
  values (p_id, v_uid, public._meu_nome(), 'redacao', v_mot);
end;
$$;

create or replace function public.mudar_estado_melhoria(
  p_id               uuid,
  p_estado           text,
  p_comentario       text default null,
  p_previsao         text default null,
  p_prioridade_final text default null,
  p_duplicada_de     uuid default null,
  p_como_testar      text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_papel text := public.meu_papel();
  v_m     public.melhorias%rowtype;
  v_de    text;
  v_com   text := nullif(trim(coalesce(p_comentario, '')), '');
  v_prev  text;
  v_prio  text;
  v_teste text;
  v_ok    boolean;
begin
  if v_uid is null or v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  select m.* into v_m from public.melhorias m where m.id = p_id for update;
  if v_m.id is null or not public._melhoria_visivel(v_m.solicitante_id, v_m.cras_id, v_m.estado) then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  v_de := v_m.estado;

  if v_papel <> 'admin' then
    if not (v_m.solicitante_id = v_uid and v_de = 'entregue' and p_estado = 'em_analise') then
      raise exception 'Somente administradores alteram o estado da solicitação.' using errcode = '42501';
    end if;
    if v_m.entregue_em is null or now() > v_m.entregue_em + interval '30 days' then
      raise exception 'O prazo de 30 dias para reabrir a entrega terminou.' using errcode = 'P0001';
    end if;
    if v_com is null then
      raise exception 'Explique por que a entrega não atendeu.' using errcode = 'P0001';
    end if;
  end if;

  v_ok := case v_de
    when 'recebida'              then p_estado in ('aguardando_informacao', 'em_analise', 'planejada', 'recusada', 'duplicada')
    when 'aguardando_informacao' then p_estado in ('em_analise', 'planejada', 'recusada', 'duplicada')
    when 'em_analise'            then p_estado in ('aguardando_informacao', 'planejada', 'recusada', 'duplicada')
    when 'planejada'             then p_estado in ('em_desenvolvimento', 'em_analise', 'recusada')
    when 'em_desenvolvimento'    then p_estado in ('em_testes', 'planejada')
    when 'em_testes'             then p_estado in ('entregue', 'em_desenvolvimento')
    when 'entregue'              then p_estado = 'em_analise'
    when 'recusada'              then p_estado = 'em_analise'
    when 'duplicada'             then p_estado = 'em_analise'
    else false
  end;
  if not coalesce(v_ok, false) then
    raise exception 'Transição de estado não permitida: % → %.', v_de, coalesce(p_estado, '(vazio)')
      using errcode = 'P0001';
  end if;

  if char_length(v_com) > 2000 then
    raise exception 'O comentário deve ter de 1 a 2000 caracteres.' using errcode = 'P0001';
  end if;
  if p_prioridade_final is not null and p_prioridade_final not in ('baixa', 'media', 'alta', 'urgente') then
    raise exception 'Prioridade inválida.' using errcode = 'P0001';
  end if;
  v_prev  := coalesce(nullif(trim(coalesce(p_previsao, '')), ''), v_m.previsao);
  v_prio  := coalesce(p_prioridade_final, v_m.prioridade_final);
  v_teste := coalesce(nullif(trim(coalesce(p_como_testar, '')), ''), v_m.como_testar);
  if char_length(v_prev) > 40 then
    raise exception 'A previsão deve ter no máximo 40 caracteres.' using errcode = 'P0001';
  end if;
  if char_length(v_teste) > 2000 then
    raise exception 'As instruções de teste devem ter no máximo 2000 caracteres.' using errcode = 'P0001';
  end if;

  if p_estado = 'aguardando_informacao' and v_com is null then
    raise exception 'Informe a pergunta ao solicitante.' using errcode = 'P0001';
  end if;
  if p_estado = 'recusada' and v_com is null then
    raise exception 'Informe a justificativa da recusa.' using errcode = 'P0001';
  end if;
  if p_estado = 'planejada' and (v_prev is null or v_prio is null) then
    raise exception 'Informe a versão ou o mês previsto.' using errcode = 'P0001';
  end if;
  if p_estado = 'em_testes' and v_teste is null then
    raise exception 'Informe como testar.' using errcode = 'P0001';
  end if;
  if p_estado = 'duplicada' and (
       p_duplicada_de is null or p_duplicada_de = p_id
       or not exists (select 1 from public.melhorias o where o.id = p_duplicada_de and o.estado <> 'duplicada')) then
    raise exception 'Informe a solicitação original.' using errcode = 'P0001';
  end if;
  if p_estado = 'entregue' and v_m.versao_id is null then
    raise exception 'Para marcar como entregue, publique uma versão com esta solicitação.' using errcode = 'P0001';
  end if;

  update public.melhorias
     set estado           = p_estado,
         previsao         = case when p_estado = 'planejada' then v_prev else coalesce(nullif(trim(coalesce(p_previsao, '')), ''), previsao) end,
         prioridade_final = v_prio,
         como_testar      = v_teste,
         duplicada_de     = case when p_estado = 'duplicada' then p_duplicada_de else null end,
         entregue_em      = case when p_estado = 'entregue' then coalesce(entregue_em, now()) else null end,
         versao_id        = case when v_de = 'entregue' then null else versao_id end
   where id = p_id;

  insert into public.melhoria_eventos (melhoria_id, autor_id, autor_nome, tipo, estado_de, estado_para, texto)
  values (p_id, v_uid, public._meu_nome(), 'estado', v_de, p_estado, v_com);
end;
$$;

create or replace function public.triar_melhoria(
  p_id               uuid,
  p_prioridade_final text,
  p_previsao         text,
  p_ordem            int
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_m    public.melhorias%rowtype;
  v_prio text;
  v_prev text;
begin
  if v_uid is null or public.meu_papel() is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if public.meu_papel() <> 'admin' then
    raise exception 'Somente administradores fazem a triagem.' using errcode = '42501';
  end if;
  select m.* into v_m from public.melhorias m where m.id = p_id for update;
  if v_m.id is null then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  if p_prioridade_final is not null and p_prioridade_final not in ('baixa', 'media', 'alta', 'urgente') then
    raise exception 'Prioridade inválida.' using errcode = 'P0001';
  end if;
  v_prio := coalesce(p_prioridade_final, v_m.prioridade_final);
  -- previsão: null mantém; texto vazio limpa (não permitido a partir de "planejada").
  v_prev := case when p_previsao is null then v_m.previsao else nullif(trim(p_previsao), '') end;
  if char_length(v_prev) > 40 then
    raise exception 'A previsão deve ter no máximo 40 caracteres.' using errcode = 'P0001';
  end if;
  if v_prev is null and v_m.estado in ('planejada', 'em_desenvolvimento', 'em_testes') then
    raise exception 'Informe a versão ou o mês previsto.' using errcode = 'P0001';
  end if;

  update public.melhorias
     set prioridade_final = v_prio, previsao = v_prev, ordem = coalesce(p_ordem, ordem)
   where id = p_id;

  if v_prio is distinct from v_m.prioridade_final or v_prev is distinct from v_m.previsao then
    insert into public.melhoria_eventos (melhoria_id, autor_id, autor_nome, tipo, texto)
    values (p_id, v_uid, public._meu_nome(), 'triagem',
            'Prioridade: ' || coalesce(case v_prio when 'baixa' then 'Baixa' when 'media' then 'Média'
                                                   when 'alta' then 'Alta' when 'urgente' then 'Urgente' end, '—')
            || ' · Previsão: ' || coalesce(v_prev, '—'));
  end if;
end;
$$;

create or replace function public.marcar_melhoria_lida(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_m   public.melhorias%rowtype;
begin
  if v_uid is null or public.meu_papel() is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  select m.* into v_m from public.melhorias m where m.id = p_id;
  if v_m.id is null or not public._melhoria_visivel(v_m.solicitante_id, v_m.cras_id, v_m.estado) then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  insert into public.melhoria_leituras (usuario_id, melhoria_id, lido_ate)
  values (v_uid, p_id, now())
  on conflict (usuario_id, melhoria_id) do update set lido_ate = excluded.lido_ate;
end;
$$;

create or replace function public.contador_melhorias()
returns table (nao_lidas int, recebidas int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_papel text := public.meu_papel();
begin
  if v_uid is null or v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  return query
  select (select count(*)::int
            from public.melhorias m
            left join public.melhoria_leituras l on l.melhoria_id = m.id and l.usuario_id = v_uid
           where m.solicitante_id = v_uid
             and exists (select 1 from public.melhoria_eventos e
                          where e.melhoria_id = m.id
                            and e.autor_id is distinct from v_uid
                            and e.created_at > coalesce(l.lido_ate, '-infinity'::timestamptz))),
         case when v_papel = 'admin'
              then (select count(*)::int from public.melhorias m where m.estado = 'recebida')
              else 0 end;
end;
$$;

create or replace function public._mudancas_validas(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p) = 'object'
     and not exists (select 1 from jsonb_object_keys(p) as k
                      where k not in ('funcionario', 'coordenador', 'gestao', 'atencao'))
     and not exists (
       select 1 from jsonb_each(p) as e
        where jsonb_typeof(e.value) <> 'array'
           or jsonb_array_length(e.value) > 30
           or exists (select 1 from jsonb_array_elements(e.value) as x
                       where jsonb_typeof(x) <> 'string' or char_length(x #>> '{}') not between 1 and 300));
$$;

create or replace function public.salvar_versao(
  p_id       bigint,
  p_numero   text,
  p_titulo   text,
  p_resumo   text,
  p_mudancas jsonb
)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_num  text := lower(nullif(trim(coalesce(p_numero, '')), ''));
  v_tit  text := nullif(trim(coalesce(p_titulo, '')), '');
  v_res  text := nullif(trim(coalesce(p_resumo, '')), '');
  v_mud  jsonb := coalesce(p_mudancas, '{}'::jsonb);
  v_id   bigint;
begin
  if v_uid is null or public.meu_papel() is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if public.meu_papel() <> 'admin' then
    raise exception 'Somente administradores gerenciam versões.' using errcode = '42501';
  end if;
  if v_num is null or v_num !~ '^v[0-9]+(\.[0-9]+)?$' then
    raise exception 'Número de versão inválido (use, por exemplo, v6 ou v6.1).' using errcode = 'P0001';
  end if;
  if v_tit is null or char_length(v_tit) not between 3 and 120 then
    raise exception 'O título da versão deve ter de 3 a 120 caracteres.' using errcode = 'P0001';
  end if;
  if v_res is null or char_length(v_res) > 2000 then
    raise exception 'O resumo deve ter de 1 a 2000 caracteres.' using errcode = 'P0001';
  end if;
  if not public._mudancas_validas(v_mud) then
    raise exception 'Lista de mudanças inválida (funcionario, coordenador, gestao, atencao: até 30 itens de até 300 caracteres).'
      using errcode = 'P0001';
  end if;
  if p_id is not null and not exists (select 1 from public.versoes v where v.id = p_id) then
    raise exception 'Versão não encontrada.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.versoes v where v.numero = v_num and v.id is distinct from p_id) then
    raise exception 'Já existe esta versão.' using errcode = '23505';
  end if;
  begin
    if p_id is null then
      insert into public.versoes (numero, titulo, resumo, mudancas)
      values (v_num, v_tit, v_res, v_mud)
      returning id into v_id;
    else
      update public.versoes set numero = v_num, titulo = v_tit, resumo = v_res, mudancas = v_mud
       where id = p_id
      returning id into v_id;
    end if;
  exception when unique_violation then
    raise exception 'Já existe esta versão.' using errcode = '23505';
  end;
  return v_id;
end;
$$;

create or replace function public.publicar_versao(p_id bigint, p_melhorias uuid[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_v    public.versoes%rowtype;
  v_m    public.melhorias%rowtype;
  v_nome text;
  v_mid  uuid;
begin
  if v_uid is null or public.meu_papel() is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if public.meu_papel() <> 'admin' then
    raise exception 'Somente administradores gerenciam versões.' using errcode = '42501';
  end if;
  select v.* into v_v from public.versoes v where v.id = p_id for update;
  if v_v.id is null then
    raise exception 'Versão não encontrada.' using errcode = 'P0001';
  end if;
  if v_v.publicada then
    raise exception 'Versão já publicada.' using errcode = 'P0001';
  end if;
  v_nome := public._meu_nome();

  for v_mid in select distinct x from unnest(coalesce(p_melhorias, '{}'::uuid[])) as x where x is not null loop
    select m.* into v_m from public.melhorias m where m.id = v_mid for update;
    if v_m.id is null then
      raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
    end if;
    if v_m.estado not in ('planejada', 'em_desenvolvimento', 'em_testes') then
      raise exception 'A solicitação #% não está planejada, em desenvolvimento ou em testes.', v_m.numero
        using errcode = 'P0001';
    end if;
    update public.melhorias
       set estado = 'entregue', versao_id = p_id, entregue_em = now(), duplicada_de = null
     where id = v_mid;
    insert into public.melhoria_eventos (melhoria_id, autor_id, autor_nome, tipo, estado_de, estado_para, texto)
    values (v_mid, v_uid, v_nome, 'estado', v_m.estado, 'entregue', 'Entregue na versão ' || v_v.numero || '.');
  end loop;

  update public.versoes set publicada = true, publicada_em = now() where id = p_id;
end;
$$;

create or replace function public.novidades_pendentes()
returns table (id bigint, numero text, titulo text, publicada_em timestamptz, nao_lidas int)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or public.meu_papel() is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  return query
  with nl as (
    select v.id as vid, v.numero as vnum, v.titulo as vtit, v.publicada_em as vpub
      from public.versoes v
     where v.publicada
       and not exists (select 1 from public.versao_leituras l where l.versao_id = v.id and l.usuario_id = v_uid)
  )
  select nl.vid, nl.vnum, nl.vtit, nl.vpub, (select count(*)::int from nl)
    from nl
   order by nl.vpub desc nulls last, nl.vid desc
   limit 1;
end;
$$;

create or replace function public.marcar_versao_lida(p_id bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or public.meu_papel() is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.versoes v
                  where v.id = p_id and (v.publicada or public.meu_papel() = 'admin')) then
    raise exception 'Versão não encontrada.' using errcode = 'P0001';
  end if;
  insert into public.versao_leituras (usuario_id, versao_id)
  values (v_uid, p_id)
  on conflict (usuario_id, versao_id) do nothing;
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Registros de operação (backup). Gravado pelo workflow com a connection string
--    (papel postgres); authenticated só lê (admin, via RLS).
-- -----------------------------------------------------------------------------
create table if not exists public.registros_operacao (
  id         bigint generated always as identity primary key,
  tipo       text not null constraint registros_operacao_tipo_check check (tipo in ('backup')),
  status     text not null constraint registros_operacao_status_check check (status in ('ok', 'falha')),
  detalhes   jsonb not null default '{}' constraint registros_operacao_detalhes_check check (jsonb_typeof(detalhes) = 'object'),
  created_at timestamptz not null default now()
);

comment on table public.registros_operacao is
  'v5: execuções do backup (só números: run_id, bytes, sha256, contagens). Escrita pelo workflow; leitura só admin.';

create index if not exists registros_operacao_tipo_idx on public.registros_operacao (tipo, created_at);

alter table public.registros_operacao enable row level security;
drop policy if exists registros_operacao_select on public.registros_operacao;
create policy registros_operacao_select on public.registros_operacao
  for select to authenticated
  using ((select public.meu_papel()) = 'admin');

-- -----------------------------------------------------------------------------
-- 10. Grants
-- -----------------------------------------------------------------------------
revoke all on table public.feriados, public.ausencias, public.auditoria_gestao,
                    public.versoes, public.melhorias, public.melhoria_eventos,
                    public.melhoria_leituras, public.versao_leituras, public.registros_operacao
  from anon, public, authenticated;
grant select on table public.feriados, public.ausencias, public.auditoria_gestao,
                      public.versoes, public.melhorias, public.melhoria_eventos,
                      public.melhoria_leituras, public.versao_leituras, public.registros_operacao
  to authenticated;

-- metas: só leitura direta (escrita pelas RPCs).
revoke all on table public.metas from anon, public;
revoke insert, update, delete, truncate, references, trigger on table public.metas from authenticated;
grant select on table public.metas to authenticated;

revoke all on all sequences in schema public from anon, public;
do $$
declare
  t text;
  s text;
begin
  foreach t in array array['feriados', 'auditoria_gestao', 'versoes', 'melhorias', 'melhoria_eventos', 'registros_operacao'] loop
    for s in
      select pg_get_serial_sequence('public.' || t, a.attname)
        from pg_attribute a
       where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped
         and pg_get_serial_sequence('public.' || t, a.attname) is not null
    loop
      execute format('revoke all on sequence %s from authenticated, anon, public', s);
    end loop;
  end loop;
end $$;

revoke execute on all functions in schema public from anon, public;

-- Internas e de trigger: ninguém executa via /rest/v1/rpc.
revoke execute on function public._sql_editor()                                    from authenticated, anon, public;
revoke execute on function public._gestao_papel()                                  from authenticated, anon, public;
revoke execute on function public._gestao_contexto(text)                           from authenticated, anon, public;
revoke execute on function public._gestao_exige_aberto(text, date, text)           from authenticated, anon, public;
revoke execute on function public._ausencia_min_alterado(date, date, boolean, date, date, boolean, boolean) from authenticated, anon, public;
revoke execute on function public._ausencia_autoriza(uuid, text)                   from authenticated, anon, public;
revoke execute on function public._meta_autoriza(uuid, text)                       from authenticated, anon, public;
revoke execute on function public._meta_gravar(uuid, uuid, date, text, bigint, text, numeric, text, text) from authenticated, anon, public;
revoke execute on function public._melhoria_visivel(uuid, uuid, text)              from authenticated, anon, public;
revoke execute on function public._meu_nome()                                      from authenticated, anon, public;
revoke execute on function public._mudancas_validas(jsonb)                         from authenticated, anon, public;
revoke execute on function public.v5_antes_gravar()                                from authenticated, anon, public;
revoke execute on function public.v5_antes_gravar_autor()                          from authenticated, anon, public;
revoke execute on function public.historico_sem_truncate()                         from authenticated, anon, public;
revoke execute on function public.tipos_normaliza_marcadores()                     from authenticated, anon, public;
revoke execute on function public.metas_antes_gravar()                             from authenticated, anon, public;
revoke execute on function public.auditoria_gestao_registrar()                     from authenticated, anon, public;
revoke execute on function public.auditoria_gestao_imutavel()                      from authenticated, anon, public;
revoke execute on function public.melhoria_eventos_imutavel()                      from authenticated, anon, public;

-- Usadas por políticas RLS / pelo app.
grant execute on function public.periodo_encerrado(text, date)  to authenticated;
grant execute on function public.melhoria_no_roteiro(text)      to authenticated;

-- RPCs públicas da v5 (só authenticated).
grant execute on function public.salvar_feriado(bigint, date, text, text, uuid, boolean, boolean, text)       to authenticated;
grant execute on function public.desativar_feriado(bigint, text)                                             to authenticated;
grant execute on function public.copiar_feriados_ano(int, int)                                               to authenticated;
grant execute on function public.salvar_ausencia(uuid, uuid, date, date, text, boolean, text, text)          to authenticated;
grant execute on function public.desativar_ausencia(uuid, text)                                              to authenticated;
grant execute on function public.salvar_meta(uuid, uuid, date, text, bigint, text, numeric, text, text)      to authenticated;
grant execute on function public.excluir_meta(uuid, text)                                                    to authenticated;
grant execute on function public.salvar_metas_lote(jsonb, text)                                              to authenticated;
grant execute on function public.dias_disponiveis(date, date, uuid, uuid)                                    to authenticated;
grant execute on function public.desempenho_metas(date, date, uuid, uuid)                                    to authenticated;
grant execute on function public.resumo_mensal(date, uuid)                                                   to authenticated;
grant execute on function public.resumo_mensal_equipe(date, uuid)                                            to authenticated;
grant execute on function public.alertas_gestao(uuid)                                                        to authenticated;
grant execute on function public.criar_melhoria(text, text, text, text, text, text, text, text, date, text)  to authenticated;
grant execute on function public.comentar_melhoria(uuid, text)                                               to authenticated;
grant execute on function public.editar_comentario_melhoria(bigint, text)                                    to authenticated;
grant execute on function public.ocultar_comentario_melhoria(bigint, text)                                   to authenticated;
grant execute on function public.redigir_melhoria(uuid, text, text, text, text, text, text)                  to authenticated;
grant execute on function public.mudar_estado_melhoria(uuid, text, text, text, text, uuid, text)             to authenticated;
grant execute on function public.triar_melhoria(uuid, text, text, int)                                       to authenticated;
grant execute on function public.marcar_melhoria_lida(uuid)                                                  to authenticated;
grant execute on function public.contador_melhorias()                                                        to authenticated;
grant execute on function public.salvar_versao(bigint, text, text, text, jsonb)                              to authenticated;
grant execute on function public.publicar_versao(bigint, uuid[])                                             to authenticated;
grant execute on function public.novidades_pendentes()                                                       to authenticated;
grant execute on function public.marcar_versao_lida(bigint)                                                  to authenticated;

-- Funções das versões anteriores continuam executáveis (reforço idempotente).
grant execute on function public.hoje()      to authenticated;
grant execute on function public.meu_papel() to authenticated;
grant execute on function public.meu_cras()  to authenticated;

alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

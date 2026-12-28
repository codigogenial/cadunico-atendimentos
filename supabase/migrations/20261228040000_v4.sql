-- =============================================================================
-- Apontamento de Atendimentos — Versão 4 (roda DEPOIS de init + seguranca + v2 + v3)
-- Contrato: /ARQUITETURA.md, seção 10.
-- Idempotente: pode ser executada mais de uma vez no SQL Editor sem erro.
--
-- 1. Metas individuais mensais (tabela public.metas) com RLS:
--    - ler: admin todas; coordenador as dos perfis do seu CRAS (inclusive as próprias);
--      funcionário as próprias; inativo nada.
--    - gravar (insert/update/delete direto): admin todas; coordenador só para perfis
--      do seu CRAS que NÃO sejam ele mesmo; funcionário e inativo nada.
--    - trigger: criado_por, created_at, updated_at, mês normalizado para o dia 1,
--      observação aparada (vazia => null, até 500), mensagens em português.
-- 2. RPCs de desempenho (security invoker: a RLS de atendimentos limita o escopo):
--    desempenho_diario e desempenho_horario. Período máximo de 366 dias.
-- 3. Grants (nada para anon; funções internas sem execute).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tabela de metas
-- -----------------------------------------------------------------------------
create table if not exists public.metas (
  id             uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references public.perfis(id) on delete restrict,
  mes            date not null constraint metas_mes_dia1_check check (extract(day from mes) = 1),
  indicador      text not null constraint metas_indicador_check check (indicador in ('atendimentos', 'horas')),
  tipo_id        bigint references public.tipos_atendimento(id) on delete restrict, -- null = todos os tipos
  alvo           numeric(10,2) not null constraint metas_alvo_check check (alvo > 0 and alvo <= 100000),
  observacao     text constraint metas_observacao_check check (observacao is null or char_length(observacao) <= 500),
  criado_por     uuid references public.perfis(id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

comment on table public.metas is
  'Metas individuais mensais (v4). mes = dia 1 do mês; indicador atendimentos|horas; tipo_id null = todos os tipos.';

create unique index if not exists metas_unica_idx
  on public.metas (funcionario_id, mes, indicador, coalesce(tipo_id, 0));
create index if not exists metas_mes_idx on public.metas (mes);

-- -----------------------------------------------------------------------------
-- 2. Trigger: autorização com mensagens claras (a RLS continua sendo a barreira
--    final), normalização e campos de auditoria.
--    security definer: consulta perfis/metas sem RLS só para validar; não devolve dados.
--    Chamadas sem auth.uid() (SQL Editor / service_role) não são bloqueadas.
-- -----------------------------------------------------------------------------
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

  -- Normalização e validação (mensagens em português; os CHECKs da tabela são a defesa final).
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

  if exists (
    select 1 from public.metas m
     where m.funcionario_id = new.funcionario_id
       and m.mes = new.mes
       and m.indicador = new.indicador
       and coalesce(m.tipo_id, 0) = coalesce(new.tipo_id, 0)
       and (tg_op = 'INSERT' or m.id <> old.id)
  ) then
    raise exception 'Já existe uma meta deste indicador (e tipo) para este funcionário neste mês.'
      using errcode = '23505';
  end if;

  if tg_op = 'INSERT' then
    new.criado_por := coalesce(v_uid, new.criado_por);
    new.created_at := now();
  else
    new.id         := old.id;
    new.created_at := old.created_at;
    -- Mantém o autor original. Aceita apenas null (ON DELETE SET NULL do perfil autor).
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

-- -----------------------------------------------------------------------------
-- 3. Row Level Security
--    A subconsulta em perfis passa pela RLS de perfis (coordenador só enxerga os
--    perfis do seu CRAS), o que reforça o mesmo escopo.
-- -----------------------------------------------------------------------------
alter table public.metas enable row level security;

drop policy if exists metas_select on public.metas;
drop policy if exists metas_insert on public.metas;
drop policy if exists metas_update on public.metas;
drop policy if exists metas_delete on public.metas;

create policy metas_select on public.metas
  for select to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or (funcionario_id = (select auth.uid()) and (select public.meu_papel()) is not null)
    or (
      (select public.meu_papel()) = 'coordenador'
      and exists (
        select 1 from public.perfis p
         where p.id = metas.funcionario_id
           and p.cras_id = (select public.meu_cras())
      )
    )
  );

create policy metas_insert on public.metas
  for insert to authenticated
  with check (
    (select public.meu_papel()) = 'admin'
    or (
      (select public.meu_papel()) = 'coordenador'
      and funcionario_id <> (select auth.uid())
      and exists (
        select 1 from public.perfis p
         where p.id = metas.funcionario_id
           and p.cras_id = (select public.meu_cras())
      )
    )
  );

-- USING: linhas que o coordenador pode alterar; WITH CHECK: o resultado também
-- precisa continuar no seu CRAS e não ser dele (impede "mover" a meta).
create policy metas_update on public.metas
  for update to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or (
      (select public.meu_papel()) = 'coordenador'
      and funcionario_id <> (select auth.uid())
      and exists (
        select 1 from public.perfis p
         where p.id = metas.funcionario_id
           and p.cras_id = (select public.meu_cras())
      )
    )
  )
  with check (
    (select public.meu_papel()) = 'admin'
    or (
      (select public.meu_papel()) = 'coordenador'
      and funcionario_id <> (select auth.uid())
      and exists (
        select 1 from public.perfis p
         where p.id = metas.funcionario_id
           and p.cras_id = (select public.meu_cras())
      )
    )
  );

create policy metas_delete on public.metas
  for delete to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or (
      (select public.meu_papel()) = 'coordenador'
      and funcionario_id <> (select auth.uid())
      and exists (
        select 1 from public.perfis p
         where p.id = metas.funcionario_id
           and p.cras_id = (select public.meu_cras())
      )
    )
  );

-- -----------------------------------------------------------------------------
-- 4. RPCs de desempenho (security invoker => RLS de atendimentos/perfis/cras
--    limita o escopo: funcionário vê só os próprios; coordenador o seu CRAS;
--    admin tudo; inativo nada).
-- -----------------------------------------------------------------------------
create or replace function public.desempenho_diario(
  p_inicio      date,
  p_fim         date,
  p_cras        uuid default null,
  p_funcionario uuid default null
)
returns table (
  dia              date,
  funcionario_id   uuid,
  funcionario_nome text,
  cras_id          uuid,
  cras_nome        text,
  atendimentos     bigint,
  segundos         bigint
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

  return query
  select a.data,
         a.funcionario_id,
         coalesce(p.nome, '(funcionário de outro CRAS)'),
         a.cras_id,
         c.nome,
         count(*)::bigint,
         coalesce(sum(a.duracao_segundos), 0)::bigint
    from public.atendimentos a
    join public.cras c        on c.id = a.cras_id
    left join public.perfis p on p.id = a.funcionario_id
   where a.data between p_inicio and p_fim
     and (p_cras is null or a.cras_id = p_cras)
     and (p_funcionario is null or a.funcionario_id = p_funcionario)
   group by a.data, a.funcionario_id, a.cras_id, c.nome, p.nome
   order by a.data, c.nome, coalesce(p.nome, '');
end;
$$;

comment on function public.desempenho_diario(date, date, uuid, uuid) is
  'Atendimentos e segundos por dia × funcionário (security invoker; período até 366 dias).';

create or replace function public.desempenho_horario(
  p_inicio      date,
  p_fim         date,
  p_cras        uuid default null,
  p_funcionario uuid default null
)
returns table (
  dia_semana   int,
  hora         int,
  atendimentos bigint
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

  return query
  select extract(dow  from x.local)::int,
         extract(hour from x.local)::int,
         count(*)::bigint
    from (
      select (coalesce(a.inicio_em, a.created_at) at time zone 'America/Fortaleza') as local
        from public.atendimentos a
       where a.data between p_inicio and p_fim
         and (p_cras is null or a.cras_id = p_cras)
         and (p_funcionario is null or a.funcionario_id = p_funcionario)
    ) x
   group by 1, 2
   order by 1, 2;
end;
$$;

comment on function public.desempenho_horario(date, date, uuid, uuid) is
  'Atendimentos por dia da semana (0=domingo) × hora, horário de Fortaleza, a partir de inicio_em ou created_at.';

-- -----------------------------------------------------------------------------
-- 5. Grants (mesma política das versões anteriores)
-- -----------------------------------------------------------------------------
revoke all on table public.metas from anon, public, authenticated;
grant select, insert, update, delete on table public.metas to authenticated;

revoke all on all sequences in schema public from anon, public;
revoke execute on all functions in schema public from anon, public;

-- Funções internas e de trigger: ninguém executa via /rest/v1/rpc.
revoke execute on function public.metas_antes_gravar() from authenticated, anon, public;

grant execute on function public.desempenho_diario(date, date, uuid, uuid)  to authenticated;
grant execute on function public.desempenho_horario(date, date, uuid, uuid) to authenticated;

alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

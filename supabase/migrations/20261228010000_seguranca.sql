-- =============================================================================
-- Apontamento de Atendimentos — Endurecimento de segurança (roda DEPOIS da init)
-- Idempotente: pode ser executada mais de uma vez no SQL Editor sem erro.
--
-- 1. Perfil inativo perde também a leitura de CRAS / tipos e a edição do próprio nome.
-- 2. Proteção do último administrador ativo (não pode ser rebaixado, inativado nem excluído
--    pela aplicação).
-- 3. RPC transacional public.salvar_atendimento: grava o atendimento e seus tipos numa
--    única transação (sem atendimento "órfão" sem tipo) e exige ao menos 1 tipo.
-- 4. Reforço de grants (nada para anon; funções de trigger fora do /rpc).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Políticas: exigir perfil ATIVO (meu_papel() retorna null para inativo/sem perfil)
-- -----------------------------------------------------------------------------
drop policy if exists cras_select on public.cras;
create policy cras_select on public.cras
  for select to authenticated
  using ((select public.meu_papel()) is not null);

drop policy if exists tipos_select on public.tipos_atendimento;
create policy tipos_select on public.tipos_atendimento
  for select to authenticated
  using ((select public.meu_papel()) is not null);

-- O próprio perfil continua LEGÍVEL (o app mostra "usuário inativo"), mas só é
-- editável (nome) por quem está ativo.
drop policy if exists perfis_update on public.perfis;
create policy perfis_update on public.perfis
  for update to authenticated
  using (
    (id = (select auth.uid()) and (select public.meu_papel()) is not null)
    or (select public.meu_papel()) = 'admin'
  )
  with check (
    (id = (select auth.uid()) and (select public.meu_papel()) is not null)
    or (select public.meu_papel()) = 'admin'
  );

-- -----------------------------------------------------------------------------
-- 2. Último administrador ativo
--    Vale para chamadas da aplicação (auth.uid() presente). O SQL Editor do painel
--    (sem auth.uid()) continua podendo corrigir qualquer situação.
-- -----------------------------------------------------------------------------
create or replace function public.perfis_protege_ultimo_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if old.papel = 'admin' and old.ativo
     and (tg_op = 'DELETE' or new.papel <> 'admin' or not new.ativo) then
    -- Serializa alterações concorrentes de administradores (dois admins se rebaixando
    -- ao mesmo tempo não podem zerar a lista).
    perform pg_advisory_xact_lock(hashtext('perfis_protege_ultimo_admin'));
    if not exists (
      select 1 from public.perfis p
       where p.papel = 'admin' and p.ativo and p.id <> old.id
    ) then
      raise exception 'Não é possível remover, rebaixar ou inativar o último administrador ativo.'
        using errcode = 'P0001';
    end if;
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists perfis_protege_ultimo_admin on public.perfis;
create trigger perfis_protege_ultimo_admin
  before update or delete on public.perfis
  for each row execute function public.perfis_protege_ultimo_admin();

-- -----------------------------------------------------------------------------
-- 3. RPC transacional de gravação
--    security invoker => RLS e os triggers existentes continuam valendo integralmente:
--    não-admin não forja funcionario_id/cras_id, não edita fora do prazo etc.
--    p_id null => insere; senão => atualiza (só as chaves presentes em p_dados).
-- -----------------------------------------------------------------------------
create or replace function public.salvar_atendimento(
  p_id    uuid,
  p_dados jsonb,
  p_tipos bigint[]
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_id    uuid;
  v_tipos bigint[];
begin
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then
    raise exception 'Dados do atendimento inválidos.' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(distinct t), '{}')
    into v_tipos
    from unnest(coalesce(p_tipos, '{}'::bigint[])) as t
   where t is not null;

  if cardinality(v_tipos) = 0 then
    raise exception 'Selecione ao menos um tipo de atendimento.' using errcode = 'P0001';
  end if;
  if cardinality(v_tipos) > 100 then
    raise exception 'Quantidade de tipos de atendimento inválida.' using errcode = 'P0001';
  end if;

  if p_id is null then
    insert into public.atendimentos (
      data, funcionario_id, cras_id, nis, codigo_familiar, nome_rf,
      endereco, referencia, contato, observacoes, acoes_realizadas
    ) values (
      coalesce((p_dados ->> 'data')::date, public.hoje()),
      -- Para não-admin o trigger atendimentos_antes_gravar SOBRESCREVE estes dois.
      coalesce((p_dados ->> 'funcionario_id')::uuid, (select auth.uid())),
      (p_dados ->> 'cras_id')::uuid,
      p_dados ->> 'nis',
      p_dados ->> 'codigo_familiar',
      p_dados ->> 'nome_rf',
      p_dados ->> 'endereco',
      p_dados ->> 'referencia',
      p_dados ->> 'contato',
      p_dados ->> 'observacoes',
      p_dados ->> 'acoes_realizadas'
    )
    returning id into v_id;
  else
    update public.atendimentos a set
      data             = case when p_dados ? 'data'             then coalesce((p_dados ->> 'data')::date, a.data) else a.data end,
      funcionario_id   = case when p_dados ? 'funcionario_id'   then coalesce((p_dados ->> 'funcionario_id')::uuid, a.funcionario_id) else a.funcionario_id end,
      cras_id          = case when p_dados ? 'cras_id'          then coalesce((p_dados ->> 'cras_id')::uuid, a.cras_id) else a.cras_id end,
      nis              = case when p_dados ? 'nis'              then p_dados ->> 'nis'              else a.nis end,
      codigo_familiar  = case when p_dados ? 'codigo_familiar'  then p_dados ->> 'codigo_familiar'  else a.codigo_familiar end,
      nome_rf          = case when p_dados ? 'nome_rf'          then p_dados ->> 'nome_rf'          else a.nome_rf end,
      endereco         = case when p_dados ? 'endereco'         then p_dados ->> 'endereco'         else a.endereco end,
      referencia       = case when p_dados ? 'referencia'       then p_dados ->> 'referencia'       else a.referencia end,
      contato          = case when p_dados ? 'contato'          then p_dados ->> 'contato'          else a.contato end,
      observacoes      = case when p_dados ? 'observacoes'      then p_dados ->> 'observacoes'      else a.observacoes end,
      acoes_realizadas = case when p_dados ? 'acoes_realizadas' then p_dados ->> 'acoes_realizadas' else a.acoes_realizadas end
     where a.id = p_id
    returning a.id into v_id;

    if v_id is null then
      -- RLS filtrou a linha: não existe, não é do usuário ou passou do prazo de edição.
      raise exception 'Atendimento não encontrado ou fora do prazo de edição.' using errcode = 'P0001';
    end if;
  end if;

  -- Tipo inexistente => erro; tipo INATIVO só pode permanecer se já estava vinculado.
  if exists (
    select 1
      from unnest(v_tipos) as t(id)
      left join public.tipos_atendimento ta on ta.id = t.id
     where ta.id is null
        or (not ta.ativo and not exists (
              select 1 from public.atendimento_tipos x
               where x.atendimento_id = v_id and x.tipo_id = t.id))
  ) then
    raise exception 'Tipo de atendimento inexistente ou inativo.' using errcode = 'P0001';
  end if;

  delete from public.atendimento_tipos
   where atendimento_id = v_id
     and tipo_id <> all (v_tipos);

  insert into public.atendimento_tipos (atendimento_id, tipo_id)
  select v_id, t
    from unnest(v_tipos) as t
   where not exists (
     select 1 from public.atendimento_tipos x
      where x.atendimento_id = v_id and x.tipo_id = t
   );

  return v_id;
end;
$$;

comment on function public.salvar_atendimento(uuid, jsonb, bigint[]) is
  'Grava atendimento + tipos numa única transação (security invoker: RLS e triggers valem).';

-- -----------------------------------------------------------------------------
-- 4. Grants (reforço idempotente)
-- -----------------------------------------------------------------------------
revoke all on table public.cras, public.perfis, public.tipos_atendimento,
                    public.atendimentos, public.atendimento_tipos
  from anon, public;

revoke execute on all functions in schema public from anon, public;

-- Funções de trigger nunca devem ser chamáveis via /rest/v1/rpc.
revoke execute on function public.handle_new_user()             from authenticated;
revoke execute on function public.handle_user_email_change()    from authenticated;
revoke execute on function public.perfis_protege_campos()       from authenticated;
revoke execute on function public.atendimentos_antes_gravar()   from authenticated;
revoke execute on function public.perfis_protege_ultimo_admin() from authenticated;

grant execute on function public.hoje()      to authenticated;
grant execute on function public.meu_papel() to authenticated;
grant execute on function public.meu_cras()  to authenticated;
grant execute on function public.relatorio_atendimentos(date, date, uuid, uuid) to authenticated;
grant execute on function public.salvar_atendimento(uuid, jsonb, bigint[])       to authenticated;

alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

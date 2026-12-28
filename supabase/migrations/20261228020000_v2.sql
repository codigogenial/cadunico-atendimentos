-- =============================================================================
-- Apontamento de Atendimentos — Versão 2 (roda DEPOIS de init + seguranca)
-- Contrato: /ARQUITETURA.md, seção 8.
-- Idempotente: pode ser executada mais de uma vez no SQL Editor sem erro.
--
-- 1. Tempo gasto (cronômetro): colunas inicio_em, fim_em, duracao_segundos.
-- 2. Somente admin altera/exclui atendimentos; escrita em atendimentos e
--    atendimento_tipos SOMENTE por RPC (sem insert/update/delete diretos).
-- 3. salvar_atendimento passa a ser security definer com autorização explícita.
-- 4. Solicitações de correção (funcionário/coordenador pedem, admin aprova).
-- 5. relatorio_atendimentos ganha tempo_total_segundos.
-- 6. Grants.
--
-- ATENÇÃO (security definer): dentro dessas funções o papel efetivo é o dono
-- (postgres), então a RLS NÃO filtra nada. Toda autorização é feita explicitamente
-- com auth.uid() / meu_papel() / meu_cras(), que continuam lendo o JWT do usuário.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Colunas de tempo
-- -----------------------------------------------------------------------------
alter table public.atendimentos add column if not exists inicio_em        timestamptz;
alter table public.atendimentos add column if not exists fim_em           timestamptz;
alter table public.atendimentos add column if not exists duracao_segundos integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.atendimentos'::regclass
       and conname = 'atendimentos_duracao_segundos_check'
  ) then
    alter table public.atendimentos
      add constraint atendimentos_duracao_segundos_check
      check (duracao_segundos between 1 and 43200);
  end if;
end $$;

-- Relatórios de tempo filtram por período e somam a duração (index-only scan).
create index if not exists atendimentos_data_duracao_idx
  on public.atendimentos (data, cras_id) include (duracao_segundos, funcionario_id)
  where duracao_segundos is not null;

-- -----------------------------------------------------------------------------
-- 2. Trigger de atendimentos (mantém toda a lógica da init + tempo + bloqueio
--    de UPDATE por não-admin como defesa em profundidade).
-- -----------------------------------------------------------------------------
create or replace function public.atendimentos_antes_gravar()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_papel text;
  v_cras  uuid;
  v_ativo boolean;
begin
  -- Normalização: string vazia vira null; NIS/código ficam só com dígitos.
  new.nis              := nullif(regexp_replace(coalesce(new.nis, ''), '[^0-9]', '', 'g'), '');
  new.codigo_familiar  := nullif(regexp_replace(coalesce(new.codigo_familiar, ''), '[^0-9]', '', 'g'), '');
  new.nome_rf          := trim(new.nome_rf);
  new.endereco         := nullif(trim(new.endereco), '');
  new.referencia       := nullif(trim(new.referencia), '');
  new.contato          := nullif(trim(new.contato), '');
  new.observacoes      := nullif(trim(new.observacoes), '');
  new.acoes_realizadas := nullif(trim(new.acoes_realizadas), '');

  if v_uid is not null then
    select p.papel, p.cras_id, p.ativo
      into v_papel, v_cras, v_ativo
      from public.perfis p
     where p.id = v_uid;

    if v_papel is null or not v_ativo then
      raise exception 'Perfil inexistente ou inativo.' using errcode = '42501';
    end if;
  end if;

  -- Data absurda (-infinity, ano 0001...) quebraria relatórios/filtros por período.
  -- Vale para toda gravação feita pela aplicação (inclusive admin); o SQL Editor fica livre.
  if v_uid is not null and (not isfinite(new.data) or new.data < date '2000-01-01') then
    raise exception 'Data do atendimento inválida.' using errcode = '22023';
  end if;

  -- Duração: mensagem amigável antes do CHECK da tabela (vale para todos).
  if new.duracao_segundos is not null and new.duracao_segundos not between 1 and 43200 then
    raise exception 'Duração inválida: deve ficar entre 1 segundo e 12 horas.' using errcode = 'P0001';
  end if;

  if tg_op = 'INSERT' then
    if v_uid is not null and v_papel <> 'admin' then
      if v_cras is null then
        raise exception 'Seu usuário ainda não tem CRAS atribuído (aguardando liberação).'
          using errcode = '42501';
      end if;
      if not exists (select 1 from public.cras c where c.id = v_cras and c.ativo) then
        raise exception 'Seu CRAS está inativo.' using errcode = '42501';
      end if;
      if new.data > public.hoje() then
        raise exception 'Não é permitido registrar atendimento com data futura.'
          using errcode = '22023';
      end if;
      new.funcionario_id := v_uid;
      new.cras_id        := v_cras;

      -- Cronômetro: o servidor define o fim; início e duração são validados.
      new.fim_em := now();
      if (new.inicio_em is null) <> (new.duracao_segundos is null) then
        raise exception 'Informe o início e a duração do cronômetro juntos.' using errcode = 'P0001';
      end if;
      if new.inicio_em is not null then
        if new.inicio_em > new.fim_em + interval '60 seconds' then
          raise exception 'O início do cronômetro não pode estar no futuro.' using errcode = 'P0001';
        end if;
        if new.inicio_em < new.fim_em - interval '12 hours' then
          raise exception 'O cronômetro foi iniciado há mais de 12 horas. Zere o cronômetro e registre novamente.'
            using errcode = 'P0001';
        end if;
        if new.duracao_segundos > extract(epoch from (new.fim_em - new.inicio_em)) + 60 then
          raise exception 'A duração informada é maior que o tempo decorrido desde o início do cronômetro.'
            using errcode = 'P0001';
        end if;
      end if;
    else
      -- admin (ou SQL Editor): pode informar outro funcionário/CRAS.
      new.funcionario_id := coalesce(new.funcionario_id, v_uid);
      if new.cras_id is null then
        select p.cras_id into new.cras_id
          from public.perfis p where p.id = new.funcionario_id;
      end if;
      if new.cras_id is null then
        raise exception 'Informe o CRAS do atendimento (funcionário sem CRAS).'
          using errcode = '23502';
      end if;
      -- Tempo livre para admin; se informou o início e não o fim, o fim é agora.
      if new.inicio_em is not null and new.fim_em is null then
        new.fim_em := now();
      end if;
    end if;
    new.created_at := now();
    new.updated_at := now();
  else -- UPDATE
    if v_uid is not null and v_papel <> 'admin' then
      -- v2: somente administradores alteram atendimentos já salvos.
      raise exception 'Somente administradores podem alterar um atendimento já salvo. Use "Solicitar correção".'
        using errcode = 'P0001';
    end if;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;

  return new;
end;
$$;

drop trigger if exists atendimentos_antes_gravar on public.atendimentos;
create trigger atendimentos_antes_gravar
  before insert or update on public.atendimentos
  for each row execute function public.atendimentos_antes_gravar();

-- -----------------------------------------------------------------------------
-- 3. Políticas de escrita: somente admin (os SELECTs ficam como estão).
--    Além disso os grants diretos de escrita são revogados (seção 9): estas
--    políticas são defesa em profundidade caso alguém volte a conceder o grant.
-- -----------------------------------------------------------------------------
drop policy if exists atendimentos_insert on public.atendimentos;
drop policy if exists atendimentos_update on public.atendimentos;
drop policy if exists atendimentos_delete on public.atendimentos;
create policy atendimentos_insert on public.atendimentos
  for insert to authenticated
  with check ((select public.meu_papel()) = 'admin');
create policy atendimentos_update on public.atendimentos
  for update to authenticated
  using ((select public.meu_papel()) = 'admin')
  with check ((select public.meu_papel()) = 'admin');
create policy atendimentos_delete on public.atendimentos
  for delete to authenticated
  using ((select public.meu_papel()) = 'admin');

drop policy if exists atendimento_tipos_insert on public.atendimento_tipos;
drop policy if exists atendimento_tipos_update on public.atendimento_tipos;
drop policy if exists atendimento_tipos_delete on public.atendimento_tipos;
create policy atendimento_tipos_insert on public.atendimento_tipos
  for insert to authenticated
  with check ((select public.meu_papel()) = 'admin');
create policy atendimento_tipos_update on public.atendimento_tipos
  for update to authenticated
  using ((select public.meu_papel()) = 'admin')
  with check ((select public.meu_papel()) = 'admin');
create policy atendimento_tipos_delete on public.atendimento_tipos
  for delete to authenticated
  using ((select public.meu_papel()) = 'admin');

-- -----------------------------------------------------------------------------
-- 4. Função INTERNA de gravação (não exposta: execute revogado de todos).
--    p_id null => insere (tipos obrigatórios); senão atualiza só as chaves
--    presentes em p_dados. p_tipos null => mantém os tipos atuais (só no update).
--    NÃO faz autorização: quem chama (salvar_atendimento / revisar_correcao) faz.
-- -----------------------------------------------------------------------------
create or replace function public.atendimento_gravar_interno(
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
  v_d     jsonb := coalesce(p_dados, '{}'::jsonb);
begin
  if jsonb_typeof(v_d) <> 'object' then
    raise exception 'Dados do atendimento inválidos.' using errcode = 'P0001';
  end if;
  if p_id is null and p_tipos is null then
    raise exception 'Selecione ao menos um tipo de atendimento.' using errcode = 'P0001';
  end if;

  if p_tipos is not null then
    select coalesce(array_agg(distinct t), '{}')
      into v_tipos
      from unnest(p_tipos) as t
     where t is not null;

    if cardinality(v_tipos) = 0 then
      raise exception 'Selecione ao menos um tipo de atendimento.' using errcode = 'P0001';
    end if;
    if cardinality(v_tipos) > 100 then
      raise exception 'Quantidade de tipos de atendimento inválida.' using errcode = 'P0001';
    end if;
  end if;

  if p_id is null then
    insert into public.atendimentos (
      data, funcionario_id, cras_id, nis, codigo_familiar, nome_rf,
      endereco, referencia, contato, observacoes, acoes_realizadas,
      inicio_em, fim_em, duracao_segundos
    ) values (
      coalesce((v_d ->> 'data')::date, public.hoje()),
      coalesce((v_d ->> 'funcionario_id')::uuid, (select auth.uid())),
      (v_d ->> 'cras_id')::uuid,
      v_d ->> 'nis',
      v_d ->> 'codigo_familiar',
      v_d ->> 'nome_rf',
      v_d ->> 'endereco',
      v_d ->> 'referencia',
      v_d ->> 'contato',
      v_d ->> 'observacoes',
      v_d ->> 'acoes_realizadas',
      (v_d ->> 'inicio_em')::timestamptz,
      (v_d ->> 'fim_em')::timestamptz,
      (v_d ->> 'duracao_segundos')::integer
    )
    returning id into v_id;
  else
    update public.atendimentos a set
      data             = case when v_d ? 'data'             then coalesce((v_d ->> 'data')::date, a.data) else a.data end,
      funcionario_id   = case when v_d ? 'funcionario_id'   then coalesce((v_d ->> 'funcionario_id')::uuid, a.funcionario_id) else a.funcionario_id end,
      cras_id          = case when v_d ? 'cras_id'          then coalesce((v_d ->> 'cras_id')::uuid, a.cras_id) else a.cras_id end,
      nis              = case when v_d ? 'nis'              then v_d ->> 'nis'              else a.nis end,
      codigo_familiar  = case when v_d ? 'codigo_familiar'  then v_d ->> 'codigo_familiar'  else a.codigo_familiar end,
      nome_rf          = case when v_d ? 'nome_rf'          then v_d ->> 'nome_rf'          else a.nome_rf end,
      endereco         = case when v_d ? 'endereco'         then v_d ->> 'endereco'         else a.endereco end,
      referencia       = case when v_d ? 'referencia'       then v_d ->> 'referencia'       else a.referencia end,
      contato          = case when v_d ? 'contato'          then v_d ->> 'contato'          else a.contato end,
      observacoes      = case when v_d ? 'observacoes'      then v_d ->> 'observacoes'      else a.observacoes end,
      acoes_realizadas = case when v_d ? 'acoes_realizadas' then v_d ->> 'acoes_realizadas' else a.acoes_realizadas end,
      inicio_em        = case when v_d ? 'inicio_em'        then (v_d ->> 'inicio_em')::timestamptz      else a.inicio_em end,
      fim_em           = case when v_d ? 'fim_em'           then (v_d ->> 'fim_em')::timestamptz         else a.fim_em end,
      duracao_segundos = case when v_d ? 'duracao_segundos' then (v_d ->> 'duracao_segundos')::integer   else a.duracao_segundos end
     where a.id = p_id
    returning a.id into v_id;

    if v_id is null then
      raise exception 'Atendimento não encontrado.' using errcode = 'P0001';
    end if;
  end if;

  if v_tipos is not null then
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
  end if;

  return v_id;
end;
$$;

comment on function public.atendimento_gravar_interno(uuid, jsonb, bigint[]) is
  'INTERNA (sem execute para ninguém): grava atendimento + tipos. Sem autorização própria.';

-- -----------------------------------------------------------------------------
-- 5. RPC salvar_atendimento — security definer com autorização explícita.
-- -----------------------------------------------------------------------------
create or replace function public.salvar_atendimento(
  p_id    uuid,
  p_dados jsonb,
  p_tipos bigint[]
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_papel text := public.meu_papel();
  v_cras  uuid;
  v_dados jsonb;
begin
  if v_uid is null or v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = 'P0001';
  end if;
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then
    raise exception 'Dados do atendimento inválidos.' using errcode = 'P0001';
  end if;

  if v_papel = 'admin' then
    v_dados := p_dados;
  else
    if p_id is not null then
      raise exception 'Somente administradores podem alterar um atendimento já salvo. Use "Solicitar correção".'
        using errcode = 'P0001';
    end if;
    v_cras := public.meu_cras();
    if v_cras is null then
      raise exception 'Seu usuário ainda não tem CRAS atribuído (aguardando liberação).'
        using errcode = 'P0001';
    end if;
    -- Dono/CRAS do perfil; fim_em é definido pelo servidor (o trigger também força).
    v_dados := (p_dados - 'funcionario_id' - 'cras_id' - 'fim_em')
               || jsonb_build_object('funcionario_id', v_uid, 'cras_id', v_cras);
  end if;

  return public.atendimento_gravar_interno(p_id, v_dados, coalesce(p_tipos, '{}'::bigint[]));
end;
$$;

comment on function public.salvar_atendimento(uuid, jsonb, bigint[]) is
  'Grava atendimento + tipos numa transação. Não-admin só insere (dono/CRAS do perfil); admin insere ou altera.';

-- -----------------------------------------------------------------------------
-- 6. RPC excluir_atendimento (extra, admin) — necessária porque o DELETE direto
--    foi revogado. As solicitações ligadas ficam (atendimento_id vira null).
-- -----------------------------------------------------------------------------
create or replace function public.excluir_atendimento(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if coalesce(public.meu_papel(), '') <> 'admin' then
    raise exception 'Somente administradores podem excluir atendimentos.' using errcode = 'P0001';
  end if;
  delete from public.atendimentos where id = p_id;
  if not found then
    raise exception 'Atendimento não encontrado.' using errcode = 'P0001';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Solicitações de correção
--    Diferenças em relação ao contrato (para preservar o registro da decisão
--    quando uma exclusão é aprovada):
--      * atendimento_id é NULLABLE com ON DELETE SET NULL (não cascade);
--      * cras_id     = CRAS do atendimento no momento do pedido (visibilidade do
--                      coordenador mesmo depois da exclusão);
--      * snapshot    = cópia do atendimento (+ "tipos": [ids]) no momento do pedido.
-- -----------------------------------------------------------------------------
create table if not exists public.solicitacoes_correcao (
  id              uuid primary key default gen_random_uuid(),
  atendimento_id  uuid references public.atendimentos(id) on delete set null,
  solicitante_id  uuid not null default auth.uid() references public.perfis(id),
  tipo            text not null default 'alteracao' check (tipo in ('alteracao', 'exclusao')),
  motivo          text not null check (char_length(motivo) between 5 and 1000),
  dados_propostos jsonb check (dados_propostos is null or jsonb_typeof(dados_propostos) = 'object'),
  tipos_propostos bigint[],
  status          text not null default 'pendente'
                  check (status in ('pendente', 'aprovada', 'rejeitada', 'cancelada')),
  revisor_id      uuid references public.perfis(id),
  resposta        text check (resposta is null or char_length(resposta) <= 1000),
  revisado_em     timestamptz,
  created_at      timestamptz not null default now(),
  cras_id         uuid references public.cras(id),
  snapshot        jsonb,
  constraint solicitacoes_correcao_exclusao_sem_dados
    check (tipo = 'alteracao' or (dados_propostos is null and tipos_propostos is null))
);

create unique index if not exists solicitacoes_correcao_um_pendente_idx
  on public.solicitacoes_correcao (atendimento_id) where status = 'pendente';
create index if not exists solicitacoes_correcao_status_idx
  on public.solicitacoes_correcao (status, created_at);
create index if not exists solicitacoes_correcao_solicitante_idx
  on public.solicitacoes_correcao (solicitante_id, created_at);
create index if not exists solicitacoes_correcao_atendimento_idx
  on public.solicitacoes_correcao (atendimento_id);
create index if not exists solicitacoes_correcao_cras_idx
  on public.solicitacoes_correcao (cras_id, created_at);

alter table public.solicitacoes_correcao enable row level security;

drop policy if exists solicitacoes_select on public.solicitacoes_correcao;
create policy solicitacoes_select on public.solicitacoes_correcao
  for select to authenticated
  using (
    (select public.meu_papel()) = 'admin'
    or (solicitante_id = (select auth.uid()) and (select public.meu_papel()) is not null)
    or (
      (select public.meu_papel()) = 'coordenador'
      and (
        cras_id = (select public.meu_cras())
        or exists (select 1 from public.atendimentos a
                    where a.id = atendimento_id and a.cras_id = (select public.meu_cras()))
      )
    )
  );
-- Sem políticas de insert/update/delete: escrita somente pelas RPCs abaixo.

-- 7.1 solicitar_correcao
create or replace function public.solicitar_correcao(
  p_atendimento uuid,
  p_tipo        text,
  p_motivo      text,
  p_dados       jsonb,
  p_tipos       bigint[]
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_papel   text := public.meu_papel();
  v_tipo    text := coalesce(nullif(trim(p_tipo), ''), 'alteracao');
  v_motivo  text := trim(coalesce(p_motivo, ''));
  v_dados   jsonb := p_dados;
  v_tipos   bigint[];
  v_at      public.atendimentos%rowtype;
  v_chave   text;
  v_valor   jsonb;
  v_txt     text;
  v_data    date;
  v_dur     numeric;
  v_max     integer;
  v_id      uuid;
  v_snap    jsonb;
  v_norm    jsonb := '{}'::jsonb;  -- dados propostos normalizados (o que é gravado)
  v_permitidas constant text[] := array['data', 'nis', 'codigo_familiar', 'nome_rf', 'endereco',
    'referencia', 'contato', 'observacoes', 'acoes_realizadas', 'duracao_segundos'];
begin
  if v_uid is null or v_papel is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = 'P0001';
  end if;
  if v_tipo not in ('alteracao', 'exclusao') then
    raise exception 'Tipo de solicitação inválido (use alteracao ou exclusao).' using errcode = 'P0001';
  end if;
  if char_length(v_motivo) not between 5 and 1000 then
    raise exception 'Informe o motivo da solicitação (de 5 a 1000 caracteres).' using errcode = 'P0001';
  end if;

  select a.* into v_at from public.atendimentos a where a.id = p_atendimento for update;
  if v_at.id is null
     or not (v_at.funcionario_id = v_uid
             or (v_papel = 'coordenador' and v_at.cras_id = public.meu_cras())) then
    raise exception 'Atendimento não encontrado ou sem permissão para solicitar correção.' using errcode = 'P0001';
  end if;

  if v_tipo = 'exclusao' then
    v_dados := null;
    v_tipos := null;
  else
    if v_dados is not null and jsonb_typeof(v_dados) = 'null' then
      v_dados := null;
    end if;
    if v_dados is not null then
      if jsonb_typeof(v_dados) <> 'object' then
        raise exception 'Dados propostos inválidos.' using errcode = 'P0001';
      end if;
      for v_chave, v_valor in select key, value from jsonb_each(v_dados) loop
        if not (v_chave = any (v_permitidas)) then
          raise exception 'Campo não permitido na solicitação de correção: %.', v_chave using errcode = 'P0001';
        end if;
        if jsonb_typeof(v_valor) not in ('string', 'null')
           and not (v_chave = 'duracao_segundos' and jsonb_typeof(v_valor) = 'number') then
          raise exception 'Valor inválido para o campo %.', v_chave using errcode = 'P0001';
        end if;
        v_txt := v_dados ->> v_chave;
        case v_chave
          when 'data' then
            -- Só AAAA-MM-DD (não depende do DateStyle da sessão); sem infinity/ano absurdo.
            if coalesce(v_txt, '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
              raise exception 'Data proposta inválida.' using errcode = 'P0001';
            end if;
            begin
              v_data := v_txt::date;
            exception when others then
              raise exception 'Data proposta inválida.' using errcode = 'P0001';
            end;
            if v_data is null or v_data < date '2000-01-01' then
              raise exception 'Data proposta inválida.' using errcode = 'P0001';
            end if;
            if v_data > public.hoje() then
              raise exception 'Não é permitido registrar atendimento com data futura.' using errcode = 'P0001';
            end if;
            v_valor := to_jsonb(to_char(v_data, 'YYYY-MM-DD'));
          when 'nis' then
            if nullif(regexp_replace(coalesce(v_txt, ''), '[^0-9]', '', 'g'), '') !~ '^[0-9]{11}$' then
              raise exception 'NIS proposto inválido (11 dígitos).' using errcode = 'P0001';
            end if;
          when 'codigo_familiar' then
            if nullif(regexp_replace(coalesce(v_txt, ''), '[^0-9]', '', 'g'), '') !~ '^[0-9]{1,11}$' then
              raise exception 'Código familiar proposto inválido (até 11 dígitos).' using errcode = 'P0001';
            end if;
          when 'nome_rf' then
            if char_length(trim(coalesce(v_txt, ''))) not between 1 and 200 then
              raise exception 'Nome do RF proposto inválido (1 a 200 caracteres).' using errcode = 'P0001';
            end if;
          when 'duracao_segundos' then
            if v_txt is not null then
              begin
                v_dur := v_txt::numeric;
              exception when others then
                raise exception 'Duração inválida: deve ficar entre 1 segundo e 12 horas.' using errcode = 'P0001';
              end;
              if v_dur <> trunc(v_dur) or v_dur not between 1 and 43200 then
                raise exception 'Duração inválida: deve ficar entre 1 segundo e 12 horas.' using errcode = 'P0001';
              end if;
              -- Grava como inteiro: "1e3"/600.0 passariam aqui e quebrariam o ::integer na aprovação.
              v_valor := to_jsonb(v_dur::integer);
            end if;
          else
            v_max := (case v_chave when 'contato' then 100
                                   when 'endereco' then 300 when 'referencia' then 300
                                   else 4000 end);
            if char_length(coalesce(v_txt, '')) > v_max then
              raise exception 'Texto proposto muito longo no campo %.', v_chave using errcode = 'P0001';
            end if;
        end case;
        v_norm := v_norm || jsonb_build_object(v_chave, v_valor);
      end loop;
      v_dados := nullif(v_norm, '{}'::jsonb);
    end if;

    if p_tipos is not null then
      select coalesce(array_agg(distinct t order by t), '{}')
        into v_tipos
        from unnest(p_tipos) as t
       where t is not null;
      if cardinality(v_tipos) = 0 then
        raise exception 'Selecione ao menos um tipo de atendimento.' using errcode = 'P0001';
      end if;
      if cardinality(v_tipos) > 100 then
        raise exception 'Quantidade de tipos de atendimento inválida.' using errcode = 'P0001';
      end if;
      if exists (
        select 1
          from unnest(v_tipos) as t(id)
          left join public.tipos_atendimento ta on ta.id = t.id
         where ta.id is null
            or (not ta.ativo and not exists (
                  select 1 from public.atendimento_tipos x
                   where x.atendimento_id = v_at.id and x.tipo_id = t.id))
      ) then
        raise exception 'Tipo de atendimento inexistente ou inativo.' using errcode = 'P0001';
      end if;
    end if;

    if v_dados is null and v_tipos is null then
      raise exception 'Informe ao menos um campo ou os tipos a corrigir.' using errcode = 'P0001';
    end if;
  end if;

  if exists (select 1 from public.solicitacoes_correcao s
              where s.atendimento_id = v_at.id and s.status = 'pendente') then
    raise exception 'Já existe uma solicitação pendente para este atendimento.' using errcode = 'P0001';
  end if;

  v_snap := to_jsonb(v_at) || jsonb_build_object('tipos', coalesce((
    select jsonb_agg(x.tipo_id order by x.tipo_id)
      from public.atendimento_tipos x where x.atendimento_id = v_at.id), '[]'::jsonb));

  begin
    insert into public.solicitacoes_correcao
      (atendimento_id, solicitante_id, tipo, motivo, dados_propostos, tipos_propostos, cras_id, snapshot)
    values
      (v_at.id, v_uid, v_tipo, v_motivo, v_dados, v_tipos, v_at.cras_id, v_snap)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Já existe uma solicitação pendente para este atendimento.' using errcode = 'P0001';
  end;

  return v_id;
end;
$$;

-- 7.2 cancelar_correcao
create or replace function public.cancelar_correcao(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_s   public.solicitacoes_correcao%rowtype;
begin
  if v_uid is null or public.meu_papel() is null then
    raise exception 'Perfil inexistente ou inativo.' using errcode = 'P0001';
  end if;
  select s.* into v_s from public.solicitacoes_correcao s where s.id = p_id for update;
  if v_s.id is null or v_s.solicitante_id <> v_uid then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  if v_s.status <> 'pendente' then
    raise exception 'Somente solicitações pendentes podem ser canceladas.' using errcode = 'P0001';
  end if;
  update public.solicitacoes_correcao
     set status = 'cancelada', revisado_em = now()
   where id = p_id;
end;
$$;

-- 7.3 revisar_correcao
create or replace function public.revisar_correcao(
  p_id       uuid,
  p_aprovar  boolean,
  p_resposta text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := (select auth.uid());
  v_s        public.solicitacoes_correcao%rowtype;
  v_resposta text := nullif(trim(coalesce(p_resposta, '')), '');
begin
  if v_uid is null or coalesce(public.meu_papel(), '') <> 'admin' then
    raise exception 'Somente administradores podem revisar solicitações de correção.' using errcode = 'P0001';
  end if;
  if p_aprovar is null then
    raise exception 'Informe se a solicitação é aprovada ou rejeitada.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_resposta, '')) > 1000 then
    raise exception 'A resposta deve ter no máximo 1000 caracteres.' using errcode = 'P0001';
  end if;

  select s.* into v_s from public.solicitacoes_correcao s where s.id = p_id for update;
  if v_s.id is null then
    raise exception 'Solicitação não encontrada.' using errcode = 'P0001';
  end if;
  if v_s.status <> 'pendente' then
    raise exception 'Esta solicitação já foi revisada ou cancelada.' using errcode = 'P0001';
  end if;

  if not p_aprovar then
    if v_resposta is null then
      raise exception 'Informe a justificativa da rejeição.' using errcode = 'P0001';
    end if;
    update public.solicitacoes_correcao
       set status = 'rejeitada', revisor_id = v_uid, resposta = v_resposta, revisado_em = now()
     where id = p_id;
    return;
  end if;

  if v_s.atendimento_id is null
     or not exists (select 1 from public.atendimentos a where a.id = v_s.atendimento_id) then
    raise exception 'O atendimento desta solicitação não existe mais. Rejeite a solicitação.' using errcode = 'P0001';
  end if;

  -- Registra a decisão ANTES de aplicar (na exclusão o FK zera atendimento_id).
  update public.solicitacoes_correcao
     set status = 'aprovada', revisor_id = v_uid, resposta = v_resposta, revisado_em = now()
   where id = p_id;

  if v_s.tipo = 'exclusao' then
    delete from public.atendimentos where id = v_s.atendimento_id;
  else
    -- Mesma lógica de update do salvar_atendimento (como admin: o trigger vê auth.uid() do admin).
    -- Defesa em profundidade: só as chaves que solicitar_correcao aceita (nunca
    -- funcionario_id/cras_id/inicio_em/fim_em), mesmo que a linha tenha sido mexida fora da RPC.
    perform public.atendimento_gravar_interno(
      v_s.atendimento_id,
      (select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
         from jsonb_each(coalesce(v_s.dados_propostos, '{}'::jsonb)) as e
        where e.key = any (array['data', 'nis', 'codigo_familiar', 'nome_rf', 'endereco', 'referencia',
                                 'contato', 'observacoes', 'acoes_realizadas', 'duracao_segundos'])),
      v_s.tipos_propostos);
  end if;
end;
$$;

-- 7.4 LGPD (minimização): quando um atendimento é apagado (exclusão aprovada,
--     excluir_atendimento ou limpeza de retenção pelo SQL Editor), o histórico de
--     solicitações NÃO pode continuar guardando os dados pessoais dele. Mantém só o
--     necessário para auditar a decisão (nome do RF, data, tipos, CRAS, funcionário,
--     tempo); apaga NIS, código familiar, endereço, referência, contato e textos livres
--     do snapshot e dos dados propostos.
create or replace function public.atendimentos_minimiza_historico()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sensiveis constant text[] := array['nis', 'codigo_familiar', 'endereco', 'referencia',
                                       'contato', 'observacoes', 'acoes_realizadas'];
begin
  update public.solicitacoes_correcao s
     set snapshot        = case when s.snapshot is null then null
                                else (s.snapshot - v_sensiveis) || jsonb_build_object('excluido', true) end,
         dados_propostos = case when s.dados_propostos is null then null
                                else nullif(s.dados_propostos - v_sensiveis, '{}'::jsonb) end
   where s.atendimento_id = old.id;
  return old;
end;
$$;

drop trigger if exists atendimentos_minimiza_historico on public.atendimentos;
create trigger atendimentos_minimiza_historico
  before delete on public.atendimentos
  for each row execute function public.atendimentos_minimiza_historico();

-- -----------------------------------------------------------------------------
-- 8. Relatório com tempo total (security invoker: RLS limita o escopo).
--    Atendimento com N tipos conta seu tempo em cada um dos N tipos.
-- -----------------------------------------------------------------------------
drop function if exists public.relatorio_atendimentos(date, date, uuid, uuid);
create function public.relatorio_atendimentos(
  p_inicio      date,
  p_fim         date,
  p_cras        uuid default null,
  p_funcionario uuid default null
)
returns table (
  tipo_id              bigint,
  grupo                text,
  descricao            text,
  cras_id              uuid,
  cras_nome            text,
  funcionario_id       uuid,
  funcionario_nome     text,
  total                bigint,
  tempo_total_segundos bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.id,
         t.grupo,
         t.descricao,
         a.cras_id,
         c.nome,
         a.funcionario_id,
         coalesce(p.nome, '(funcionário de outro CRAS)'),
         count(*)::bigint,
         coalesce(sum(a.duracao_segundos), 0)::bigint
    from public.atendimentos a
    join public.atendimento_tipos at2 on at2.atendimento_id = a.id
    join public.tipos_atendimento t   on t.id = at2.tipo_id
    join public.cras c                on c.id = a.cras_id
    left join public.perfis p         on p.id = a.funcionario_id
   where a.data between p_inicio and p_fim
     and (p_cras is null or a.cras_id = p_cras)
     and (p_funcionario is null or a.funcionario_id = p_funcionario)
   group by t.id, a.cras_id, c.id, a.funcionario_id, p.nome
   order by c.nome, coalesce(p.nome, ''), t.ordem, t.descricao;
$$;

-- -----------------------------------------------------------------------------
-- 9. Grants
-- -----------------------------------------------------------------------------
revoke all on table public.cras, public.perfis, public.tipos_atendimento,
                    public.atendimentos, public.atendimento_tipos,
                    public.solicitacoes_correcao
  from anon, public;

-- Escrita em atendimentos / tipos vinculados somente via RPC.
revoke insert, update, delete, truncate, references, trigger
  on table public.atendimentos, public.atendimento_tipos from authenticated;
grant select on table public.atendimentos, public.atendimento_tipos to authenticated;

-- Solicitações: só leitura direta (RLS); escrita via RPC.
revoke all on table public.solicitacoes_correcao from authenticated;
grant select on table public.solicitacoes_correcao to authenticated;

revoke all on all sequences in schema public from anon, public;
revoke execute on all functions in schema public from anon, public;

-- Funções internas e de trigger: ninguém executa via /rest/v1/rpc.
revoke execute on function public.handle_new_user()                              from authenticated;
revoke execute on function public.handle_user_email_change()                     from authenticated;
revoke execute on function public.perfis_protege_campos()                        from authenticated;
revoke execute on function public.atendimentos_antes_gravar()                    from authenticated;
revoke execute on function public.perfis_protege_ultimo_admin()                  from authenticated;
revoke execute on function public.atendimentos_minimiza_historico()              from authenticated;
revoke execute on function public.atendimento_gravar_interno(uuid, jsonb, bigint[]) from authenticated, anon, public;

grant execute on function public.hoje()                                           to authenticated;
grant execute on function public.meu_papel()                                      to authenticated;
grant execute on function public.meu_cras()                                       to authenticated;
grant execute on function public.relatorio_atendimentos(date, date, uuid, uuid)   to authenticated;
grant execute on function public.salvar_atendimento(uuid, jsonb, bigint[])        to authenticated;
grant execute on function public.excluir_atendimento(uuid)                        to authenticated;
grant execute on function public.solicitar_correcao(uuid, text, text, jsonb, bigint[]) to authenticated;
grant execute on function public.cancelar_correcao(uuid)                          to authenticated;
grant execute on function public.revisar_correcao(uuid, boolean, text)            to authenticated;

alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon, public;

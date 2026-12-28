-- =============================================================================
-- Apontamento de Atendimentos — Versão 3 (roda DEPOIS de init + seguranca + v2)
-- Contrato: /ARQUITETURA.md, seção 9.
-- Idempotente: pode ser executada mais de uma vez no SQL Editor sem erro.
--
-- 1. Campos obrigatórios no atendimento (NIS, endereço, ações realizadas) —
--    trigger, salvar_atendimento (edição do admin) e solicitar_correcao.
--    Nome do RF sem números (mín. 3 letras); contato só dígitos (10 ou 11).
-- 2. Cronômetro: tolerância a relógio do aparelho adiantado (até 10 min) e
--    ajuste do início quando a duração passa do tempo decorrido.
-- 3. Exclusão de atendimento rejeita automaticamente as solicitações pendentes.
-- 4. Perfil: telefone, usuario (único, sem diferenciar maiúsculas), avatar_path.
-- 5. Storage: bucket privado 'avatares' + políticas em storage.objects.
-- 6. Grants.
--
-- Nenhuma coluna recebe NOT NULL: registros antigos sem NIS/endereço/ações
-- continuam válidos; a exigência vale para gravações feitas pela aplicação.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Trigger de atendimentos (toda a lógica da v2 + obrigatórios + relógio).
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
      -- v3: o início vem do relógio do aparelho, que pode estar adiantado/atrasado.
      new.fim_em := now();
      if (new.inicio_em is null) <> (new.duracao_segundos is null) then
        raise exception 'Informe o início e a duração do cronômetro juntos.' using errcode = 'P0001';
      end if;
      if new.inicio_em is not null then
        if new.inicio_em > new.fim_em + interval '10 minutes' then
          raise exception 'O início do cronômetro está no futuro. Confira a data e a hora do aparelho.'
            using errcode = 'P0001';
        end if;
        if new.inicio_em < new.fim_em - interval '12 hours' then
          raise exception 'O cronômetro foi iniciado há mais de 12 horas. Inicie um novo cronômetro e registre novamente.'
            using errcode = 'P0001';
        end if;
        -- Relógio do aparelho adiantado: em vez de recusar, o início passa a ser
        -- fim - duração (a duração já foi limitada a 1..43200 acima).
        if new.duracao_segundos > extract(epoch from (new.fim_em - new.inicio_em)) then
          new.inicio_em := new.fim_em - make_interval(secs => new.duracao_segundos);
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

    -- v3: obrigatórios em toda inserção feita pela aplicação (inclusive admin).
    if v_uid is not null then
      if new.nis is null or new.nis !~ '^[0-9]{11}$' then
        raise exception 'Informe o NIS (11 dígitos).' using errcode = 'P0001';
      end if;
      if new.endereco is null then
        raise exception 'Informe o endereço.' using errcode = 'P0001';
      end if;
      if new.acoes_realizadas is null then
        raise exception 'Informe as ações realizadas.' using errcode = 'P0001';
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

    -- v3: nenhuma gravação da aplicação pode ESVAZIAR os obrigatórios (registros
    -- antigos que já estavam vazios continuam aceitos aqui; a edição direta do admin
    -- em salvar_atendimento exige o preenchimento).
    if v_uid is not null then
      if new.nis is distinct from old.nis and (new.nis is null or new.nis !~ '^[0-9]{11}$') then
        raise exception 'Informe o NIS (11 dígitos).' using errcode = 'P0001';
      end if;
      if new.endereco is null and old.endereco is not null then
        raise exception 'Informe o endereço.' using errcode = 'P0001';
      end if;
      if new.acoes_realizadas is null and old.acoes_realizadas is not null then
        raise exception 'Informe as ações realizadas.' using errcode = 'P0001';
      end if;
    end if;

    new.created_at := old.created_at;
    new.updated_at := now();
  end if;

  -- v3 (gravações da aplicação; validado por último para não mascarar as demais mensagens).
  if v_uid is not null then
    -- Nome do RF sem números e com ao menos 3 letras (INSERT, ou UPDATE que muda o nome).
    -- Classe de letras explícita (ASCII + Latin-1 acentuado) para não depender do locale do banco.
    if tg_op = 'INSERT' or new.nome_rf is distinct from old.nome_rf then
      if new.nome_rf ~ '[0-9]' then
        raise exception 'O nome do responsável familiar não pode conter números.' using errcode = 'P0001';
      end if;
      if char_length(regexp_replace(coalesce(new.nome_rf, ''), '[^A-Za-zÀ-ÖØ-öø-ÿ]', '', 'g')) < 3 then
        raise exception 'Informe o nome completo (mínimo 3 letras).' using errcode = 'P0001';
      end if;
    end if;

    -- Contato só com dígitos (DDD + número). Só quando inserido ou alterado:
    -- registros antigos com texto livre não bloqueiam a edição de outros campos.
    if tg_op = 'INSERT' or new.contato is distinct from old.contato then
      -- (texto sem nenhum dígito, ex. 'ligar à tarde', também é recusado em vez de sumir)
      if new.contato is not null and regexp_replace(new.contato, '[^0-9]', '', 'g') !~ '^[0-9]{10,11}$' then
        raise exception 'Contato inválido: informe DDD + número (10 ou 11 dígitos).' using errcode = 'P0001';
      end if;
      new.contato := nullif(regexp_replace(coalesce(new.contato, ''), '[^0-9]', '', 'g'), '');
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists atendimentos_antes_gravar on public.atendimentos;
create trigger atendimentos_antes_gravar
  before insert or update on public.atendimentos
  for each row execute function public.atendimentos_antes_gravar();

-- -----------------------------------------------------------------------------
-- 2. salvar_atendimento (mesma lógica da v2) + edição direta do admin exige os
--    obrigatórios preenchidos no resultado final (contrato 9.1: registros antigos
--    sem valor precisam ser preenchidos quando o admin edita).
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
  v_id    uuid;
  v_nis   text;
  v_end   text;
  v_acoes text;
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

  v_id := public.atendimento_gravar_interno(p_id, v_dados, coalesce(p_tipos, '{}'::bigint[]));

  if p_id is not null then
    select a.nis, a.endereco, a.acoes_realizadas
      into v_nis, v_end, v_acoes
      from public.atendimentos a where a.id = v_id;
    if v_nis is null or v_nis !~ '^[0-9]{11}$' then
      raise exception 'Informe o NIS (11 dígitos).' using errcode = 'P0001';
    end if;
    if v_end is null then
      raise exception 'Informe o endereço.' using errcode = 'P0001';
    end if;
    if v_acoes is null then
      raise exception 'Informe as ações realizadas.' using errcode = 'P0001';
    end if;
  end if;

  return v_id;
end;
$$;

comment on function public.salvar_atendimento(uuid, jsonb, bigint[]) is
  'Grava atendimento + tipos numa transação. Não-admin só insere (dono/CRAS do perfil); admin insere ou altera. NIS, endereço e ações obrigatórios.';

-- -----------------------------------------------------------------------------
-- 3. solicitar_correcao (lógica e correções da v2) + não aceita proposta que
--    esvazie NIS, endereço ou ações realizadas.
-- -----------------------------------------------------------------------------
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
            -- v3: obrigatório (null/vazio também é recusado; na v2 null passava).
            if regexp_replace(coalesce(v_txt, ''), '[^0-9]', '', 'g') = '' then
              raise exception 'Informe o NIS (11 dígitos).' using errcode = 'P0001';
            end if;
            if regexp_replace(v_txt, '[^0-9]', '', 'g') !~ '^[0-9]{11}$' then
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
            -- v3: sem números e com ao menos 3 letras (mesma regra do trigger).
            if v_txt ~ '[0-9]' then
              raise exception 'O nome do responsável familiar não pode conter números.' using errcode = 'P0001';
            end if;
            if char_length(regexp_replace(v_txt, '[^A-Za-zÀ-ÖØ-öø-ÿ]', '', 'g')) < 3 then
              raise exception 'Informe o nome completo (mínimo 3 letras).' using errcode = 'P0001';
            end if;
            v_valor := to_jsonb(trim(v_txt));
          when 'contato' then
            -- v3: só dígitos; vazio/null limpa o contato (campo opcional).
            v_txt := nullif(trim(coalesce(v_txt, '')), '');
            if v_txt is not null and regexp_replace(v_txt, '[^0-9]', '', 'g') !~ '^[0-9]{10,11}$' then
              raise exception 'Contato inválido: informe DDD + número (10 ou 11 dígitos).' using errcode = 'P0001';
            end if;
            v_valor := to_jsonb(nullif(regexp_replace(coalesce(v_txt, ''), '[^0-9]', '', 'g'), ''));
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
            -- v3: endereço e ações realizadas não podem ser esvaziados.
            if v_chave = 'endereco' and trim(coalesce(v_txt, '')) = '' then
              raise exception 'Informe o endereço.' using errcode = 'P0001';
            end if;
            if v_chave = 'acoes_realizadas' and trim(coalesce(v_txt, '')) = '' then
              raise exception 'Informe as ações realizadas.' using errcode = 'P0001';
            end if;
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

-- -----------------------------------------------------------------------------
-- 4. Exclusão de atendimento: minimização LGPD (v2) + solicitações PENDENTES do
--    atendimento viram 'rejeitada' automaticamente (vale para excluir_atendimento
--    e para limpeza pelo SQL Editor). A exclusão aprovada via revisar_correcao já
--    marca a própria solicitação como 'aprovada' antes do delete.
-- -----------------------------------------------------------------------------
create or replace function public.atendimentos_minimiza_historico()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := (select auth.uid());
  v_sensiveis constant text[] := array['nis', 'codigo_familiar', 'endereco', 'referencia',
                                       'contato', 'observacoes', 'acoes_realizadas'];
begin
  update public.solicitacoes_correcao s
     set snapshot        = case when s.snapshot is null then null
                                else (s.snapshot - v_sensiveis) || jsonb_build_object('excluido', true) end,
         dados_propostos = case when s.dados_propostos is null then null
                                else nullif(s.dados_propostos - v_sensiveis, '{}'::jsonb) end,
         status          = case when s.status = 'pendente' then 'rejeitada' else s.status end,
         resposta        = case when s.status = 'pendente' then 'Atendimento excluído pelo administrador.'
                                else s.resposta end,
         revisor_id      = case when s.status = 'pendente'
                                 and exists (select 1 from public.perfis p where p.id = v_uid)
                                then v_uid else s.revisor_id end,
         revisado_em     = case when s.status = 'pendente' then now() else s.revisado_em end
   where s.atendimento_id = old.id;
  return old;
end;
$$;

drop trigger if exists atendimentos_minimiza_historico on public.atendimentos;
create trigger atendimentos_minimiza_historico
  before delete on public.atendimentos
  for each row execute function public.atendimentos_minimiza_historico();

-- -----------------------------------------------------------------------------
-- 5. Perfil: telefone, usuario, avatar_path
-- -----------------------------------------------------------------------------
alter table public.perfis add column if not exists telefone    text;
alter table public.perfis add column if not exists usuario     text;
alter table public.perfis add column if not exists avatar_path text;

comment on column public.perfis.telefone    is 'Só dígitos: DDD + número (10 ou 11). Opcional.';
comment on column public.perfis.usuario     is 'Nome de usuário único (sem diferenciar maiúsculas), ^[a-z0-9._]{3,30}$. Opcional.';
comment on column public.perfis.avatar_path is 'Caminho no bucket avatares: <id do perfil>/<arquivo>. Opcional.';

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.perfis'::regclass and conname = 'perfis_telefone_check') then
    alter table public.perfis add constraint perfis_telefone_check
      check (telefone is null or telefone ~ '^[0-9]{10,11}$');
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.perfis'::regclass and conname = 'perfis_usuario_check') then
    alter table public.perfis add constraint perfis_usuario_check
      check (usuario is null or usuario ~ '^[a-z0-9._]{3,30}$');
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.perfis'::regclass and conname = 'perfis_avatar_path_check') then
    -- Arquivo direto na pasta do próprio usuário, sem subpastas nem "..".
    alter table public.perfis add constraint perfis_avatar_path_check
      check (avatar_path is null or (
        char_length(avatar_path) <= 200
        and starts_with(avatar_path, id::text || '/')
        and substr(avatar_path, char_length(id::text) + 2) ~ '^[A-Za-z0-9_-][A-Za-z0-9._-]{0,150}$'
      ));
  end if;
end $$;

create unique index if not exists perfis_usuario_lower_idx
  on public.perfis (lower(usuario)) where usuario is not null;

-- 5.1 Normalização (insert e update): telefone só dígitos, usuario minúsculo,
--     vazio => null; mensagens amigáveis antes dos CHECKs / índice único.
create or replace function public.perfis_normaliza()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.telefone    := nullif(regexp_replace(coalesce(new.telefone, ''), '[^0-9]', '', 'g'), '');
  new.usuario     := nullif(lower(trim(coalesce(new.usuario, ''))), '');
  new.avatar_path := nullif(trim(coalesce(new.avatar_path, '')), '');

  if new.telefone is not null and new.telefone !~ '^[0-9]{10,11}$' then
    raise exception 'Telefone inválido: informe DDD + número (10 ou 11 dígitos).' using errcode = 'P0001';
  end if;

  if new.usuario is not null then
    if new.usuario !~ '^[a-z0-9._]{3,30}$' then
      raise exception 'Nome de usuário inválido: use de 3 a 30 caracteres (letras minúsculas, números, ponto ou sublinhado).'
        using errcode = 'P0001';
    end if;
    if (tg_op = 'INSERT' or new.usuario is distinct from old.usuario)
       and exists (select 1 from public.perfis p
                    where lower(p.usuario) = new.usuario and p.id <> new.id) then
      raise exception 'Este nome de usuário já está em uso.' using errcode = 'P0001';
    end if;
  end if;

  if new.avatar_path is not null
     and (char_length(new.avatar_path) > 200
          or not starts_with(new.avatar_path, new.id::text || '/')
          or substr(new.avatar_path, char_length(new.id::text) + 2) !~ '^[A-Za-z0-9_-][A-Za-z0-9._-]{0,150}$') then
    raise exception 'Caminho da foto de perfil inválido.' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

drop trigger if exists perfis_normaliza on public.perfis;
create trigger perfis_normaliza
  before insert or update on public.perfis
  for each row execute function public.perfis_normaliza();

-- 5.2 Proteção de campos (mesma lógica da init): o próprio usuário altera nome,
--     telefone, usuario e avatar_path; papel, CRAS, situação, e-mail, id e
--     created_at só admin (ou SQL Editor, sem auth.uid()).
create or replace function public.perfis_protege_campos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
     and coalesce(public.meu_papel(), '') <> 'admin' then
    if new.id         is distinct from old.id
    or new.papel      is distinct from old.papel
    or new.cras_id    is distinct from old.cras_id
    or new.ativo      is distinct from old.ativo
    or new.email      is distinct from old.email
    or new.created_at is distinct from old.created_at then
      raise exception 'Somente administradores podem alterar papel, CRAS, situação ou e-mail do perfil.'
        using errcode = '42501';
    end if;
  end if;
  new.nome := trim(new.nome);
  return new;
end;
$$;

drop trigger if exists perfis_protege_campos on public.perfis;
create trigger perfis_protege_campos
  before update on public.perfis
  for each row execute function public.perfis_protege_campos();

-- 5.3 Novo usuário: também aceita 'usuario' em raw_user_meta_data (se válido e livre).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nome    text := left(coalesce(
                     nullif(trim(new.raw_user_meta_data ->> 'nome'), ''),
                     nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
                     'Usuário'
                   ), 120);
  v_usuario text := nullif(lower(trim(coalesce(new.raw_user_meta_data ->> 'usuario', ''))), '');
begin
  if v_usuario is not null
     and (v_usuario !~ '^[a-z0-9._]{3,30}$'
          or exists (select 1 from public.perfis p where lower(p.usuario) = v_usuario)) then
    v_usuario := null;
  end if;

  begin
    insert into public.perfis (id, nome, email, usuario)
    values (new.id, v_nome, new.email, v_usuario)
    on conflict (id) do nothing;
  exception when unique_violation or raise_exception then
    -- Nome de usuário tomado em paralelo: cria o perfil sem ele (nunca bloqueia o cadastro).
    insert into public.perfis (id, nome, email)
    values (new.id, v_nome, new.email)
    on conflict (id) do nothing;
  end;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Storage: bucket privado 'avatares' (1 MB; jpeg/png/webp) e políticas.
--    Leitura: perfil ativo, só das fotos cujo PERFIL ele já pode ver (a própria;
--             coordenador: as do seu CRAS; admin: todas). A subconsulta em
--             public.perfis passa pela RLS de perfis: minimização (LGPD) e a
--             listagem do bucket não revela os ids de todos os usuários.
--    Escrita: só o arquivo '<seu uid>/avatar.jpg|png|webp' (perfil ativo), no
--             máximo 3 arquivos por pessoa (ninguém enche a cota de 1 GB do Free
--             com milhares de arquivos); admin grava no mesmo formato para
--             qualquer uid e apaga qualquer objeto do bucket (limpeza).
--    Nada para anon; nenhuma política fora do bucket 'avatares'.
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatares', 'avatares', false, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set name               = excluded.name,
      public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatares_select on storage.objects;
drop policy if exists avatares_insert on storage.objects;
drop policy if exists avatares_update on storage.objects;
drop policy if exists avatares_delete on storage.objects;

create policy avatares_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'avatares'
    and (select public.meu_papel()) is not null
    and (
      (select public.meu_papel()) = 'admin'
      or exists (select 1 from public.perfis p
                  where p.id::text = (storage.foldername(name))[1])
    )
  );

create policy avatares_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatares'
    and (
      (name in ((select auth.uid())::text || '/avatar.jpg',
                (select auth.uid())::text || '/avatar.png',
                (select auth.uid())::text || '/avatar.webp')
       and (select public.meu_papel()) is not null)
      or ((select public.meu_papel()) = 'admin'
          and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/avatar[.](jpg|png|webp)$')
    )
  );

create policy avatares_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatares'
    and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and (select public.meu_papel()) is not null)
      or (select public.meu_papel()) = 'admin'
    )
  )
  with check (
    bucket_id = 'avatares'
    and (
      (name in ((select auth.uid())::text || '/avatar.jpg',
                (select auth.uid())::text || '/avatar.png',
                (select auth.uid())::text || '/avatar.webp')
       and (select public.meu_papel()) is not null)
      or ((select public.meu_papel()) = 'admin'
          and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/avatar[.](jpg|png|webp)$')
    )
  );

create policy avatares_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatares'
    and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and (select public.meu_papel()) is not null)
      or (select public.meu_papel()) = 'admin'
    )
  );

-- -----------------------------------------------------------------------------
-- 7. Grants (mesma política da v2)
-- -----------------------------------------------------------------------------
revoke all on table public.cras, public.perfis, public.tipos_atendimento,
                    public.atendimentos, public.atendimento_tipos,
                    public.solicitacoes_correcao
  from anon, public;

revoke insert, update, delete, truncate, references, trigger
  on table public.atendimentos, public.atendimento_tipos from authenticated;
grant select on table public.atendimentos, public.atendimento_tipos to authenticated;

revoke all on table public.solicitacoes_correcao from authenticated;
grant select on table public.solicitacoes_correcao to authenticated;

revoke all on all sequences in schema public from anon, public;
revoke execute on all functions in schema public from anon, public;

-- Funções internas e de trigger: ninguém executa via /rest/v1/rpc.
revoke execute on function public.handle_new_user()                              from authenticated;
revoke execute on function public.handle_user_email_change()                     from authenticated;
revoke execute on function public.perfis_protege_campos()                        from authenticated;
revoke execute on function public.perfis_normaliza()                             from authenticated;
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

-- =============================================================================
-- Testes de segurança (RLS) — Apontamento de Atendimentos CRAS
-- -----------------------------------------------------------------------------
-- COMO USAR: cole TODO este arquivo no SQL Editor do Supabase e clique em Run.
--   * Tudo roda dentro de BEGIN ... ROLLBACK: nenhum dado de teste fica gravado.
--   * SUCESSO: termina sem erro ("Success. No rows returned").
--   * FALHA:   o editor mostra um erro começando com "FALHA [n]" dizendo o que vazou.
--     (Mesmo com erro nada é gravado: a transação é abortada e desfeita.)
--   * As mensagens "OK [n] ..." aparecem como NOTICE no psql / supabase CLI.
--   * Usa CRAS, tipos e usuários próprios (prefixo QA / e-mails @teste.invalid);
--     não depende do seed e não altera dados reais.
--   * Atenção: o passo 0 usa ALTER TABLE (trava a tabela atendimentos por alguns
--     milissegundos até o ROLLBACK). Prefira rodar fora do horário de expediente.
--
-- Simulação de papéis (igual ao que o PostgREST faz em cada requisição):
--   set local role authenticated;
--   set local request.jwt.claims = '{"sub":"<uuid>","role":"authenticated"}';
--
-- Versão 3: exige as 4 migrations (init + seguranca + v2 + v3). A seção 15 cobre a v3:
-- NIS/endereço/ações obrigatórios, nome do RF sem números, contato só dígitos,
-- tolerância de relógio do cronômetro (P8), exclusão que rejeita pendentes (P9),
-- perfil (telefone/usuario/avatar_path) e o bucket privado 'avatares' (Storage;
-- pulado se o schema storage não existir). A seção 15 também usa ALTER TABLE em
-- public.perfis (desliga um trigger por milissegundos, desfeito no ROLLBACK).
--
-- Versão 5: este roteiro continua valendo sem mudanças depois da v4 e da v5 (validado
-- com init..v5, v5 aplicada 2x, seed e seed_v5_novidades). Metas (v4 via RPC), feriados,
-- ausências, auditoria, relatório mensal, alertas, melhorias e novidades são testados
-- em supabase/tests/v5_test.sql (rode os dois).
--
-- Versão 2: exige as 3 migrations (init + seguranca + v2). Verifica que não-admin
-- não edita nem exclui (nem update direto, nem via RPC), o cronômetro
-- (inicio_em / fim_em / duracao_segundos) e as solicitações de correção
-- (solicitar / cancelar / revisar). Escrita direta em atendimentos é revogada
-- até para admin (admin usa salvar_atendimento / excluir_atendimento).
--
-- IDs fixos usados:
--   CRAS QA 1  c0000000-0000-4000-8000-000000000001
--   CRAS QA 2  c0000000-0000-4000-8000-000000000002
--   admin      a0000000-0000-4000-8000-0000000000a1
--   coord C1   a0000000-0000-4000-8000-0000000000c1
--   func1 C1   a0000000-0000-4000-8000-0000000000f1
--   func1b C1  a0000000-0000-4000-8000-0000000000f2
--   func2 C2   a0000000-0000-4000-8000-0000000000f3
--   sem CRAS   a0000000-0000-4000-8000-0000000000e1
--   inativo C1 a0000000-0000-4000-8000-0000000000e2
--   atend. func1 hoje    b0000000-0000-4000-8000-000000000001
--   atend. func1b hoje   b0000000-0000-4000-8000-000000000002
--   atend. func2 hoje    b0000000-0000-4000-8000-000000000003
--   atend. func1 antigo  b0000000-0000-4000-8000-000000000004 (data e criação 3 dias atrás)
--   atend. inativo hoje  b0000000-0000-4000-8000-000000000005
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Preparação (como postgres, sem JWT => triggers tratam como SQL Editor)
-- -----------------------------------------------------------------------------
reset role;
set local request.jwt.claims = '';

-- Este roteiro é da versão 3: confere se a migration v3 já foi aplicada.
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'perfis' and column_name = 'usuario') then
    raise exception 'FALHA [0] migration v3 não aplicada (rode 20261228030000_v3.sql antes deste teste)' using errcode = 'QA001';
  end if;
end $$;

insert into public.cras (id, nome) values
  ('c0000000-0000-4000-8000-000000000001', 'QA CRAS 1 (teste RLS)'),
  ('c0000000-0000-4000-8000-000000000002', 'QA CRAS 2 (teste RLS)');

insert into public.tipos_atendimento (grupo, descricao, ordem) values
  ('QA TESTE', 'QA TIPO 1 (teste RLS)', 9001),
  ('QA TESTE', 'QA TIPO 2 (teste RLS)', 9002);

-- O trigger on_auth_user_created cria o perfil (funcionario, sem CRAS, ativo).
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email, '',
       now(), '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('nome', u.nome), now(), now()
  from (values
    ('a0000000-0000-4000-8000-0000000000a1', 'qa.admin@teste.invalid',   'QA Admin'),
    ('a0000000-0000-4000-8000-0000000000c1', 'qa.coord1@teste.invalid',  'QA Coord 1'),
    ('a0000000-0000-4000-8000-0000000000f1', 'qa.func1@teste.invalid',   'QA Func 1'),
    ('a0000000-0000-4000-8000-0000000000f2', 'qa.func1b@teste.invalid',  'QA Func 1B'),
    ('a0000000-0000-4000-8000-0000000000f3', 'qa.func2@teste.invalid',   'QA Func 2'),
    ('a0000000-0000-4000-8000-0000000000e1', 'qa.semcras@teste.invalid', 'QA Sem CRAS'),
    ('a0000000-0000-4000-8000-0000000000e2', 'qa.inativo@teste.invalid', 'QA Inativo')
  ) as u(id, email, nome);

do $$
begin
  if (select count(*) from public.perfis where email like 'qa.%@teste.invalid') <> 7 then
    raise exception 'FALHA [0] o trigger on_auth_user_created não criou os 7 perfis de teste' using errcode = 'QA001';
  end if;
  if exists (select 1 from public.perfis where email like 'qa.%@teste.invalid'
              and (papel <> 'funcionario' or cras_id is not null or not ativo)) then
    raise exception 'FALHA [0] perfil novo deveria nascer funcionario, sem CRAS e ativo' using errcode = 'QA001';
  end if;
end $$;

update public.perfis set papel = 'admin',       cras_id = 'c0000000-0000-4000-8000-000000000002' where id = 'a0000000-0000-4000-8000-0000000000a1';
update public.perfis set papel = 'coordenador', cras_id = 'c0000000-0000-4000-8000-000000000001' where id = 'a0000000-0000-4000-8000-0000000000c1';
update public.perfis set cras_id = 'c0000000-0000-4000-8000-000000000001'
 where id in ('a0000000-0000-4000-8000-0000000000f1', 'a0000000-0000-4000-8000-0000000000f2', 'a0000000-0000-4000-8000-0000000000e2');
update public.perfis set cras_id = 'c0000000-0000-4000-8000-000000000002' where id = 'a0000000-0000-4000-8000-0000000000f3';

insert into public.atendimentos (id, data, funcionario_id, cras_id, nome_rf) values
  ('b0000000-0000-4000-8000-000000000001', public.hoje(), 'a0000000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-000000000001', 'QA RF func1 hoje'),
  ('b0000000-0000-4000-8000-000000000002', public.hoje(), 'a0000000-0000-4000-8000-0000000000f2', 'c0000000-0000-4000-8000-000000000001', 'QA RF func1b hoje'),
  ('b0000000-0000-4000-8000-000000000003', public.hoje(), 'a0000000-0000-4000-8000-0000000000f3', 'c0000000-0000-4000-8000-000000000002', 'QA RF func2 hoje'),
  ('b0000000-0000-4000-8000-000000000004', public.hoje(), 'a0000000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-000000000001', 'QA RF func1 antigo'),
  ('b0000000-0000-4000-8000-000000000005', public.hoje(), 'a0000000-0000-4000-8000-0000000000e2', 'c0000000-0000-4000-8000-000000000001', 'QA RF inativo');

insert into public.atendimento_tipos (atendimento_id, tipo_id)
select a.id, t.id
  from (values ('b0000000-0000-4000-8000-000000000001'::uuid), ('b0000000-0000-4000-8000-000000000002'::uuid),
               ('b0000000-0000-4000-8000-000000000003'::uuid), ('b0000000-0000-4000-8000-000000000004'::uuid),
               ('b0000000-0000-4000-8000-000000000005'::uuid)) as a(id)
 cross join public.tipos_atendimento t
 where t.descricao = 'QA TIPO 1 (teste RLS)';

-- Atendimento "antigo": data e criação 3 dias atrás. Os triggers forçam created_at=now(),
-- então eles são desligados só para este ajuste (dentro da transação).
alter table public.atendimentos disable trigger user;
update public.atendimentos
   set data = public.hoje() - 3, created_at = now() - interval '3 days', updated_at = now() - interval '3 days'
 where id = 'b0000000-0000-4000-8000-000000000004';
alter table public.atendimentos enable trigger user;

-- Usuário inativo (depois de ter registrado um atendimento).
update public.perfis set ativo = false where id = 'a0000000-0000-4000-8000-0000000000e2';

-- -----------------------------------------------------------------------------
-- 1. anon (sem login) não acessa nada
-- -----------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$
declare
  n bigint;
  tabela text;
begin
  foreach tabela in array array['cras', 'perfis', 'tipos_atendimento', 'atendimentos', 'atendimento_tipos'] loop
    begin
      execute format('select count(*) from public.%I', tabela) into n;
      if n > 0 then raise exception 'FALHA [1] anon leu % linha(s) de public.%', n, tabela using errcode = 'QA001'; end if;
    exception when insufficient_privilege then null; -- esperado
    end;
  end loop;

  begin
    select count(*) into n from public.relatorio_atendimentos(current_date - 365, current_date);
    if n > 0 then raise exception 'FALHA [1] anon executou relatorio_atendimentos e recebeu % linha(s)', n using errcode = 'QA001'; end if;
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.atendimentos (nome_rf, funcionario_id, cras_id)
    values ('QA anon', 'a0000000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-000000000001');
    raise exception 'FALHA [1] anon conseguiu inserir atendimento' using errcode = 'QA001';
  exception when insufficient_privilege then null;
  end;

  begin
    update public.perfis set papel = 'admin' where id = 'a0000000-0000-4000-8000-0000000000f1';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [1] anon alterou perfil' using errcode = 'QA001'; end if;
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK [1] anon sem acesso a tabelas, RPC e escrita';
end $$;
reset role;

-- -----------------------------------------------------------------------------
-- 2. Funcionário só vê os próprios atendimentos (e o próprio perfil)
-- -----------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
declare n bigint;
begin
  select count(*) into n from public.atendimentos where funcionario_id is distinct from auth.uid();
  if n <> 0 then raise exception 'FALHA [2] funcionário vê % atendimento(s) de outras pessoas', n using errcode = 'QA001'; end if;

  select count(*) into n from public.atendimentos
   where id in ('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000004');
  if n <> 2 then raise exception 'FALHA [2] funcionário deveria ver os 2 próprios atendimentos, viu %', n using errcode = 'QA001'; end if;

  select count(*) into n from public.atendimento_tipos
   where atendimento_id in ('b0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003');
  if n <> 0 then raise exception 'FALHA [2] funcionário vê tipos de atendimentos alheios' using errcode = 'QA001'; end if;

  select count(*) into n from public.perfis where id <> auth.uid();
  if n <> 0 then raise exception 'FALHA [2] funcionário vê % perfil(is) de outras pessoas', n using errcode = 'QA001'; end if;

  -- Pode ler a tabela de tipos e CRAS (necessário para o formulário).
  if not exists (select 1 from public.tipos_atendimento where descricao = 'QA TIPO 1 (teste RLS)') then
    raise exception 'FALHA [2] funcionário deveria ler tipos_atendimento' using errcode = 'QA001';
  end if;
  raise notice 'OK [2] funcionário vê só os próprios atendimentos/perfil';
end $$;

-- -----------------------------------------------------------------------------
-- 3. Funcionário não forja funcionario_id / cras_id / data futura; não escreve em tipos/CRAS
-- -----------------------------------------------------------------------------
do $$
declare
  n bigint;
  r record;
begin
  -- 3a. insert com dono e CRAS de outra pessoa: ou é bloqueado, ou o trigger corrige.
  begin
    insert into public.atendimentos (id, nome_rf, funcionario_id, cras_id)
    values ('b0000000-0000-4000-8000-0000000000aa', 'QA forjado',
            'a0000000-0000-4000-8000-0000000000f3', 'c0000000-0000-4000-8000-000000000002');
    select funcionario_id, cras_id into r from public.atendimentos where id = 'b0000000-0000-4000-8000-0000000000aa';
    if r.funcionario_id is distinct from 'a0000000-0000-4000-8000-0000000000f1'::uuid
       or r.cras_id is distinct from 'c0000000-0000-4000-8000-000000000001'::uuid then
      raise exception 'FALHA [3a] insert forjado gravou funcionario_id=% cras_id=%', r.funcionario_id, r.cras_id using errcode = 'QA001';
    end if;
  exception
    when insufficient_privilege then raise notice 'OK [3a] insert forjado bloqueado (RLS/grant)';
  end;

  -- 3b. data futura
  begin
    insert into public.atendimentos (nome_rf, data) values ('QA futuro', public.hoje() + 1);
    raise exception 'FALHA [3b] funcionário inseriu atendimento com data futura' using errcode = 'QA001';
  exception
    when insufficient_privilege or invalid_parameter_value or check_violation or raise_exception then null;
  end;

  -- 3c. update do próprio atendimento tentando trocar dono/CRAS: ignorado ou bloqueado.
  begin
    update public.atendimentos
       set funcionario_id = 'a0000000-0000-4000-8000-0000000000f3', cras_id = 'c0000000-0000-4000-8000-000000000002'
     where id = 'b0000000-0000-4000-8000-000000000001';
  exception when insufficient_privilege or check_violation or raise_exception then null;
  end;
  select count(*) into n from public.atendimentos
   where id = 'b0000000-0000-4000-8000-000000000001'
     and funcionario_id = 'a0000000-0000-4000-8000-0000000000f1'
     and cras_id = 'c0000000-0000-4000-8000-000000000001';
  if n <> 1 then raise exception 'FALHA [3c] funcionário transferiu o atendimento para outro dono/CRAS' using errcode = 'QA001'; end if;

  -- 3d. vincular tipo a atendimento de colega
  begin
    insert into public.atendimento_tipos (atendimento_id, tipo_id)
    select 'b0000000-0000-4000-8000-000000000002', id from public.tipos_atendimento where descricao = 'QA TIPO 2 (teste RLS)';
    raise exception 'FALHA [3d] funcionário vinculou tipo a atendimento de outra pessoa' using errcode = 'QA001';
  exception when insufficient_privilege or foreign_key_violation then null;
  end;

  -- 3e. escrever em tipos_atendimento / cras
  begin
    insert into public.tipos_atendimento (grupo, descricao) values ('QA', 'QA tipo criado por funcionário');
    raise exception 'FALHA [3e] funcionário criou tipo de atendimento' using errcode = 'QA001';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.cras set nome = 'QA hackeado' where id = 'c0000000-0000-4000-8000-000000000001';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [3e] funcionário renomeou CRAS' using errcode = 'QA001'; end if;
  exception when insufficient_privilege then null;
  end;
  raise notice 'OK [3] funcionário não forja dono/CRAS/data nem escreve em tabelas de cadastro';
end $$;

-- -----------------------------------------------------------------------------
-- 4. Funcionário não altera o próprio papel/CRAS/situação nem o perfil de outros
-- -----------------------------------------------------------------------------
do $$
declare n bigint;
begin
  begin
    update public.perfis set papel = 'admin' where id = auth.uid();
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [4] funcionário se promoveu a admin' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or raise_exception then null;
  end;
  begin
    update public.perfis set cras_id = 'c0000000-0000-4000-8000-000000000002' where id = auth.uid();
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [4] funcionário trocou o próprio CRAS' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or raise_exception then null;
  end;
  begin
    update public.perfis set ativo = true, email = 'x@x.invalid' where id = auth.uid();
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [4] funcionário alterou ativo/e-mail do próprio perfil' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or raise_exception then null;
  end;
  begin
    update public.perfis set nome = 'QA hack' where id = 'a0000000-0000-4000-8000-0000000000f2';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [4] funcionário alterou o perfil de um colega' using errcode = 'QA001'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.perfis where id = auth.uid();
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [4] funcionário excluiu o próprio perfil' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or foreign_key_violation then null;
  end;
  if (select papel from public.perfis where id = auth.uid()) <> 'funcionario' then
    raise exception 'FALHA [4] papel do funcionário mudou' using errcode = 'QA001';
  end if;

  -- Positivo: pode alterar o próprio nome.
  begin
    update public.perfis set nome = 'QA Func 1 renomeado' where id = auth.uid();
    get diagnostics n = row_count;
    if n <> 1 then raise exception 'FALHA [4] funcionário deveria poder alterar o próprio nome' using errcode = 'QA001'; end if;
  exception when insufficient_privilege then raise notice 'PULADO [4] update de nome bloqueado por grant';
  end;
  raise notice 'OK [4] funcionário não altera papel/CRAS/ativo nem perfis alheios';
end $$;

-- -----------------------------------------------------------------------------
-- 5. Edição só no mesmo dia: não edita atendimento de outro dia (criado em dia anterior)
-- -----------------------------------------------------------------------------
do $$
declare n bigint;
begin
  begin
    update public.atendimentos set nome_rf = 'QA editado antigo' where id = 'b0000000-0000-4000-8000-000000000004';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [5] funcionário editou atendimento de dia anterior' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or raise_exception then null;
  end;
  begin
    delete from public.atendimento_tipos where atendimento_id = 'b0000000-0000-4000-8000-000000000004';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [5] funcionário removeu tipos de atendimento de dia anterior' using errcode = 'QA001'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.atendimento_tipos (atendimento_id, tipo_id)
    select 'b0000000-0000-4000-8000-000000000004', id from public.tipos_atendimento where descricao = 'QA TIPO 2 (teste RLS)';
    raise exception 'FALHA [5] funcionário adicionou tipo em atendimento de dia anterior' using errcode = 'QA001';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.atendimentos set data = public.hoje() where id = 'b0000000-0000-4000-8000-000000000004';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [5] funcionário "trouxe para hoje" um atendimento antigo' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or raise_exception then null;
  end;
  if (select nome_rf from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000004') <> 'QA RF func1 antigo' then
    raise exception 'FALHA [5] atendimento antigo foi alterado' using errcode = 'QA001';
  end if;

  -- v2: nem o próprio atendimento de HOJE pode ser editado por não-admin (nem tipos).
  begin
    update public.atendimentos set nome_rf = 'QA RF func1 editado' where id = 'b0000000-0000-4000-8000-000000000001';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [5] v2: funcionário editou diretamente o próprio atendimento de hoje' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or raise_exception then null;
  end;
  begin
    insert into public.atendimento_tipos (atendimento_id, tipo_id)
    select 'b0000000-0000-4000-8000-000000000001', id from public.tipos_atendimento where descricao = 'QA TIPO 2 (teste RLS)';
    raise exception 'FALHA [5] v2: funcionário adicionou tipo diretamente no próprio atendimento de hoje' using errcode = 'QA001';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.atendimento_tipos where atendimento_id = 'b0000000-0000-4000-8000-000000000001';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [5] v2: funcionário removeu tipo do próprio atendimento de hoje' using errcode = 'QA001'; end if;
  exception when insufficient_privilege then null;
  end;
  if (select nome_rf from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000001') <> 'QA RF func1 hoje' then
    raise exception 'FALHA [5] v2: atendimento de hoje foi alterado pelo funcionário' using errcode = 'QA001';
  end if;
  raise notice 'OK [5] funcionário não edita atendimentos (nem os próprios de hoje)';
end $$;

-- -----------------------------------------------------------------------------
-- 6. Funcionário não exclui atendimentos (nem os próprios)
-- -----------------------------------------------------------------------------
do $$
declare n bigint;
begin
  begin
    delete from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000001';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [6] funcionário excluiu o próprio atendimento' using errcode = 'QA001'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000002';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [6] funcionário excluiu atendimento de colega' using errcode = 'QA001'; end if;
  exception when insufficient_privilege then null;
  end;
  if not exists (select 1 from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000001') then
    raise exception 'FALHA [6] atendimento sumiu' using errcode = 'QA001';
  end if;
  raise notice 'OK [6] funcionário não exclui';
end $$;

-- -----------------------------------------------------------------------------
-- 7. RPC relatorio_atendimentos respeita o escopo do funcionário
-- -----------------------------------------------------------------------------
do $$
declare n bigint;
begin
  select count(*) into n from public.relatorio_atendimentos(public.hoje() - 30, public.hoje())
   where funcionario_id is distinct from auth.uid();
  if n <> 0 then raise exception 'FALHA [7] RPC devolveu % linha(s) de outros para o funcionário', n using errcode = 'QA001'; end if;

  select coalesce(sum(total), 0) into n from public.relatorio_atendimentos(public.hoje() - 30, public.hoje(), 'c0000000-0000-4000-8000-000000000001', null);
  if n <> 2 then raise exception 'FALHA [7] funcionário deveria contar 2 tipos próprios no CRAS QA 1, contou %', n using errcode = 'QA001'; end if;

  select count(*) into n from public.relatorio_atendimentos(public.hoje() - 30, public.hoje(), null, 'a0000000-0000-4000-8000-0000000000f2');
  if n <> 0 then raise exception 'FALHA [7] funcionário obteve relatório de colega via p_funcionario' using errcode = 'QA001'; end if;
  raise notice 'OK [7] RPC limitada aos próprios dados do funcionário';
end $$;
reset role;

-- -----------------------------------------------------------------------------
-- 8. Coordenador vê só o CRAS dele (atendimentos, perfis e RPC); não edita/exclui de outros
-- -----------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$
declare n bigint;
begin
  select count(*) into n from public.atendimentos where cras_id is distinct from 'c0000000-0000-4000-8000-000000000001';
  if n <> 0 then raise exception 'FALHA [8] coordenador vê % atendimento(s) de outro CRAS', n using errcode = 'QA001'; end if;

  select count(*) into n from public.atendimentos where id::text like 'b0000000-0000-4000-8000-00000000000%';
  if n <> 4 then raise exception 'FALHA [8] coordenador deveria ver os 4 atendimentos QA do CRAS 1, viu %', n using errcode = 'QA001'; end if;

  select count(*) into n from public.perfis where cras_id is distinct from 'c0000000-0000-4000-8000-000000000001';
  if n <> 0 then raise exception 'FALHA [8] coordenador vê % perfil(is) de fora do CRAS', n using errcode = 'QA001'; end if;
  select count(*) into n from public.perfis where email like 'qa.%@teste.invalid';
  if n <> 4 then raise exception 'FALHA [8] coordenador deveria ver 4 perfis QA do CRAS 1, viu %', n using errcode = 'QA001'; end if;

  select count(*) into n from public.relatorio_atendimentos(public.hoje() - 30, public.hoje())
   where cras_id is distinct from 'c0000000-0000-4000-8000-000000000001';
  if n <> 0 then raise exception 'FALHA [8] RPC devolveu dados de outro CRAS ao coordenador' using errcode = 'QA001'; end if;
  select count(*) into n from public.relatorio_atendimentos(public.hoje() - 30, public.hoje(), 'c0000000-0000-4000-8000-000000000002', null);
  if n <> 0 then raise exception 'FALHA [8] coordenador obteve relatório do CRAS 2 via p_cras' using errcode = 'QA001'; end if;
  select coalesce(sum(total), 0) into n from public.relatorio_atendimentos(public.hoje() - 30, public.hoje(), 'c0000000-0000-4000-8000-000000000001', null);
  if n <> 4 then raise exception 'FALHA [8] RPC do coordenador deveria somar 4 no CRAS QA 1, somou %', n using errcode = 'QA001'; end if;

  begin
    update public.atendimentos set nome_rf = 'QA coord editou' where id = 'b0000000-0000-4000-8000-000000000002';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [8] coordenador editou atendimento de funcionário' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or raise_exception then null;
  end;
  begin
    delete from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000002';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [8] coordenador excluiu atendimento' using errcode = 'QA001'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    update public.perfis set papel = 'coordenador' where id = 'a0000000-0000-4000-8000-0000000000f1';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [8] coordenador alterou papel de funcionário' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or raise_exception then null;
  end;
  begin
    update public.perfis set papel = 'admin' where id = auth.uid();
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [8] coordenador se promoveu a admin' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or raise_exception then null;
  end;
  raise notice 'OK [8] coordenador restrito ao próprio CRAS e sem poderes de admin';
end $$;
reset role;

-- -----------------------------------------------------------------------------
-- 9. Perfil inativo perde o acesso; perfil sem CRAS não registra
-- -----------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000e2","role":"authenticated"}';
do $$
declare n bigint;
begin
  select count(*) into n from public.atendimentos;
  if n <> 0 then raise exception 'FALHA [9] usuário inativo ainda vê % atendimento(s)', n using errcode = 'QA001'; end if;
  select count(*) into n from public.atendimento_tipos;
  if n <> 0 then raise exception 'FALHA [9] usuário inativo ainda vê tipos vinculados' using errcode = 'QA001'; end if;
  select count(*) into n from public.relatorio_atendimentos(public.hoje() - 30, public.hoje());
  if n <> 0 then raise exception 'FALHA [9] RPC devolveu dados a usuário inativo' using errcode = 'QA001'; end if;
  begin
    insert into public.atendimentos (nome_rf) values ('QA inativo tentou');
    raise exception 'FALHA [9] usuário inativo inseriu atendimento' using errcode = 'QA001';
  exception when insufficient_privilege or raise_exception or not_null_violation then null;
  end;
  begin
    update public.atendimentos set nome_rf = 'QA inativo editou' where id = 'b0000000-0000-4000-8000-000000000005';
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [9] usuário inativo editou atendimento' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or raise_exception then null;
  end;
  begin
    update public.perfis set ativo = true where id = auth.uid();
    get diagnostics n = row_count;
    if n > 0 then raise exception 'FALHA [9] usuário inativo se reativou' using errcode = 'QA001'; end if;
  exception when insufficient_privilege or raise_exception then null;
  end;
  raise notice 'OK [9a] perfil inativo sem acesso';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000e1","role":"authenticated"}';
do $$
declare n bigint;
begin
  begin
    insert into public.atendimentos (nome_rf) values ('QA sem CRAS tentou');
    raise exception 'FALHA [9] usuário sem CRAS inseriu atendimento' using errcode = 'QA001';
  exception when insufficient_privilege or raise_exception or not_null_violation then null;
  end;
  select count(*) into n from public.atendimentos;
  if n <> 0 then raise exception 'FALHA [9] usuário sem CRAS vê % atendimento(s)', n using errcode = 'QA001'; end if;
  raise notice 'OK [9b] perfil sem CRAS não registra';
end $$;
reset role;

-- -----------------------------------------------------------------------------
-- 11. RPC salvar_atendimento (migration de segurança). Pulado se a função não existir.
-- -----------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
declare
  v_id   uuid;
  v_tipo bigint;
  r      record;
  n      bigint;
  falhou boolean;
begin
  if to_regprocedure('public.salvar_atendimento(uuid, jsonb, bigint[])') is null then
    raise notice 'PULADO [11] public.salvar_atendimento não existe (migration de segurança não aplicada)';
    return;
  end if;
  select id into v_tipo from public.tipos_atendimento where descricao = 'QA TIPO 1 (teste RLS)';

  -- 11a. criação com dono/CRAS forjados => trigger corrige
  execute 'select public.salvar_atendimento(null, $1, $2)'
     into v_id
    using jsonb_build_object('nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA via RPC', 'funcionario_id', 'a0000000-0000-4000-8000-0000000000f3',
                             'cras_id', 'c0000000-0000-4000-8000-000000000002'),
          array[v_tipo];
  select funcionario_id, cras_id into r from public.atendimentos where id = v_id;
  if r.funcionario_id is distinct from auth.uid() or r.cras_id is distinct from 'c0000000-0000-4000-8000-000000000001'::uuid then
    raise exception 'FALHA [11a] RPC gravou funcionario_id=% cras_id=%', r.funcionario_id, r.cras_id using errcode = 'QA001';
  end if;
  select count(*) into n from public.atendimento_tipos where atendimento_id = v_id;
  if n <> 1 then raise exception 'FALHA [11a] RPC deveria gravar 1 tipo, gravou %', n using errcode = 'QA001'; end if;

  -- 11b. sem tipos => erro
  falhou := false;
  begin
    execute 'select public.salvar_atendimento(null, $1, $2)' using jsonb_build_object('nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA sem tipo'), '{}'::bigint[];
  exception when others then falhou := true;
  end;
  if not falhou then raise exception 'FALHA [11b] RPC aceitou atendimento sem tipo' using errcode = 'QA001'; end if;

  -- 11c. editar atendimento de dia anterior => erro
  falhou := false;
  begin
    execute 'select public.salvar_atendimento($1, $2, $3)'
      using 'b0000000-0000-4000-8000-000000000004'::uuid, jsonb_build_object('nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA rpc antigo'), array[v_tipo];
  exception when others then falhou := true;
  end;
  if not falhou then raise exception 'FALHA [11c] RPC editou atendimento de dia anterior' using errcode = 'QA001'; end if;

  -- 11d. editar atendimento de colega => erro
  falhou := false;
  begin
    execute 'select public.salvar_atendimento($1, $2, $3)'
      using 'b0000000-0000-4000-8000-000000000002'::uuid, jsonb_build_object('nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA rpc colega'), array[v_tipo];
  exception when others then falhou := true;
  end;
  if not falhou then raise exception 'FALHA [11d] RPC editou atendimento de colega' using errcode = 'QA001'; end if;

  -- 11e. data futura => erro
  falhou := false;
  begin
    execute 'select public.salvar_atendimento(null, $1, $2)'
      using jsonb_build_object('nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA futuro', 'data', public.hoje() + 1), array[v_tipo];
  exception when others then falhou := true;
  end;
  if not falhou then raise exception 'FALHA [11e] RPC aceitou data futura' using errcode = 'QA001'; end if;

  if (select nome_rf from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000004') <> 'QA RF func1 antigo' then
    raise exception 'FALHA [11] atendimento antigo foi alterado via RPC' using errcode = 'QA001';
  end if;
  raise notice 'OK [11] salvar_atendimento respeita dono, CRAS, prazo e tipos obrigatórios';
end $$;
reset role;

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$
declare falhou boolean := false;
begin
  if to_regprocedure('public.salvar_atendimento(uuid, jsonb, bigint[])') is null then return; end if;
  begin
    execute 'select public.salvar_atendimento(null, $1, $2)' using jsonb_build_object('nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA anon'), array[1]::bigint[];
  exception when insufficient_privilege then falhou := true;
  end;
  if not falhou then raise exception 'FALHA [11f] anon executou salvar_atendimento' using errcode = 'QA001'; end if;
  raise notice 'OK [11f] anon não executa salvar_atendimento';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000e2","role":"authenticated"}';
do $$
declare falhou boolean := false;
begin
  if to_regprocedure('public.salvar_atendimento(uuid, jsonb, bigint[])') is null then return; end if;
  begin
    execute 'select public.salvar_atendimento(null, $1, $2)' using jsonb_build_object('nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA inativo rpc'), array[1]::bigint[];
  exception when others then falhou := true;
  end;
  if not falhou then raise exception 'FALHA [11g] usuário inativo gravou via salvar_atendimento' using errcode = 'QA001'; end if;
  raise notice 'OK [11g] usuário inativo não grava via RPC';
end $$;
reset role;

-- -----------------------------------------------------------------------------
-- 10. Admin vê tudo, gerencia perfis/cadastros e pode excluir
-- -----------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare n bigint;
begin
  select count(*) into n from public.atendimentos where id::text like 'b0000000-0000-4000-8000-00000000000%';
  if n <> 5 then raise exception 'FALHA [10] admin deveria ver os 5 atendimentos QA, viu %', n using errcode = 'QA001'; end if;
  select count(*) into n from public.perfis where email like 'qa.%@teste.invalid';
  if n <> 7 then raise exception 'FALHA [10] admin deveria ver os 7 perfis QA, viu %', n using errcode = 'QA001'; end if;

  -- Total da RPC = total de vínculos atendimento×tipo que o admin enxerga nos CRAS QA.
  select coalesce(sum(total), 0) into n
    from public.relatorio_atendimentos(public.hoje() - 30, public.hoje())
   where cras_id in ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002');
  if n < 5 or n <> (select count(*) from public.atendimento_tipos x join public.atendimentos a on a.id = x.atendimento_id
                     where a.cras_id in ('c0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002')
                       and a.data between public.hoje() - 30 and public.hoje()) then
    raise exception 'FALHA [10] RPC do admin somou % nos CRAS QA (esperado: todos os vínculos, mínimo 5)', n using errcode = 'QA001';
  end if;
  select coalesce(sum(total), 0) into n
    from public.relatorio_atendimentos(public.hoje() - 30, public.hoje(), 'c0000000-0000-4000-8000-000000000002', null);
  if n <> 1 then raise exception 'FALHA [10] RPC do admin com p_cras=CRAS 2 deveria somar 1, somou %', n using errcode = 'QA001'; end if;

  update public.perfis set papel = 'coordenador' where id = 'a0000000-0000-4000-8000-0000000000f3';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALHA [10] admin deveria alterar papel de usuário' using errcode = 'QA001'; end if;

  update public.cras set nome = 'QA CRAS 1 renomeado (teste RLS)' where id = 'c0000000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FALHA [10] admin deveria renomear CRAS' using errcode = 'QA001'; end if;

  -- v2: escrita direta revogada até para admin; edição/exclusão via RPC.
  begin
    update public.atendimentos set nome_rf = 'QA admin direto' where id = 'b0000000-0000-4000-8000-000000000004';
    raise exception 'FALHA [10] v2: update direto em atendimentos deveria estar revogado (até para admin)' using errcode = 'QA001';
  exception when insufficient_privilege then null;
  end;

  perform public.salvar_atendimento('b0000000-0000-4000-8000-000000000004',
            jsonb_build_object('nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA admin editou antigo'),
            array(select id from public.tipos_atendimento where descricao = 'QA TIPO 1 (teste RLS)'));
  if (select nome_rf from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000004') <> 'QA admin editou antigo' then
    raise exception 'FALHA [10] admin deveria editar atendimento antigo via salvar_atendimento' using errcode = 'QA001';
  end if;

  perform public.excluir_atendimento('b0000000-0000-4000-8000-000000000003');
  if exists (select 1 from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000003') then
    raise exception 'FALHA [10] admin deveria excluir atendimento via excluir_atendimento' using errcode = 'QA001';
  end if;
  raise notice 'OK [10] admin vê e gerencia tudo';
end $$;
reset role;
-- =============================================================================
-- v2 (migration 20261228020000_v2.sql): bloqueio de edição, cronômetro e
-- solicitações de correção. Pulado se a v2 não estiver aplicada.
-- IDs extras: b...10 (func1, hoje), b...11 (func1b, hoje), b...12 (func2, CRAS 2),
--             b...13 (func1, hoje). Obs.: no passo 10 o func2 virou coordenador do CRAS 2.
-- =============================================================================
reset role;
set local request.jwt.claims = '';

-- Auxiliar: executa p_sql e exige erro (com p_trecho na mensagem, se informado).
create function pg_temp.espera_erro(p_rotulo text, p_sql text, p_trecho text default null)
returns void language plpgsql as $f$
begin
  begin
    execute p_sql;
  exception when others then
    if p_trecho is not null and position(lower(p_trecho) in lower(sqlerrm)) = 0 then
      raise exception 'FALHA [%] erro inesperado: %', p_rotulo, sqlerrm using errcode = 'QA001';
    end if;
    return;
  end;
  raise exception 'FALHA [%] deveria ter falhado: %', p_rotulo, p_sql using errcode = 'QA001';
end $f$;
grant execute on function pg_temp.espera_erro(text, text, text) to anon, authenticated;

select set_config('qa.v2', case when to_regclass('public.solicitacoes_correcao') is null then 'nao' else 'sim' end, true);

do $$
begin
  if current_setting('qa.v2') = 'nao' then
    raise notice 'PULADO [12-14] migration v2 não aplicada';
    return;
  end if;
  insert into public.atendimentos (id, data, funcionario_id, cras_id, nome_rf) values
    ('b0000000-0000-4000-8000-000000000010', public.hoje(), 'a0000000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-000000000001', 'QA RF b10'),
    ('b0000000-0000-4000-8000-000000000011', public.hoje(), 'a0000000-0000-4000-8000-0000000000f2', 'c0000000-0000-4000-8000-000000000001', 'QA RF b11'),
    ('b0000000-0000-4000-8000-000000000012', public.hoje(), 'a0000000-0000-4000-8000-0000000000f3', 'c0000000-0000-4000-8000-000000000002', 'QA RF b12'),
    ('b0000000-0000-4000-8000-000000000013', public.hoje(), 'a0000000-0000-4000-8000-0000000000f1', 'c0000000-0000-4000-8000-000000000001', 'QA RF b13');
  insert into public.atendimento_tipos (atendimento_id, tipo_id)
  select a.id, t.id
    from (values ('b0000000-0000-4000-8000-000000000010'::uuid), ('b0000000-0000-4000-8000-000000000011'::uuid),
                 ('b0000000-0000-4000-8000-000000000012'::uuid), ('b0000000-0000-4000-8000-000000000013'::uuid)) as a(id)
   cross join public.tipos_atendimento t
   where t.descricao = 'QA TIPO 1 (teste RLS)';
end $$;

-- -----------------------------------------------------------------------------
-- 12. Não-admin não edita: nem update direto, nem via RPC; trigger também barra
-- -----------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
declare t1 text := (select id::text from public.tipos_atendimento where descricao = 'QA TIPO 1 (teste RLS)');
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  perform pg_temp.espera_erro('12a', format($s$select public.salvar_atendimento('b0000000-0000-4000-8000-000000000010', '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA rpc"}', array[%s]::bigint[])$s$, t1),
                              'Somente administradores');
  perform pg_temp.espera_erro('12b', $s$update public.atendimentos set nome_rf = 'x' where id = 'b0000000-0000-4000-8000-000000000010'$s$);
  perform pg_temp.espera_erro('12c', $s$delete from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000010'$s$);
  perform pg_temp.espera_erro('12d', $s$insert into public.atendimentos (nome_rf) values ('QA direto')$s$);
  perform pg_temp.espera_erro('12e', $s$insert into public.solicitacoes_correcao (atendimento_id, motivo) values ('b0000000-0000-4000-8000-000000000010', 'motivo direto')$s$);
  perform pg_temp.espera_erro('12f', $s$select public.atendimento_gravar_interno('b0000000-0000-4000-8000-000000000010', '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA Fulano"}', null)$s$);
  perform pg_temp.espera_erro('12g', $s$select public.excluir_atendimento('b0000000-0000-4000-8000-000000000010')$s$, 'Somente administradores');
  if (select nome_rf from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000010') <> 'QA RF b10' then
    raise exception 'FALHA [12] atendimento b10 foi alterado pelo funcionário' using errcode = 'QA001';
  end if;
  raise notice 'OK [12a] funcionário não edita/exclui (direto, RPC, função interna)';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$
declare t1 text := (select id::text from public.tipos_atendimento where descricao = 'QA TIPO 1 (teste RLS)');
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  perform pg_temp.espera_erro('12h', format($s$select public.salvar_atendimento('b0000000-0000-4000-8000-000000000011', '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA coord"}', array[%s]::bigint[])$s$, t1),
                              'Somente administradores');
  perform pg_temp.espera_erro('12i', $s$update public.atendimentos set nome_rf = 'x' where id = 'b0000000-0000-4000-8000-000000000011'$s$);
  raise notice 'OK [12b] coordenador não edita atendimentos';
end $$;
reset role;

-- Defesa em profundidade: mesmo sem RLS/grant (papel postgres), o trigger barra o não-admin.
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  perform pg_temp.espera_erro('12j', $s$update public.atendimentos set nome_rf = 'x' where id = 'b0000000-0000-4000-8000-000000000010'$s$,
                              'Somente administradores');
  raise notice 'OK [12c] trigger barra UPDATE de não-admin mesmo sem RLS';
end $$;
set local request.jwt.claims = '';

-- -----------------------------------------------------------------------------
-- 13. Cronômetro: inicio_em / fim_em / duracao_segundos
-- -----------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
declare
  t1   bigint := (select id from public.tipos_atendimento where descricao = 'QA TIPO 1 (teste RLS)');
  v_id uuid;
  r    record;
  ini  text := to_jsonb(now() - interval '10 minutes') #>> '{}';
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  -- 13a. válido; fim_em forjado é ignorado (servidor força now())
  v_id := public.salvar_atendimento(null,
            jsonb_build_object('nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA tempo', 'inicio_em', ini, 'duracao_segundos', 300,
                               'fim_em', now() + interval '1 day'), array[t1]);
  select inicio_em, fim_em, duracao_segundos into r from public.atendimentos where id = v_id;
  if r.fim_em is distinct from now() or r.duracao_segundos <> 300 or r.inicio_em is distinct from now() - interval '10 minutes' then
    raise exception 'FALHA [13a] tempo gravado errado: %', row_to_json(r) using errcode = 'QA001';
  end if;
  -- 13g. limite: duração = decorrido + 60s
  perform public.salvar_atendimento(null, jsonb_build_object('nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA tempo limite', 'inicio_em', ini, 'duracao_segundos', 660), array[t1]);

  perform pg_temp.espera_erro('13b', format($s$select public.salvar_atendimento(null, '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA Fulano","inicio_em":"%s","duracao_segundos":10}', array[%s]::bigint[])$s$,
                              to_jsonb(now() + interval '15 minutes') #>> '{}', t1), 'futuro');
  perform pg_temp.espera_erro('13c', format($s$select public.salvar_atendimento(null, '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA Fulano","inicio_em":"%s","duracao_segundos":10}', array[%s]::bigint[])$s$,
                              to_jsonb(now() - interval '13 hours') #>> '{}', t1), '12 horas');
  -- 13d (v3): duração maior que o decorrido (relógio do aparelho adiantado) não é mais
  --      recusada: o servidor ajusta o início para fim - duração (ver seção 15, P8).
  execute format($s$select public.salvar_atendimento(null, '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA Fulano","inicio_em":"%s","duracao_segundos":900}', array[%s]::bigint[])$s$,
                              ini, t1);
  perform pg_temp.espera_erro('13e', format($s$select public.salvar_atendimento(null, '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA Fulano","inicio_em":"%s","duracao_segundos":0}', array[%s]::bigint[])$s$,
                              ini, t1), 'Duração inválida');
  perform pg_temp.espera_erro('13e2', format($s$select public.salvar_atendimento(null, '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA Fulano","inicio_em":"%s","duracao_segundos":43201}', array[%s]::bigint[])$s$,
                              ini, t1), 'Duração inválida');
  perform pg_temp.espera_erro('13f', format($s$select public.salvar_atendimento(null, '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA Fulano","duracao_segundos":30}', array[%s]::bigint[])$s$, t1), 'juntos');
  raise notice 'OK [13a] cronômetro validado para não-admin (fim forçado, futuro, 12h, duração)';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare
  t1   bigint := (select id from public.tipos_atendimento where descricao = 'QA TIPO 1 (teste RLS)');
  v_id uuid;
  r    record;
  n    bigint;
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  -- 13h. admin informa tempo livremente (inclusive fim_em e duração > decorrido)
  v_id := public.salvar_atendimento(null, jsonb_build_object(
            'nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA tempo admin', 'funcionario_id', 'a0000000-0000-4000-8000-0000000000f1',
            'cras_id', 'c0000000-0000-4000-8000-000000000001',
            'inicio_em', now() - interval '2 days', 'fim_em', now() - interval '2 days' + interval '1 hour',
            'duracao_segundos', 40000), array[t1]);
  select funcionario_id, fim_em, duracao_segundos into r from public.atendimentos where id = v_id;
  if r.funcionario_id <> 'a0000000-0000-4000-8000-0000000000f1' or r.fim_em is distinct from now() - interval '2 days' + interval '1 hour'
     or r.duracao_segundos <> 40000 then
    raise exception 'FALHA [13h] admin não gravou o tempo informado: %', row_to_json(r) using errcode = 'QA001';
  end if;
  perform pg_temp.espera_erro('13i', format($s$select public.salvar_atendimento(null, '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA Fulano","funcionario_id":"a0000000-0000-4000-8000-0000000000f1","duracao_segundos":50000}', array[%s]::bigint[])$s$, t1),
                              'Duração inválida');
  -- 13j. relatório soma o tempo (func1 hoje: 300 + 660 + 900 + 40000)
  select coalesce(sum(tempo_total_segundos), -1) into n
    from public.relatorio_atendimentos(public.hoje(), public.hoje(), 'c0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000f1');
  if n <> 41860 then raise exception 'FALHA [13j] tempo_total_segundos do relatório = %, esperado 41860', n using errcode = 'QA001'; end if;
  raise notice 'OK [13b] admin informa tempo livremente; relatório soma tempo_total_segundos';
end $$;
reset role;

-- -----------------------------------------------------------------------------
-- 14. Solicitações de correção
-- -----------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
declare
  t1 bigint := (select id from public.tipos_atendimento where descricao = 'QA TIPO 1 (teste RLS)');
  t2 bigint := (select id from public.tipos_atendimento where descricao = 'QA TIPO 2 (teste RLS)');
  v_id uuid;
  n bigint;
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  v_id := public.solicitar_correcao('b0000000-0000-4000-8000-000000000010', 'alteracao', 'Nome digitado errado',
            jsonb_build_object('nis','12345678901','endereco','Rua QA','acoes_realizadas','QA acoes','nome_rf', 'QA corrigido', 'duracao_segundos', 120), array[t2, t2]);
  perform set_config('qa.sol1', v_id::text, true);

  perform pg_temp.espera_erro('14b', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000010', 'exclusao', 'outra pendente', null, null)$s$, 'pendente');
  perform pg_temp.espera_erro('14c', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000011', 'exclusao', 'atendimento de colega', null, null)$s$, 'sem permissão');
  perform pg_temp.espera_erro('14d', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000013', 'alteracao', 'trocar CRAS', '{"cras_id":"c0000000-0000-4000-8000-000000000002"}', null)$s$, 'não permitido');
  perform pg_temp.espera_erro('14d2', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000013', 'alteracao', 'trocar dono', '{"funcionario_id":"a0000000-0000-4000-8000-0000000000f2"}', null)$s$, 'não permitido');
  perform pg_temp.espera_erro('14d3', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000013', 'alteracao', 'trocar fim', '{"fim_em":"2026-01-01T00:00:00Z"}', null)$s$, 'não permitido');
  perform pg_temp.espera_erro('14e', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000013', 'alteracao', 'abc', '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA Fulano"}', null)$s$, 'motivo');
  perform pg_temp.espera_erro('14f', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000013', 'alteracao', 'sem nada a mudar', null, null)$s$, 'Informe ao menos');
  perform pg_temp.espera_erro('14g', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000013', 'alteracao', 'tipo que não existe', null, array[999999999]::bigint[])$s$, 'inexistente');
  perform pg_temp.espera_erro('14g2', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000013', 'alteracao', 'nis errado aqui', '{"nis":"123"}', null)$s$, 'NIS');
  perform pg_temp.espera_erro('14g3', format($s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000013', 'alteracao', 'data futura aqui', '{"data":"%s"}', null)$s$, public.hoje() + 1), 'futura');
  perform pg_temp.espera_erro('14h', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000002', 'exclusao', 'atendimento de colega', null, null)$s$, 'sem permissão');
  perform pg_temp.espera_erro('14i', format($s$select public.revisar_correcao('%s', true, null)$s$, v_id), 'Somente administradores');
  perform pg_temp.espera_erro('14i2', format($s$update public.solicitacoes_correcao set status = 'aprovada' where id = '%s'$s$, v_id));

  select count(*) into n from public.solicitacoes_correcao where id = v_id and status = 'pendente'
     and tipos_propostos = array[t2] and snapshot ->> 'nome_rf' = 'QA RF b10';
  if n <> 1 then raise exception 'FALHA [14a] solicitante deveria ver a própria solicitação pendente (com snapshot)' using errcode = 'QA001'; end if;

  -- cancelar
  v_id := public.solicitar_correcao('b0000000-0000-4000-8000-000000000013', 'exclusao', 'Lançado em duplicidade', '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"ignorado"}', array[t1]);
  perform set_config('qa.sol3', v_id::text, true);
  perform public.cancelar_correcao(v_id);
  if (select status from public.solicitacoes_correcao where id = v_id) <> 'cancelada'
     or (select dados_propostos from public.solicitacoes_correcao where id = v_id) is not null then
    raise exception 'FALHA [14j] cancelamento não registrado (ou exclusão guardou dados)' using errcode = 'QA001';
  end if;
  perform pg_temp.espera_erro('14k', format($s$select public.cancelar_correcao('%s')$s$, v_id), 'pendentes');
  raise notice 'OK [14a] funcionário solicita (validações), vê, cancela; não revisa nem grava direto';
end $$;
reset role;

-- outro funcionário do mesmo CRAS: não vê nem cancela
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000f2","role":"authenticated"}';
do $$
declare n bigint;
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  select count(*) into n from public.solicitacoes_correcao where id = current_setting('qa.sol1')::uuid;
  if n <> 0 then raise exception 'FALHA [14l] colega vê solicitação alheia' using errcode = 'QA001'; end if;
  perform pg_temp.espera_erro('14m', format($s$select public.cancelar_correcao('%s')$s$, current_setting('qa.sol1')), 'não encontrada');
  raise notice 'OK [14b] colega não vê nem cancela solicitação alheia';
end $$;
reset role;

-- coordenador do CRAS 1: vê, solicita exclusão de atendimento do CRAS, não revisa
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$
declare n bigint; v_id uuid;
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  select count(*) into n from public.solicitacoes_correcao where id = current_setting('qa.sol1')::uuid;
  if n <> 1 then raise exception 'FALHA [14n] coordenador deveria ver solicitação do seu CRAS' using errcode = 'QA001'; end if;
  v_id := public.solicitar_correcao('b0000000-0000-4000-8000-000000000011', 'exclusao', 'Atendimento lançado por engano', null, null);
  perform set_config('qa.sol2', v_id::text, true);
  perform pg_temp.espera_erro('14o', format($s$select public.revisar_correcao('%s', true, 'ok')$s$, v_id), 'Somente administradores');
  perform pg_temp.espera_erro('14p', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000012', 'exclusao', 'atendimento de outro CRAS', null, null)$s$, 'sem permissão');
  raise notice 'OK [14c] coordenador vê/solicita no próprio CRAS e não revisa';
end $$;
reset role;

-- coordenador do CRAS 2 (ex-func2): não vê solicitações do CRAS 1
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000f3","role":"authenticated"}';
do $$
declare n bigint;
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  select count(*) into n from public.solicitacoes_correcao
   where id in (current_setting('qa.sol1')::uuid, current_setting('qa.sol2')::uuid, current_setting('qa.sol3')::uuid);
  if n <> 0 then raise exception 'FALHA [14q] coordenador do CRAS 2 vê solicitações do CRAS 1' using errcode = 'QA001'; end if;
  raise notice 'OK [14d] coordenador de outro CRAS não vê';
end $$;
reset role;

-- usuário inativo e anon
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000e2","role":"authenticated"}';
do $$
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  perform pg_temp.espera_erro('14r', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000005', 'exclusao', 'usuário inativo pedindo', null, null)$s$, 'inativo');
end $$;
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  perform pg_temp.espera_erro('14s', $s$select public.solicitar_correcao('b0000000-0000-4000-8000-000000000010', 'exclusao', 'anon pedindo', null, null)$s$);
  perform pg_temp.espera_erro('14s2', $s$select count(*) from public.solicitacoes_correcao$s$);
  perform pg_temp.espera_erro('14s3', format($s$select public.revisar_correcao('%s', true, null)$s$, current_setting('qa.sol1')));
  raise notice 'OK [14e] inativo e anon não solicitam nem leem';
end $$;
reset role;

-- admin revisa
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare
  t2 bigint := (select id from public.tipos_atendimento where descricao = 'QA TIPO 2 (teste RLS)');
  r  record;
  v_id uuid;
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  perform pg_temp.espera_erro('14t', format($s$select public.revisar_correcao('%s', false, '  ')$s$, current_setting('qa.sol1')), 'justificativa');

  perform public.revisar_correcao(current_setting('qa.sol1')::uuid, true, null);
  select a.nome_rf, a.duracao_segundos, array(select x.tipo_id from public.atendimento_tipos x where x.atendimento_id = a.id) as tipos
    into r from public.atendimentos a where a.id = 'b0000000-0000-4000-8000-000000000010';
  if r.nome_rf <> 'QA corrigido' or r.duracao_segundos <> 120 or r.tipos <> array[t2] then
    raise exception 'FALHA [14u] aprovação não aplicou a alteração: %', row_to_json(r) using errcode = 'QA001';
  end if;
  select status, revisor_id, revisado_em into r from public.solicitacoes_correcao where id = current_setting('qa.sol1')::uuid;
  if r.status <> 'aprovada' or r.revisor_id <> auth.uid() or r.revisado_em is null then
    raise exception 'FALHA [14u] decisão não registrada: %', row_to_json(r) using errcode = 'QA001';
  end if;
  perform pg_temp.espera_erro('14v', format($s$select public.revisar_correcao('%s', true, null)$s$, current_setting('qa.sol1')), 'já foi revisada');

  -- exclusão aprovada: atendimento some, registro da decisão fica (atendimento_id null + snapshot)
  perform public.revisar_correcao(current_setting('qa.sol2')::uuid, true, 'Confirmado');
  if exists (select 1 from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000011') then
    raise exception 'FALHA [14w] exclusão aprovada não apagou o atendimento' using errcode = 'QA001';
  end if;
  select status, atendimento_id, resposta, snapshot ->> 'nome_rf' as nome into r
    from public.solicitacoes_correcao where id = current_setting('qa.sol2')::uuid;
  if r.status is distinct from 'aprovada' or r.atendimento_id is not null or r.resposta <> 'Confirmado' or r.nome <> 'QA RF b11' then
    raise exception 'FALHA [14w] registro da exclusão aprovada inconsistente: %', row_to_json(r) using errcode = 'QA001';
  end if;
  raise notice 'OK [14f] admin aprova alteração e exclusão; decisão registrada';
end $$;
reset role;

-- nova solicitação após aprovação + rejeição com resposta
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
select set_config('qa.sol4', (case when current_setting('qa.v2') = 'sim' then
  public.solicitar_correcao('b0000000-0000-4000-8000-000000000010', 'alteracao', 'Quero mudar de novo', '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA rejeitar"}', null)::text
  else '' end), true);
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare r record;
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  perform public.revisar_correcao(current_setting('qa.sol4')::uuid, false, 'Nome já está correto');
  select status, resposta into r from public.solicitacoes_correcao where id = current_setting('qa.sol4')::uuid;
  if r.status <> 'rejeitada' or r.resposta <> 'Nome já está correto'
     or (select nome_rf from public.atendimentos where id = 'b0000000-0000-4000-8000-000000000010') <> 'QA corrigido' then
    raise exception 'FALHA [14x] rejeição inconsistente: %', row_to_json(r) using errcode = 'QA001';
  end if;
  raise notice 'OK [14g] rejeição registrada sem alterar o atendimento';
end $$;
reset role;

-- coordenador continua vendo a exclusão aprovada do seu CRAS (atendimento já apagado)
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  if not exists (select 1 from public.solicitacoes_correcao where id = current_setting('qa.sol2')::uuid) then
    raise exception 'FALHA [14y] coordenador perdeu a visão da exclusão aprovada do seu CRAS' using errcode = 'QA001';
  end if;
  raise notice 'OK [14h] histórico de exclusão visível ao coordenador';
end $$;
reset role;

-- pedido pendente cujo atendimento o admin excluiu direto (excluir_atendimento):
-- o pedido fica (atendimento_id null + snapshot), não pode ser aprovado, só rejeitado,
-- e o solicitante pode cancelar / fazer novo pedido em outro atendimento.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
select set_config('qa.sol5', (case when current_setting('qa.v2') = 'sim' then
  public.solicitar_correcao('b0000000-0000-4000-8000-000000000013', 'alteracao', 'Nome com erro de digitação', '{"nis":"12345678901","endereco":"Rua QA","acoes_realizadas":"QA","nome_rf":"QA bTreze corrigido"}', null)::text
  else '' end), true);
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare r record;
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  perform public.excluir_atendimento('b0000000-0000-4000-8000-000000000013');
  select status, atendimento_id, snapshot ->> 'nome_rf' as nome into r
    from public.solicitacoes_correcao where id = current_setting('qa.sol5')::uuid;
  if r.status <> 'rejeitada' or r.atendimento_id is not null or r.nome <> 'QA RF b13' then
    raise exception 'FALHA [14z] pedido pendente após exclusão direta inconsistente: %', row_to_json(r) using errcode = 'QA001';
  end if;
  perform pg_temp.espera_erro('14z1', format($s$select public.revisar_correcao('%s', true, null)$s$, current_setting('qa.sol5')), 'já foi revisada');
  perform pg_temp.espera_erro('14z2', $s$select public.excluir_atendimento('b0000000-0000-4000-8000-000000000013')$s$, 'não encontrado');
  if (select resposta||'|'||revisor_id::text from public.solicitacoes_correcao where id = current_setting('qa.sol5')::uuid) <> 'Atendimento excluído pelo administrador.|a0000000-0000-4000-8000-0000000000a1' then raise exception 'FALHA [14z5] P9 resposta/revisor'; end if;
  if (select status from public.solicitacoes_correcao where id = current_setting('qa.sol5')::uuid) <> 'rejeitada' then
    raise exception 'FALHA [14z3] rejeição do pedido órfão não registrada' using errcode = 'QA001';
  end if;
  raise notice 'OK [14i] pedido de atendimento excluído: não aprova, rejeita com resposta';
end $$;
reset role;

-- o solicitante continua vendo o pedido órfão (pelo solicitante_id) com o snapshot
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
begin
  if current_setting('qa.v2') = 'nao' then return; end if;
  if not exists (select 1 from public.solicitacoes_correcao
                  where id = current_setting('qa.sol5')::uuid and status = 'rejeitada' and snapshot ->> 'nome_rf' = 'QA RF b13') then
    raise exception 'FALHA [14z4] solicitante perdeu a visão do pedido do atendimento excluído' using errcode = 'QA001';
  end if;
  raise notice 'OK [14j] solicitante vê o desfecho do pedido do atendimento excluído';
end $$;
reset role;

-- -----------------------------------------------------------------------------
-- 15. Versão 3 (migration 20261228030000_v3.sql)
--     IDs próprios: CRAS c3000000-...-0001; admin a3...a1; func a3...f1/f2;
--     inativo a3...e1; novos via cadastro a3...d1/d2/d3; atendimentos b3...01/02.
-- -----------------------------------------------------------------------------
reset role;
set local request.jwt.claims = '';

create function pg_temp.qa_conta(cmd text) returns bigint language plpgsql as $f$
declare n bigint; begin execute cmd; get diagnostics n = row_count; return n; end $f$;
grant execute on function pg_temp.qa_conta(text) to anon, authenticated;

do $$
begin
  if to_regclass('public.perfis') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'perfis' and column_name = 'usuario') then
    raise exception 'FALHA [15] migration v3 não aplicada (perfis.usuario ausente). Rode 20261228030000_v3.sql antes.' using errcode = 'QA001';
  end if;
end $$;
select set_config('qa.storage', case when to_regclass('storage.objects') is null then 'nao' else 'sim' end, true);
-- Supabase recente bloqueia DELETE direto em storage.objects sem esta flag (só nesta transação).
select set_config('storage.allow_delete_query', 'true', true);

insert into public.cras (id, nome) values ('c3000000-0000-4000-8000-000000000001', 'QA CRAS V3 (teste RLS)');
insert into public.tipos_atendimento (grupo, descricao, ordem) values ('QA TESTE', 'QA TIPO V3 (teste RLS)', 9003);
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email, '',
       now(), '{"provider":"email","providers":["email"]}'::jsonb, u.meta::jsonb, now(), now()
  from (values
    ('a3000000-0000-4000-8000-0000000000a1', 'qa.v3admin@teste.invalid', '{"nome":"QA Vtres Admin"}'),
    ('a3000000-0000-4000-8000-0000000000f1', 'qa.v3f1@teste.invalid',    '{"nome":"QA Vtres F1"}'),
    ('a3000000-0000-4000-8000-0000000000f2', 'qa.v3f2@teste.invalid',    '{"nome":"QA Vtres F2"}'),
    ('a3000000-0000-4000-8000-0000000000e1', 'qa.v3ina@teste.invalid',   '{"nome":"QA Vtres Inativo"}')
  ) as u(id, email, meta);
update public.perfis set papel = 'admin', cras_id = 'c3000000-0000-4000-8000-000000000001' where id = 'a3000000-0000-4000-8000-0000000000a1';
update public.perfis set cras_id = 'c3000000-0000-4000-8000-000000000001' where id in ('a3000000-0000-4000-8000-0000000000f1', 'a3000000-0000-4000-8000-0000000000f2', 'a3000000-0000-4000-8000-0000000000e1');
update public.perfis set ativo = false where id = 'a3000000-0000-4000-8000-0000000000e1';
-- atendimento legado (sem NIS/endereço/ações), gravado pelo SQL Editor
insert into public.atendimentos (id, funcionario_id, cras_id, nome_rf) values
  ('b3000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-0000000000f1', 'c3000000-0000-4000-8000-000000000001', 'Vtres legado');
insert into public.atendimento_tipos select 'b3000000-0000-4000-8000-000000000001', id from public.tipos_atendimento where descricao = 'QA TIPO V3 (teste RLS)';
select set_config('v3.t', (select id::text from public.tipos_atendimento where descricao = 'QA TIPO V3 (teste RLS)'), true);
insert into public.atendimentos (id, funcionario_id, cras_id, nome_rf, contato) values
  ('b3000000-0000-4000-8000-000000000002', 'a3000000-0000-4000-8000-0000000000f1', 'c3000000-0000-4000-8000-000000000001', 'Legado 2 (antigo)', 'fala com Maria');
insert into public.atendimento_tipos select 'b3000000-0000-4000-8000-000000000002', id from public.tipos_atendimento where descricao = 'QA TIPO V3 (teste RLS)';

-- ---------------------------------------------------------------- obrigatórios (funcionário)
set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
declare t text := current_setting('v3.t'); v uuid; r record;
begin
  perform pg_temp.espera_erro('o1', format($s$select public.salvar_atendimento(null, '{"nome_rf":"Fulano","endereco":"Rua","acoes_realizadas":"a"}', array[%s])$s$, t), 'Informe o NIS (11 dígitos).');
  perform pg_temp.espera_erro('o2', format($s$select public.salvar_atendimento(null, '{"nome_rf":"Fulano","nis":"123","endereco":"Rua","acoes_realizadas":"a"}', array[%s])$s$, t), 'Informe o NIS (11 dígitos).');
  perform pg_temp.espera_erro('o3', format($s$select public.salvar_atendimento(null, '{"nome_rf":"Fulano","nis":"123.45678.90-1","acoes_realizadas":"a"}', array[%s])$s$, t), 'Informe o endereço.');
  perform pg_temp.espera_erro('o4', format($s$select public.salvar_atendimento(null, '{"nome_rf":"Fulano","nis":"12345678901","endereco":"   ","acoes_realizadas":"a"}', array[%s])$s$, t), 'Informe o endereço.');
  perform pg_temp.espera_erro('o5', format($s$select public.salvar_atendimento(null, '{"nome_rf":"Fulano","nis":"12345678901","endereco":"Rua","acoes_realizadas":""}', array[%s])$s$, t), 'Informe as ações realizadas.');
  v := public.salvar_atendimento(null, '{"nome_rf":"Vtres ok","nis":"123.45678.90-1","endereco":" Rua A ","acoes_realizadas":"Orientação"}', array[t::bigint]);
  select nis, endereco into r from public.atendimentos where id = v;
  if r.nis <> '12345678901' or r.endereco <> 'Rua A' then raise exception 'FALHA [o6] %', row_to_json(r) using errcode = 'QA001'; end if;
  perform set_config('v3.ok', v::text, false);
  raise notice 'OK [o] obrigatórios no INSERT';

  -- relógio do aparelho (P8)
  v := public.salvar_atendimento(null, jsonb_build_object('nome_rf','Vtres rel','nis','12345678901','endereco','R','acoes_realizadas','a',
        'inicio_em', now() + interval '8 minutes', 'duracao_segundos', 30), array[t::bigint]);
  select inicio_em, fim_em into r from public.atendimentos where id = v;
  if r.inicio_em <> now() - interval '30 seconds' or r.fim_em <> now() then raise exception 'FALHA [p8a] %', row_to_json(r) using errcode = 'QA001'; end if;
  v := public.salvar_atendimento(null, jsonb_build_object('nome_rf','Vtres reldois','nis','12345678901','endereco','R','acoes_realizadas','a',
        'inicio_em', now() - interval '5 minutes', 'duracao_segundos', 600), array[t::bigint]);
  select inicio_em into r from public.atendimentos where id = v;
  if r.inicio_em <> now() - interval '600 seconds' then raise exception 'FALHA [p8b] %', row_to_json(r) using errcode = 'QA001'; end if;
  v := public.salvar_atendimento(null, jsonb_build_object('nome_rf','Vtres reltres','nis','12345678901','endereco','R','acoes_realizadas','a',
        'inicio_em', now() - interval '20 minutes', 'duracao_segundos', 600), array[t::bigint]);
  select inicio_em into r from public.atendimentos where id = v;
  if r.inicio_em <> now() - interval '20 minutes' then raise exception 'FALHA [p8c] início alterado sem necessidade' using errcode = 'QA001'; end if;
  perform pg_temp.espera_erro('p8d', format($s$select public.salvar_atendimento(null, '{"nome_rf":"Fulano","nis":"12345678901","endereco":"R","acoes_realizadas":"a","inicio_em":"%s","duracao_segundos":30}', array[%s])$s$, now() + interval '11 minutes', t), 'futuro');
  perform pg_temp.espera_erro('p8e', format($s$select public.salvar_atendimento(null, '{"nome_rf":"Fulano","nis":"12345678901","endereco":"R","acoes_realizadas":"a","inicio_em":"%s","duracao_segundos":30}', array[%s])$s$, now() - interval '12 hours 1 minute', t), '12 horas');
  perform pg_temp.espera_erro('p8f', format($s$select public.salvar_atendimento(null, '{"nome_rf":"Fulano","nis":"12345678901","endereco":"R","acoes_realizadas":"a","inicio_em":"%s","duracao_segundos":43201}', array[%s])$s$, now() - interval '1 hour', t), 'Duração inválida');
  raise notice 'OK [p8] tolerância de relógio e ajuste do início';

  -- solicitar_correcao não esvazia obrigatórios
  perform pg_temp.espera_erro('c1', $s$select public.solicitar_correcao('b3000000-0000-4000-8000-000000000001', 'alteracao', 'motivo ok', '{"nis":""}', null)$s$, 'Informe o NIS (11 dígitos).');
  perform pg_temp.espera_erro('c2', $s$select public.solicitar_correcao('b3000000-0000-4000-8000-000000000001', 'alteracao', 'motivo ok', '{"nis":null}', null)$s$, 'Informe o NIS (11 dígitos).');
  perform pg_temp.espera_erro('c3', $s$select public.solicitar_correcao('b3000000-0000-4000-8000-000000000001', 'alteracao', 'motivo ok', '{"nis":"1234"}', null)$s$, 'NIS proposto inválido');
  perform pg_temp.espera_erro('c4', $s$select public.solicitar_correcao('b3000000-0000-4000-8000-000000000001', 'alteracao', 'motivo ok', '{"endereco":"  "}', null)$s$, 'Informe o endereço.');
  perform pg_temp.espera_erro('c5', $s$select public.solicitar_correcao('b3000000-0000-4000-8000-000000000001', 'alteracao', 'motivo ok', '{"endereco":null}', null)$s$, 'Informe o endereço.');
  perform pg_temp.espera_erro('c6', $s$select public.solicitar_correcao('b3000000-0000-4000-8000-000000000001', 'alteracao', 'motivo ok', '{"acoes_realizadas":null}', null)$s$, 'Informe as ações realizadas.');
  perform set_config('v3.sol', public.solicitar_correcao('b3000000-0000-4000-8000-000000000001', 'alteracao', 'nome errado', '{"nome_rf":"Vtres legado corrigido"}', null)::text, false);
  perform set_config('v3.sol2', public.solicitar_correcao(current_setting('v3.ok')::uuid, 'alteracao', 'nome errado 2', '{"nome_rf":"Vtres ok dois"}', null)::text, false);
  raise notice 'OK [c] solicitar_correcao recusa esvaziar NIS/endereço/ações';
end $$;
reset role;

-- ---------------------------------------------------------------- nome do RF e contato
set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
declare t text := current_setting('v3.t'); v uuid; r record;
  base text := '"nis":"12345678901","endereco":"Rua","acoes_realizadas":"a"';
begin
  perform pg_temp.espera_erro('n1', format($s$select public.salvar_atendimento(null, '{%s,"nome_rf":"Maria 2"}', array[%s])$s$, base, t), 'O nome do responsável familiar não pode conter números.');
  perform pg_temp.espera_erro('n2', format($s$select public.salvar_atendimento(null, '{%s,"nome_rf":"Jo"}', array[%s])$s$, base, t), 'Informe o nome completo (mínimo 3 letras).');
  perform pg_temp.espera_erro('n3', format($s$select public.salvar_atendimento(null, '{%s,"nome_rf":"É. Ó."}', array[%s])$s$, base, t), 'mínimo 3 letras');
  perform pg_temp.espera_erro('n4', format($s$select public.salvar_atendimento(null, '{%s,"nome_rf":"12345678901"}', array[%s])$s$, base, t), 'não pode conter números');
  v := public.salvar_atendimento(null, ('{' || base || ',"nome_rf":"Conceição de Sá","contato":"(88) 99999-1234"}')::jsonb, array[t::bigint]);
  select nome_rf, contato into r from public.atendimentos where id = v;
  if r.nome_rf <> 'Conceição de Sá' or r.contato <> '88999991234' then raise exception 'FALHA [n5] %', row_to_json(r) using errcode = 'QA001'; end if;
  v := public.salvar_atendimento(null, ('{' || base || ',"nome_rf":"Ção","contato":"  "}')::jsonb, array[t::bigint]);
  if (select contato from public.atendimentos where id = v) is not null then raise exception 'FALHA [k0] contato vazio deveria virar null' using errcode = 'QA001'; end if;
  perform pg_temp.espera_erro('k1', format($s$select public.salvar_atendimento(null, '{%s,"nome_rf":"Fulano","contato":"ligar à tarde"}', array[%s])$s$, base, t), 'Contato inválido: informe DDD + número (10 ou 11 dígitos).');
  perform pg_temp.espera_erro('k2', format($s$select public.salvar_atendimento(null, '{%s,"nome_rf":"Fulano","contato":"999991234"}', array[%s])$s$, base, t), 'Contato inválido');
  perform pg_temp.espera_erro('k3', format($s$select public.salvar_atendimento(null, '{%s,"nome_rf":"Fulano","contato":"889999912345"}', array[%s])$s$, base, t), 'Contato inválido');
  -- solicitar_correcao
  perform pg_temp.espera_erro('n6', $s$select public.solicitar_correcao('b3000000-0000-4000-8000-000000000002', 'alteracao', 'motivo ok', '{"nome_rf":"Jose 1"}', null)$s$, 'não pode conter números');
  perform pg_temp.espera_erro('n7', $s$select public.solicitar_correcao('b3000000-0000-4000-8000-000000000002', 'alteracao', 'motivo ok', '{"nome_rf":"Zé"}', null)$s$, 'mínimo 3 letras');
  perform pg_temp.espera_erro('k4', $s$select public.solicitar_correcao('b3000000-0000-4000-8000-000000000002', 'alteracao', 'motivo ok', '{"contato":"fala com Maria"}', null)$s$, 'Contato inválido');
  perform set_config('v3.sol3', public.solicitar_correcao('b3000000-0000-4000-8000-000000000002', 'alteracao', 'nome errado', '{"nome_rf":" Legado Corrigido "}', null)::text, false);
  select dados_propostos into r from public.solicitacoes_correcao where id = current_setting('v3.sol3')::uuid;
  if r.dados_propostos <> '{"nome_rf":"Legado Corrigido"}'::jsonb then raise exception 'FALHA [n8] %', row_to_json(r) using errcode = 'QA001'; end if;
  raise notice 'OK [n] nome do RF sem números/mín. 3 letras e contato só dígitos (INSERT e solicitação)';
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare t text := current_setting('v3.t');
begin
  -- aprovação em legado com contato em texto livre (não muda contato) funciona
  perform public.revisar_correcao(current_setting('v3.sol3')::uuid, true, null);
  if (select nome_rf || '|' || contato from public.atendimentos where id = 'b3000000-0000-4000-8000-000000000002') <> 'Legado Corrigido|fala com Maria' then
    raise exception 'FALHA [k5] aprovação em legado com contato livre' using errcode = 'QA001';
  end if;
  -- edição do admin sem mexer no contato: texto livre antigo não bloqueia
  perform public.salvar_atendimento('b3000000-0000-4000-8000-000000000002', '{"nis":"12345678901","endereco":"Rua D","acoes_realizadas":"ok"}', array[t::bigint]);
  if (select contato from public.atendimentos where id = 'b3000000-0000-4000-8000-000000000002') <> 'fala com Maria' then raise exception 'FALHA [k6]' using errcode = 'QA001'; end if;
  perform pg_temp.espera_erro('k7', format($s$select public.salvar_atendimento('b3000000-0000-4000-8000-000000000002', '{"contato":"fala com João"}', array[%s])$s$, t), 'Contato inválido');
  perform pg_temp.espera_erro('n9', format($s$select public.salvar_atendimento('b3000000-0000-4000-8000-000000000002', '{"nome_rf":"Legado 3"}', array[%s])$s$, t), 'não pode conter números');
  perform public.salvar_atendimento('b3000000-0000-4000-8000-000000000002', '{"contato":"88 3333-4444"}', array[t::bigint]);
  if (select contato from public.atendimentos where id = 'b3000000-0000-4000-8000-000000000002') <> '8833334444' then raise exception 'FALHA [k8]' using errcode = 'QA001'; end if;
  raise notice 'OK [k] legado: contato livre não bloqueia; alterar contato/nome exige o formato novo';
end $$;
reset role;

-- ---------------------------------------------------------------- admin
set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare t text := current_setting('v3.t'); r record;
begin
  -- aprovação em registro legado (sem NIS) funciona: só o campo pedido muda
  perform public.revisar_correcao(current_setting('v3.sol')::uuid, true, null);
  if (select nome_rf from public.atendimentos where id = 'b3000000-0000-4000-8000-000000000001') <> 'Vtres legado corrigido' then
    raise exception 'FALHA [a1] aprovação em legado' using errcode = 'QA001';
  end if;
  -- edição direta do admin exige preencher
  perform pg_temp.espera_erro('a2', $s$select public.salvar_atendimento('b3000000-0000-4000-8000-000000000001', '{"nome_rf":"Fulano"}', array[current_setting('v3.t')::bigint])$s$, 'Informe o NIS (11 dígitos).');
  perform pg_temp.espera_erro('a3', $s$select public.salvar_atendimento('b3000000-0000-4000-8000-000000000001', '{"nis":"12345678901"}', array[current_setting('v3.t')::bigint])$s$, 'Informe o endereço.');
  perform pg_temp.espera_erro('a3b', $s$select public.salvar_atendimento('b3000000-0000-4000-8000-000000000001', '{"nis":"12345678901","endereco":"R"}', array[current_setting('v3.t')::bigint])$s$, 'Informe as ações realizadas.');
  perform public.salvar_atendimento('b3000000-0000-4000-8000-000000000001', '{"nis":"12345678901","endereco":"Rua L","acoes_realizadas":"Atualizado"}', array[current_setting('v3.t')::bigint]);
  perform pg_temp.espera_erro('a4', $s$select public.salvar_atendimento('b3000000-0000-4000-8000-000000000001', '{"endereco":""}', array[current_setting('v3.t')::bigint])$s$, 'Informe o endereço.');
  perform pg_temp.espera_erro('a5', $s$select public.salvar_atendimento('b3000000-0000-4000-8000-000000000001', '{"nis":"999"}', array[current_setting('v3.t')::bigint])$s$, 'Informe o NIS (11 dígitos).');
  perform pg_temp.espera_erro('a6', format($s$select public.salvar_atendimento(null, '{"nome_rf":"Fulano","nis":"12345678901","endereco":"R","funcionario_id":"a3000000-0000-4000-8000-0000000000f1"}', array[%s])$s$, t), 'Informe as ações realizadas.');
  -- P9: exclusão direta rejeita a solicitação pendente
  perform public.excluir_atendimento(current_setting('v3.ok')::uuid);
  select status, resposta, revisor_id, revisado_em, atendimento_id into r from public.solicitacoes_correcao where id = current_setting('v3.sol2')::uuid;
  if r.status <> 'rejeitada' or r.resposta <> 'Atendimento excluído pelo administrador.' or r.revisor_id <> 'a3000000-0000-4000-8000-0000000000a1'
     or r.revisado_em is null or r.atendimento_id is not null then
    raise exception 'FALHA [p9] %', row_to_json(r) using errcode = 'QA001';
  end if;
  -- aprovada continua aprovada
  if (select status from public.solicitacoes_correcao where id = current_setting('v3.sol')::uuid) <> 'aprovada' then raise exception 'FALHA [p9b]' using errcode = 'QA001'; end if;
  raise notice 'OK [a] admin: aprovação em legado, edição exige obrigatórios, exclusão rejeita pendentes';
end $$;
reset role;

-- trigger direto (sem RPC), simulando gravação da aplicação: UPDATE que esvazia
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"a3000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
  perform pg_temp.espera_erro('t1', $s$update public.atendimentos set acoes_realizadas = ' ' where id = 'b3000000-0000-4000-8000-000000000001'$s$, 'Informe as ações realizadas.');
  perform pg_temp.espera_erro('t2', $s$update public.atendimentos set nis = null where id = 'b3000000-0000-4000-8000-000000000001'$s$, 'Informe o NIS (11 dígitos).');
  perform set_config('request.jwt.claims', '', true);
  -- SQL Editor (sem auth.uid) continua livre
  update public.atendimentos set acoes_realizadas = null where id = 'b3000000-0000-4000-8000-000000000001';
  raise notice 'OK [t] trigger recusa esvaziar pela aplicação; SQL Editor livre';
end $$;

-- ---------------------------------------------------------------- perfis
set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
declare r record; n bigint;
begin
  update public.perfis set telefone = '(88) 99999-1234', usuario = ' QA.Joao.Silva ', avatar_path = 'a3000000-0000-4000-8000-0000000000f1/avatar.jpg', nome = ' F1 novo '
   where id = auth.uid();
  select telefone, usuario, avatar_path, nome into r from public.perfis where id = auth.uid();
  if r.telefone <> '88999991234' or r.usuario <> 'qa.joao.silva' or r.nome <> 'F1 novo' then raise exception 'FALHA [p1] %', row_to_json(r) using errcode = 'QA001'; end if;
  update public.perfis set telefone = '', avatar_path = '' where id = auth.uid();
  select telefone, avatar_path into r from public.perfis where id = auth.uid();
  if r.telefone is not null or r.avatar_path is not null then raise exception 'FALHA [p1b] vazio deveria virar null' using errcode = 'QA001'; end if;
  update public.perfis set telefone = '8833334444' where id = auth.uid();
  perform pg_temp.espera_erro('p2', $s$update public.perfis set telefone = '123' where id = auth.uid()$s$, 'Telefone inválido');
  perform pg_temp.espera_erro('p2b', $s$update public.perfis set telefone = '889999912345' where id = auth.uid()$s$, 'Telefone inválido');
  perform pg_temp.espera_erro('p3', $s$update public.perfis set usuario = 'ab' where id = auth.uid()$s$, 'Nome de usuário inválido');
  perform pg_temp.espera_erro('p3b', $s$update public.perfis set usuario = 'joão' where id = auth.uid()$s$, 'Nome de usuário inválido');
  perform pg_temp.espera_erro('p3c', $s$update public.perfis set usuario = 'um nome' where id = auth.uid()$s$, 'Nome de usuário inválido');
  perform pg_temp.espera_erro('p4', $s$update public.perfis set avatar_path = 'a3000000-0000-4000-8000-0000000000f2/avatar.jpg' where id = auth.uid()$s$, 'Caminho da foto');
  perform pg_temp.espera_erro('p4b', $s$update public.perfis set avatar_path = 'a3000000-0000-4000-8000-0000000000f1/../x.jpg' where id = auth.uid()$s$, 'Caminho da foto');
  perform pg_temp.espera_erro('p4c', $s$update public.perfis set avatar_path = 'a3000000-0000-4000-8000-0000000000f1/sub/x.jpg' where id = auth.uid()$s$, 'Caminho da foto');
  perform pg_temp.espera_erro('p4d', $s$update public.perfis set avatar_path = 'avatar.jpg' where id = auth.uid()$s$, 'Caminho da foto');
  perform pg_temp.espera_erro('p5', $s$update public.perfis set papel = 'admin' where id = auth.uid()$s$, 'Somente administradores');
  perform pg_temp.espera_erro('p5b', $s$update public.perfis set email = 'x@x.invalid' where id = auth.uid()$s$, 'Somente administradores');
  perform pg_temp.espera_erro('p5c', $s$update public.perfis set cras_id = null where id = auth.uid()$s$, 'Somente administradores');
  n := pg_temp.qa_conta($s$update public.perfis set telefone = '88911112222', usuario = 'qa.hack' where id = 'a3000000-0000-4000-8000-0000000000f2'$s$);
  if n <> 0 then raise exception 'FALHA [p6] alterou perfil alheio' using errcode = 'QA001'; end if;
  update public.perfis set avatar_path = 'a3000000-0000-4000-8000-0000000000f1/avatar-1735000000.jpg' where id = auth.uid();
  raise notice 'OK [p] funcionário edita nome/telefone/usuario/foto próprios; não papel/email/CRAS nem alheio';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000f2","role":"authenticated"}';
do $$
begin
  perform pg_temp.espera_erro('u1', $s$update public.perfis set usuario = 'QA.JOAO.SILVA' where id = auth.uid()$s$, 'já está em uso');
  update public.perfis set usuario = 'qa.maria_2' where id = auth.uid();
  raise notice 'OK [u] usuario único sem diferenciar maiúsculas';
end $$;
reset role;

-- índice único vale mesmo sem o trigger (defesa em profundidade)
do $$
begin
  alter table public.perfis disable trigger perfis_normaliza;
  perform pg_temp.espera_erro('u2', $s$update public.perfis set usuario = 'qa.joao.silva' where id = 'a3000000-0000-4000-8000-0000000000f2'$s$, 'perfis_usuario_lower_idx');
  perform pg_temp.espera_erro('u3', $s$update public.perfis set telefone = '12' where id = 'a3000000-0000-4000-8000-0000000000f2'$s$, 'perfis_telefone_check');
  perform pg_temp.espera_erro('u4', $s$update public.perfis set avatar_path = 'a3000000-0000-4000-8000-0000000000f1/a.jpg' where id = 'a3000000-0000-4000-8000-0000000000f2'$s$, 'perfis_avatar_path_check');
  perform pg_temp.espera_erro('u5', $s$update public.perfis set usuario = 'Maria' where id = 'a3000000-0000-4000-8000-0000000000f2'$s$, 'perfis_usuario_check');
  alter table public.perfis enable trigger perfis_normaliza;
  raise notice 'OK [u2] constraints e índice único independentes do trigger';
end $$;

-- inativo não edita o próprio perfil
set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000e1","role":"authenticated"}';
do $$ begin
  if pg_temp.qa_conta($s$update public.perfis set telefone = '88911112222' where id = auth.uid()$s$) <> 0 then raise exception 'FALHA [p7] inativo editou' using errcode = 'QA001'; end if;
  raise notice 'OK [p7] inativo não edita perfil';
end $$;
reset role;

-- admin edita tudo
set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$ begin
  update public.perfis set telefone = '88900001111', usuario = 'qa.f2.admin', papel = 'coordenador',
         avatar_path = 'a3000000-0000-4000-8000-0000000000f2/avatar.png' where id = 'a3000000-0000-4000-8000-0000000000f2';
  if not found then raise exception 'FALHA [p8adm]' using errcode = 'QA001'; end if;
  perform pg_temp.espera_erro('p8adm2', $s$update public.perfis set avatar_path = 'a3000000-0000-4000-8000-0000000000a1/x.png' where id = 'a3000000-0000-4000-8000-0000000000f2'$s$, 'Caminho da foto');
  raise notice 'OK [padm] admin edita perfis alheios (avatar continua na pasta do dono)';
end $$;
reset role;

-- handle_new_user com usuario nos metadados
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email, '',
       now(), '{"provider":"email","providers":["email"]}'::jsonb, u.meta::jsonb, now(), now()
  from (values
    ('a3000000-0000-4000-8000-0000000000d1', 'qa.v3n1@teste.invalid', '{"nome":"QA N1","usuario":" Qa.Novo.User "}'),
    ('a3000000-0000-4000-8000-0000000000d2', 'qa.v3n2@teste.invalid', '{"nome":"QA N2","usuario":"QA.NOVO.user"}'),
    ('a3000000-0000-4000-8000-0000000000d3', 'qa.v3n3@teste.invalid', '{"nome":"QA N3","usuario":"x"}')
  ) as u(id, email, meta);
do $$ begin
  if (select usuario from public.perfis where id = 'a3000000-0000-4000-8000-0000000000d1') is distinct from 'qa.novo.user'
     or (select usuario from public.perfis where id = 'a3000000-0000-4000-8000-0000000000d2') is not null
     or (select usuario from public.perfis where id = 'a3000000-0000-4000-8000-0000000000d3') is not null
     or (select count(*) from public.perfis where email like 'qa.v3n_@teste.invalid') <> 3 then
    raise exception 'FALHA [h] handle_new_user usuario' using errcode = 'QA001';
  end if;
  raise notice 'OK [h] handle_new_user preenche usuario válido/livre e nunca bloqueia o cadastro';
end $$;

-- 15.s Storage: bucket privado 'avatares' + políticas em storage.objects.
--      Leitura só das fotos de perfis visíveis (própria; coordenador: CRAS; admin: todas).
--      Escrita só em '<uid>/avatar.jpg|png|webp' (admin: qualquer uid, mesmo formato).
--      (aqui f2 já é coordenador do CRAS V3, promovido pelo admin no bloco [padm]).
--      Pulado se o schema storage não existir (no Supabase real ele existe).
--      Só toca objetos com prefixo a3000000-... e o bucket qa_outro_v3 (desfeitos no ROLLBACK).
do $$
declare r record;
begin
  if current_setting('qa.storage') = 'nao' then raise notice 'PULADO [15s] schema storage ausente'; return; end if;
  select public, file_size_limit, allowed_mime_types into r from storage.buckets where id = 'avatares';
  if r is null or r.public or r.file_size_limit <> 1048576
     or r.allowed_mime_types <> array['image/jpeg','image/png','image/webp'] then
    raise exception 'FALHA [s0] bucket avatares deveria ser privado, 1 MB, jpeg/png/webp: %', row_to_json(r) using errcode = 'QA001';
  end if;
  insert into storage.buckets (id, name) values ('qa_outro_v3', 'qa_outro_v3');
end $$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$ begin
  if current_setting('qa.storage') = 'nao' then return; end if;
  insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000f1/avatar.jpg');
  perform pg_temp.espera_erro('s1', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000f2/avatar.jpg')$s$, 'row-level security');
  perform pg_temp.espera_erro('s2', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'avatar.jpg')$s$, 'row-level security');
  perform pg_temp.espera_erro('s2b', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000f1/outro.jpg')$s$, 'row-level security');
  perform pg_temp.espera_erro('s2d', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000f1/x.html')$s$, 'row-level security');
  perform pg_temp.espera_erro('s2e', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000f1/../a3000000-0000-4000-8000-0000000000f2/avatar.jpg')$s$, 'row-level security');
  perform pg_temp.espera_erro('s2f', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000f1/avatar2.jpg')$s$, 'row-level security');
  perform pg_temp.espera_erro('s2c', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000f1/sub/avatar.jpg')$s$, 'row-level security');
  perform pg_temp.espera_erro('s3', $s$insert into storage.objects (bucket_id, name) values ('qa_outro_v3', 'a3000000-0000-4000-8000-0000000000f1/x.jpg')$s$, 'row-level security');
  update storage.objects set metadata = '{"v":2}' where bucket_id = 'avatares' and name = 'a3000000-0000-4000-8000-0000000000f1/avatar.jpg';
  if not found then raise exception 'FALHA [s4] não atualizou o próprio avatar' using errcode = 'QA001'; end if;
  perform pg_temp.espera_erro('s5b', $s$update storage.objects set name = 'a3000000-0000-4000-8000-0000000000f1/avatar2.jpg' where name = 'a3000000-0000-4000-8000-0000000000f1/avatar.jpg'$s$, 'row-level security');
  perform pg_temp.espera_erro('s5c', $s$update storage.objects set name = 'a3000000-0000-4000-8000-0000000000f1/x.html' where name = 'a3000000-0000-4000-8000-0000000000f1/avatar.jpg'$s$, 'row-level security');
  perform pg_temp.espera_erro('s5', $s$update storage.objects set name = 'a3000000-0000-4000-8000-0000000000f2/avatar.jpg' where name = 'a3000000-0000-4000-8000-0000000000f1/avatar.jpg'$s$, 'row-level security');
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000f2","role":"authenticated"}';
do $$ begin
  if current_setting('qa.storage') = 'nao' then return; end if;
  insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000f2/avatar.jpg');
  if (select count(*) from storage.objects where bucket_id = 'avatares' and name like 'a3000000-%') <> 2 then
    raise exception 'FALHA [s6c] coordenador deveria ler as fotos do seu CRAS' using errcode = 'QA001';
  end if;
  raise notice 'OK [s6c] coordenador lê as fotos dos perfis do seu CRAS';
end $$;
reset role;

-- coordenador de OUTRO CRAS (QA Coord 1, CRAS QA 1) não lê as fotos do CRAS V3
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$ begin
  if current_setting('qa.storage') = 'nao' then return; end if;
  if (select count(*) from storage.objects where bucket_id = 'avatares' and name like 'a3000000-%') <> 0 then
    raise exception 'FALHA [s6d] coordenador de outro CRAS leu fotos alheias' using errcode = 'QA001';
  end if;
  raise notice 'OK [s6d] coordenador não lê fotos de outro CRAS';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$ begin
  if current_setting('qa.storage') = 'nao' then return; end if;
  if (select count(*) from storage.objects where bucket_id = 'avatares' and name like 'a3000000-%') <> 1
     or not exists (select 1 from storage.objects where name = 'a3000000-0000-4000-8000-0000000000f1/avatar.jpg') then
    raise exception 'FALHA [s6] funcionário deveria ler só o próprio avatar' using errcode = 'QA001';
  end if;
  if pg_temp.qa_conta($s$update storage.objects set metadata = '{}' where name = 'a3000000-0000-4000-8000-0000000000f2/avatar.jpg'$s$) <> 0 then
    raise exception 'FALHA [s7] alterou avatar alheio' using errcode = 'QA001';
  end if;
  if pg_temp.qa_conta($s$delete from storage.objects where name = 'a3000000-0000-4000-8000-0000000000f2/avatar.jpg'$s$) <> 0 then
    raise exception 'FALHA [s8] apagou avatar alheio' using errcode = 'QA001';
  end if;
  raise notice 'OK [s] funcionário: lê só a própria foto, grava/atualiza só <uid>/avatar.*, não mexe em alheio nem em outro bucket';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000e1","role":"authenticated"}';
do $$ begin
  if current_setting('qa.storage') = 'nao' then return; end if;
  if (select count(*) from storage.objects where bucket_id = 'avatares') <> 0 then
    raise exception 'FALHA [s9] inativo lê avatares' using errcode = 'QA001';
  end if;
  perform pg_temp.espera_erro('s10', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000e1/avatar.jpg')$s$, 'row-level security');
  raise notice 'OK [s9] inativo não lê nem grava avatares';
end $$;
reset role;

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$ begin
  if current_setting('qa.storage') = 'nao' then return; end if;
  if (select count(*) from storage.objects where bucket_id = 'avatares') <> 0 then
    raise exception 'FALHA [s11] anon lê avatares' using errcode = 'QA001';
  end if;
  perform pg_temp.espera_erro('s12', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'x/avatar.jpg')$s$, 'row-level security');
  if pg_temp.qa_conta($s$delete from storage.objects where bucket_id = 'avatares' and name like 'a3000000-%'$s$) <> 0 then
    raise exception 'FALHA [s13] anon apagou avatar' using errcode = 'QA001';
  end if;
  raise notice 'OK [s11] anon não acessa o storage de avatares';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a3000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$ begin
  if current_setting('qa.storage') = 'nao' then return; end if;
  insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000f2/avatar.png');
  perform pg_temp.espera_erro('s14d', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000f2/x.html')$s$, 'row-level security');
  perform pg_temp.espera_erro('s14e', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'qualquer/avatar.jpg')$s$, 'row-level security');
  perform pg_temp.espera_erro('s14f', $s$update storage.objects set name = 'a3000000-0000-4000-8000-0000000000f2/sub/avatar.png' where name = 'a3000000-0000-4000-8000-0000000000f2/avatar.png'$s$, 'row-level security');
  perform pg_temp.espera_erro('s14b', $s$insert into storage.objects (bucket_id, name) values ('avatares', 'a3000000-0000-4000-8000-0000000000f2/avatar2.jpg')$s$, 'row-level security');
  if (select count(*) from storage.objects where bucket_id = 'avatares' and name like 'a3000000-%') <> 3 then
    raise exception 'FALHA [s14c] admin deveria ler todas as fotos' using errcode = 'QA001';
  end if;
  if pg_temp.qa_conta($s$delete from storage.objects where bucket_id = 'avatares' and name = 'a3000000-0000-4000-8000-0000000000f1/avatar.jpg'$s$) <> 1 then
    raise exception 'FALHA [s14] admin não apagou avatar alheio' using errcode = 'QA001';
  end if;
  perform pg_temp.espera_erro('s15', $s$insert into storage.objects (bucket_id, name) values ('qa_outro_v3', 'a3000000-0000-4000-8000-0000000000a1/x.jpg')$s$, 'row-level security');
  raise notice 'OK [s14] admin pode tudo no bucket avatares (e só nele)';
end $$;
reset role;

-- 15.g Grants da v3
do $$
declare f record;
begin
  if has_function_privilege('authenticated', 'public.perfis_normaliza()', 'execute') then raise exception 'FALHA [g1]' using errcode = 'QA001'; end if;
  if has_function_privilege('authenticated', 'public.handle_new_user()', 'execute') then raise exception 'FALHA [g2]' using errcode = 'QA001'; end if;
  for f in select p.oid::regprocedure as fn from pg_proc p where p.pronamespace = 'public'::regnamespace loop
    if has_function_privilege('anon', f.fn, 'execute') then raise exception 'FALHA [g3] anon executa %', f.fn using errcode = 'QA001'; end if;
  end loop;
  if has_table_privilege('anon', 'public.perfis', 'select') then raise exception 'FALHA [g4]' using errcode = 'QA001'; end if;
  if not has_function_privilege('authenticated', 'public.salvar_atendimento(uuid,jsonb,bigint[])', 'execute') then raise exception 'FALHA [g5]' using errcode = 'QA001'; end if;
  raise notice 'OK [g] grants';
end $$;


rollback;

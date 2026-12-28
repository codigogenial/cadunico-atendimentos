-- =============================================================================
-- Testes da versão 5 (e das metas da v4, agora só por RPC) — Apontamento CRAS
-- -----------------------------------------------------------------------------
-- COMO USAR: cole TODO este arquivo no SQL Editor do Supabase e clique em Run.
--   * Exige: init + seguranca + v2 + v3 + v4 + 20261228050000_v5.sql e o
--     seed_v5_novidades.sql (notas das versões v1–v4). O passo 0 confere.
--   * Tudo roda dentro de BEGIN ... ROLLBACK: nenhum dado de teste fica gravado.
--   * SUCESSO: termina sem erro ("Success. No rows returned"). No psql/CLI a
--     última mensagem é "OK [fim] ...".
--   * FALHA: o editor mostra um erro começando com "FALHA [rótulo]" (SQLSTATE
--     QA001). Mesmo com erro nada é gravado: a transação é abortada e desfeita.
--   * Dados próprios: CRAS/tipos "QA V4 ..."/"QA V5 ...", usuários
--     qa.v4.*@teste.invalid e qa.v5.*@teste.invalid, versões fictícias v906–v909.
--     Não depende de dados reais e não altera dados reais.
--
-- DATA DO TESTE (por que 2082–2084):
--   As regras da v5 dependem de public.hoje() (mês encerrado, carência até o
--   dia 5, projeção, alertas). O teste troca public.hoje() por uma data fixa com
--   CREATE OR REPLACE FUNCTION DENTRO da transação: só esta sessão enxerga a troca
--   e o ROLLBACK devolve a função original (as outras sessões continuam usando a
--   data real o tempo todo). Os cenários usam o calendário de 2082–2084, que é
--   idêntico ao de 2026–2028 (ciclo de 28 anos: mesmos dias da semana e anos
--   bissextos) — assim os números do contrato valem (ex.: meta 200 com férias
--   05–09/10 = 154,55) e não há colisão com feriados, atendimentos ou versões
--   reais, seja qual for o dia em que o teste rodar.
--
-- ATENÇÃO (travas): o teste usa ALTER TABLE ... DISABLE TRIGGER em atendimentos,
--   metas e melhoria_eventos (trava essas tabelas até o ROLLBACK, alguns
--   segundos). Rode fora do horário de expediente.
--
-- Cobertura: PARTE A = metas da v4 via RPC (escrita direta revogada, escopo do
--   coordenador, validações, desempenho_diario/horario, índice único, perfil com
--   meta não pode ser apagado nem pelo Auth). PARTE B = periodo_encerrado e
--   carência, feriados, ausências (CID, própria ausência, outro CRAS), metas por
--   grupo e em lote, auditoria imutável, dias_disponiveis/desempenho_metas,
--   resumo_mensal(_equipe), alertas_gestao, melhorias (estados, visibilidade,
--   reabrir em 30 dias, ocultar comentário, limite diário), versões/novidades,
--   registros_operacao, marcadores, usuário técnico do keepalive e grants.
-- =============================================================================
begin;
reset role;
set local request.jwt.claims = '';

-- -----------------------------------------------------------------------------
-- 0. Pré-requisitos
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.ausencias') is null or to_regprocedure('public.salvar_meta(uuid,uuid,date,text,bigint,text,numeric,text,text)') is null then
    raise exception 'FALHA [0] migration v5 não aplicada (rode 20261228050000_v5.sql antes deste teste)' using errcode = 'QA001';
  end if;
  if (select count(*) from public.versoes where numero in ('v1','v2','v3','v4') and publicada) <> 4 then
    raise exception 'FALHA [0] seed_v5_novidades.sql não aplicado (rode-o depois da v5)' using errcode = 'QA001';
  end if;
end $$;

-- Auxiliares (pg_temp: somem no fim da sessão)
create function pg_temp.erro(rot text, cmd text, esperado text) returns void language plpgsql as $$
begin
  begin
    execute cmd;
  exception when others then
    if esperado is not null and position(esperado in sqlerrm) = 0 then
      raise exception 'FALHA [%] erro diferente: % (esperado: %)', rot, sqlerrm, esperado using errcode = 'QA001';
    end if;
    raise notice 'ok [%] recusado: %', rot, sqlerrm;
    return;
  end;
  raise exception 'FALHA [%] deveria ter falhado: %', rot, cmd using errcode = 'QA001';
end $$;
create function pg_temp.cod(rot text, cmd text, estado text, esperado text) returns void language plpgsql as $$
begin
  begin
    execute cmd;
  exception when others then
    if sqlstate <> estado or position(esperado in sqlerrm) = 0 then
      raise exception 'FALHA [%] erro diferente: % / % (esperado: % / %)', rot, sqlstate, sqlerrm, estado, esperado using errcode = 'QA001';
    end if;
    raise notice 'ok [%] % %', rot, sqlstate, sqlerrm;
    return;
  end;
  raise exception 'FALHA [%] deveria ter falhado: %', rot, cmd using errcode = 'QA001';
end $$;
create function pg_temp.conta(cmd text) returns bigint language plpgsql as $$
declare n bigint; begin execute cmd; get diagnostics n = row_count; return n; end $$;
create function pg_temp.n(cmd text) returns bigint language plpgsql as $$
declare n bigint; begin execute 'select count(*) from (' || cmd || ') q' into n; return n; end $$;
create function pg_temp.ok(cond boolean, rot text, info text default '') returns void language plpgsql as $$
begin if cond is not true then raise exception 'FALHA [%] %', rot, info using errcode = 'QA001'; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- #############################################################################
-- PARTE A — metas da v4, agora só por RPC (salvar_meta / excluir_meta)
-- #############################################################################
create or replace function public.hoje() returns date language sql stable set search_path = '' as $f$ select date '2082-12-28' $f$;

-- IDs
--  CRAS 1 c4..01 ; CRAS 2 c4..02
--  admin a1 ; coord C1 c1 ; coord2 C1 c2 ; func C1 f1 ; func C1 f2 ; func C2 f3 ; coord C2 c3 ; coord inativo C1 e1
insert into public.cras (id, nome) values
  ('c4000000-0000-4000-8000-000000000001', 'QA V4 CRAS 1'),
  ('c4000000-0000-4000-8000-000000000002', 'QA V4 CRAS 2');
insert into public.tipos_atendimento (grupo, descricao, ordem) values ('QA V4', 'QA V4 TIPO', 1);
select set_config('v4.t', (select id::text from public.tipos_atendimento where descricao = 'QA V4 TIPO'), true);
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', 'a4000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'qa.v4.admin@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V4 Admin"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a4000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'qa.v4.c1@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V4 Coord1"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a4000000-0000-4000-8000-0000000000c2', 'authenticated', 'authenticated', 'qa.v4.c2@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V4 Coord1b"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a4000000-0000-4000-8000-0000000000c3', 'authenticated', 'authenticated', 'qa.v4.c3@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V4 Coord2"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a4000000-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'qa.v4.f1@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V4 F1"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a4000000-0000-4000-8000-0000000000f2', 'authenticated', 'authenticated', 'qa.v4.f2@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V4 F2"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a4000000-0000-4000-8000-0000000000f3', 'authenticated', 'authenticated', 'qa.v4.f3@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V4 F3"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a4000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'qa.v4.e1@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V4 Inativo"}', now(), now());
update public.perfis set cras_id = 'c4000000-0000-4000-8000-000000000001'
 where id in ('a4000000-0000-4000-8000-0000000000a1','a4000000-0000-4000-8000-0000000000c1','a4000000-0000-4000-8000-0000000000c2',
              'a4000000-0000-4000-8000-0000000000f1','a4000000-0000-4000-8000-0000000000f2','a4000000-0000-4000-8000-0000000000e1');
update public.perfis set cras_id = 'c4000000-0000-4000-8000-000000000002'
 where id in ('a4000000-0000-4000-8000-0000000000c3','a4000000-0000-4000-8000-0000000000f3');
update public.perfis set papel = 'admin' where id = 'a4000000-0000-4000-8000-0000000000a1';
update public.perfis set papel = 'coordenador'
 where id in ('a4000000-0000-4000-8000-0000000000c1','a4000000-0000-4000-8000-0000000000c2','a4000000-0000-4000-8000-0000000000c3','a4000000-0000-4000-8000-0000000000e1');
update public.perfis set ativo = false where id = 'a4000000-0000-4000-8000-0000000000e1';

-- Atendimentos (SQL Editor). 2082-12-01 é terça (dow 2). 13:00 UTC = 10:00 Fortaleza.
insert into public.atendimentos (id, data, funcionario_id, cras_id, nome_rf, inicio_em, fim_em, duracao_segundos) values
  ('b4000000-0000-4000-8000-000000000001', '2082-12-01', 'a4000000-0000-4000-8000-0000000000f1', 'c4000000-0000-4000-8000-000000000001', 'QA V4 um',   '2082-12-01 13:00+00', '2082-12-01 13:10+00', 600),
  ('b4000000-0000-4000-8000-000000000002', '2082-12-01', 'a4000000-0000-4000-8000-0000000000f1', 'c4000000-0000-4000-8000-000000000001', 'QA V4 dois', '2082-12-01 13:30+00', '2082-12-01 13:35+00', 300),
  ('b4000000-0000-4000-8000-000000000003', '2082-12-02', 'a4000000-0000-4000-8000-0000000000f2', 'c4000000-0000-4000-8000-000000000001', 'QA V4 tres', '2082-12-02 02:30+00', '2082-12-02 02:40+00', 600),
  ('b4000000-0000-4000-8000-000000000004', '2082-12-01', 'a4000000-0000-4000-8000-0000000000f3', 'c4000000-0000-4000-8000-000000000002', 'QA V4 quatro', null, null, null);
-- created_at do sem-cronômetro: 2082-12-01 20:15 UTC = 17:15 Fortaleza (terça)
alter table public.atendimentos disable trigger user;
update public.atendimentos set created_at = '2082-12-01 20:15+00' where id = 'b4000000-0000-4000-8000-000000000004';
alter table public.atendimentos enable trigger user;

-- Metas pré-existentes (SQL Editor): f1, f3, c1 (própria do coordenador, definida pelo admin)
insert into public.metas (id, funcionario_id, mes, indicador, alvo) values
  ('d4000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-0000000000f1', '2082-12-01', 'atendimentos', 100),
  ('d4000000-0000-4000-8000-000000000003', 'a4000000-0000-4000-8000-0000000000f3', '2082-12-01', 'atendimentos', 80),
  ('d4000000-0000-4000-8000-0000000000c1', 'a4000000-0000-4000-8000-0000000000c1', '2082-12-01', 'horas', 120);

-- ------------------------------------------------------------------ anon
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$
begin
  perform pg_temp.erro('anon1', 'select count(*) from public.metas', 'permission denied');
  perform pg_temp.erro('anon2', $s$insert into public.metas (funcionario_id, mes, indicador, alvo) values ('a4000000-0000-4000-8000-0000000000f1', '2082-11-01', 'horas', 1)$s$, 'permission denied');
  perform pg_temp.erro('anon3', $s$select * from public.desempenho_diario('2082-12-01', '2082-12-31')$s$, 'permission denied');
  perform pg_temp.erro('anon4', $s$select * from public.desempenho_horario('2082-12-01', '2082-12-31')$s$, 'permission denied');
  raise notice 'OK [anon] sem acesso a metas e RPCs';
end $$;
reset role;


-- ------------------------------------------------------------------ funcionário
set local role authenticated;
set local request.jwt.claims = '{"sub":"a4000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
begin
  if (select count(*) from public.metas) <> 1 or not exists (select 1 from public.metas where id = 'd4000000-0000-4000-8000-000000000001') then
    raise exception 'FALHA [f1] funcionário deveria ver só a própria meta' using errcode = 'QA001';
  end if;
  -- v5: escrita direta revogada => permission denied; pela RPC, as mensagens da v4
  perform pg_temp.erro('f2', $s$insert into public.metas (funcionario_id, mes, indicador, alvo) values ('a4000000-0000-4000-8000-0000000000f1', '2082-12-01', 'horas', 1)$s$, 'permission denied');
  perform pg_temp.erro('f2r', $s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f1', '2082-12-01', 'horas', null, null, 1, null)$s$, 'Somente coordenadores e administradores');
  perform pg_temp.erro('f3', $s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f2', '2082-12-01', 'horas', null, null, 1, null)$s$, 'Somente coordenadores e administradores');
  perform pg_temp.erro('f4', $s$update public.metas set alvo = 999 where id = 'd4000000-0000-4000-8000-000000000001'$s$, 'permission denied');
  perform pg_temp.erro('f4r', $s$select public.salvar_meta('d4000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-0000000000f1', '2082-12-01', 'atendimentos', null, null, 999, null)$s$, 'Somente coordenadores e administradores');
  perform pg_temp.erro('f5', $s$delete from public.metas$s$, 'permission denied');
  perform pg_temp.erro('f5r', $s$select public.excluir_meta('d4000000-0000-4000-8000-000000000001')$s$, 'Somente coordenadores e administradores');
  if (select count(*) from public.desempenho_diario('2082-12-01', '2082-12-31') where funcionario_id <> 'a4000000-0000-4000-8000-0000000000f1') > 0 then
    raise exception 'FALHA [f6] funcionário viu desempenho de outro' using errcode = 'QA001';
  end if;
  if (select atendimentos from public.desempenho_diario('2082-12-01', '2082-12-31')) <> 2
     or (select segundos from public.desempenho_diario('2082-12-01', '2082-12-31')) <> 900
     or (select funcionario_nome from public.desempenho_diario('2082-12-01', '2082-12-31')) <> 'QA V4 F1' then
    raise exception 'FALHA [f7] diário do funcionário errado' using errcode = 'QA001';
  end if;
  if (select sum(atendimentos) from public.desempenho_horario('2082-12-01', '2082-12-31')) <> 2
     or (select count(*) from public.desempenho_horario('2082-12-01', '2082-12-31') where dia_semana = 2 and hora = 10 and atendimentos = 2) <> 1 then
    raise exception 'FALHA [f8] horário do funcionário errado' using errcode = 'QA001';
  end if;
  if pg_temp.n($s$select * from public.desempenho_diario('2082-12-01', '2082-12-31', null, 'a4000000-0000-4000-8000-0000000000f2')$s$) <> 0 then
    raise exception 'FALHA [f9] filtro por outro funcionário vazou' using errcode = 'QA001';
  end if;
  raise notice 'OK [f] funcionário: lê só as próprias metas, não grava (direto nem RPC); RPCs só com os próprios dados';
end $$;
reset role;

-- ------------------------------------------------------------------ coordenador C1 (metas via RPC na v5)
set local role authenticated;
set local request.jwt.claims = '{"sub":"a4000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$
declare t text := current_setting('v4.t'); r record; v uuid;
begin
  if (select count(*) from public.metas) <> 2
     or exists (select 1 from public.metas where id = 'd4000000-0000-4000-8000-000000000003') then
    raise exception 'FALHA [c1] coordenador leu metas erradas: %', (select array_agg(id) from public.metas) using errcode = 'QA001';
  end if;
  v := public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f2', '2082-12-17', 'atendimentos', null, null, 50, '   ');
  select * into r from public.metas where id = v;
  if r.mes <> '2082-12-01' or r.observacao is not null or r.criado_por <> 'a4000000-0000-4000-8000-0000000000c1' or not r.ativo then
    raise exception 'FALHA [c2] normalização/criado_por: %', row_to_json(r) using errcode = 'QA001';
  end if;
  perform public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f2', '2082-12-01', 'atendimentos', t::bigint, null, 10, null);
  perform pg_temp.erro('c3', $s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f2', '2082-12-31', 'atendimentos', null, null, 5, null)$s$, 'Já existe uma meta');
  perform pg_temp.erro('c3b', format($s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f2', '2082-12-02', 'atendimentos', %s, null, 5, null)$s$, t), 'Já existe uma meta');
  perform public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000c2', '2082-12-01', 'horas', null, null, 100, null);
  perform pg_temp.erro('c4', $s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000c1', '2082-12-01', 'atendimentos', null, null, 10, null)$s$, 'sua própria meta');
  perform pg_temp.erro('c5', $s$select public.salvar_meta('d4000000-0000-4000-8000-0000000000c1', 'a4000000-0000-4000-8000-0000000000c1', '2082-12-01', 'horas', null, null, 1, null)$s$, 'sua própria meta');
  perform pg_temp.erro('c6', $s$select public.excluir_meta('d4000000-0000-4000-8000-0000000000c1')$s$, 'sua própria meta');
  perform pg_temp.erro('c7', $s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f3', '2082-12-01', 'horas', null, null, 10, null)$s$, 'funcionários do seu CRAS');
  perform pg_temp.erro('c8', $s$select public.salvar_meta('d4000000-0000-4000-8000-000000000003', 'a4000000-0000-4000-8000-0000000000f3', '2082-12-01', 'atendimentos', null, null, 1, null)$s$, 'funcionários do seu CRAS');
  perform pg_temp.erro('c9', $s$select public.excluir_meta('d4000000-0000-4000-8000-000000000003')$s$, 'funcionários do seu CRAS');
  perform pg_temp.erro('c10', $s$select public.salvar_meta('d4000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-0000000000f3', '2082-12-01', 'atendimentos', null, null, 100, null)$s$, 'funcionários do seu CRAS');
  perform pg_temp.erro('c11', $s$select public.salvar_meta('d4000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-0000000000c1', '2082-12-01', 'atendimentos', null, null, 100, null)$s$, 'sua própria meta');
  perform public.salvar_meta('d4000000-0000-4000-8000-000000000001', 'a4000000-0000-4000-8000-0000000000f1', '2082-12-09', 'atendimentos', null, null, 120.5, '  ok  ');
  select * into r from public.metas where id = 'd4000000-0000-4000-8000-000000000001';
  if r.alvo <> 120.5 or r.mes <> '2082-12-01' or r.observacao <> 'ok' or r.criado_por is not null or r.created_at < '2020-01-01' then
    raise exception 'FALHA [c12] update: %', row_to_json(r) using errcode = 'QA001';
  end if;
  perform pg_temp.erro('c13', $s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f2', '2083-01-01', 'horas', null, null, 0, null)$s$, 'maior que zero');
  perform pg_temp.erro('c14', $s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f2', '2083-01-01', 'horas', null, null, 100000.01, null)$s$, 'no máximo 100000');
  perform pg_temp.erro('c15', $s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f2', '2083-01-01', 'visitas', null, null, 1, null)$s$, 'Indicador inválido');
  perform pg_temp.erro('c16', format($s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f2', '2083-01-01', 'horas', null, null, 1, %L)$s$, repeat('x', 501)), 'no máximo 500');
  perform pg_temp.erro('c17', $s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f2', null, 'horas', null, null, 1, null)$s$, 'Informe o mês');
  perform public.excluir_meta(v);
  if exists (select 1 from public.metas where id = v and ativo) or not exists (select 1 from public.metas where id = v) then
    raise exception 'FALHA [c18] excluir_meta deveria desativar (sem apagar)' using errcode = 'QA001';
  end if;
  if (select count(*) from public.desempenho_diario('2082-12-01', '2082-12-31') where cras_id <> 'c4000000-0000-4000-8000-000000000001') > 0
     or (select sum(atendimentos) from public.desempenho_diario('2082-12-01', '2082-12-31')) <> 3 then
    raise exception 'FALHA [c19] diário do coordenador errado' using errcode = 'QA001';
  end if;
  if pg_temp.n($s$select * from public.desempenho_diario('2082-12-01', '2082-12-31', 'c4000000-0000-4000-8000-000000000002')$s$) <> 0 then
    raise exception 'FALHA [c20] coordenador viu CRAS 2 via filtro' using errcode = 'QA001';
  end if;
  if (select sum(atendimentos) from public.desempenho_horario('2082-12-01', '2082-12-31')) <> 3
     or (select atendimentos from public.desempenho_horario('2082-12-01', '2082-12-31') where dia_semana = 2 and hora = 23) <> 1 then
    raise exception 'FALHA [c21] horário do coordenador errado' using errcode = 'QA001';
  end if;
  perform pg_temp.erro('p1', $s$select * from public.desempenho_diario('2082-01-01', '2083-01-02')$s$, 'O período máximo é de 366 dias.');
  perform pg_temp.erro('p2', $s$select * from public.desempenho_horario('2082-01-01', '2083-01-02')$s$, 'O período máximo é de 366 dias.');
  perform pg_temp.erro('p3', $s$select * from public.desempenho_diario('2082-12-31', '2082-12-01')$s$, 'A data final não pode ser anterior');
  perform pg_temp.erro('p4', $s$select * from public.desempenho_horario('2082-12-31', '2082-12-01')$s$, 'A data final não pode ser anterior');
  perform pg_temp.erro('p5', $s$select * from public.desempenho_diario(null, '2082-12-01')$s$, 'Informe a data inicial');
  perform * from public.desempenho_diario('2082-01-01', '2083-01-01');
  perform * from public.desempenho_horario('2080-01-01', '2080-12-31');
  raise notice 'OK [c] coordenador: metas (RPC) só do seu CRAS, não a própria, não move; validações; RPCs no escopo; limite de período';
end $$;
reset role;

-- ------------------------------------------------------------------ coordenador C2
set local role authenticated;
set local request.jwt.claims = '{"sub":"a4000000-0000-4000-8000-0000000000c3","role":"authenticated"}';
do $$
begin
  if (select count(*) from public.metas) <> 1 then raise exception 'FALHA [k1] coord C2 deveria ver só a meta de f3' using errcode = 'QA001'; end if;
  if (select sum(atendimentos) from public.desempenho_diario('2082-12-01', '2082-12-31')) <> 1
     or (select segundos from public.desempenho_diario('2082-12-01', '2082-12-31')) <> 0 then
    raise exception 'FALHA [k2] diário C2 errado' using errcode = 'QA001';
  end if;
  if (select atendimentos from public.desempenho_horario('2082-12-01', '2082-12-31') where dia_semana = 2 and hora = 17) <> 1 then
    raise exception 'FALHA [k3] horário a partir de created_at errado' using errcode = 'QA001';
  end if;
  raise notice 'OK [k] coordenador de outro CRAS isolado';
end $$;
reset role;

-- ------------------------------------------------------------------ sem o trigger: o GRANT barra (v5)
alter table public.metas disable trigger metas_antes_gravar;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a4000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$ begin
  perform pg_temp.erro('r1', $s$update public.metas set alvo = 1 where id = 'd4000000-0000-4000-8000-000000000001'$s$, 'permission denied');
  perform pg_temp.erro('r2', $s$insert into public.metas (funcionario_id, mes, indicador, alvo) values ('a4000000-0000-4000-8000-0000000000f3', '2082-12-01', 'horas', 10)$s$, 'permission denied');
  perform pg_temp.erro('r3', $s$delete from public.metas$s$, 'permission denied');
  raise notice 'OK [r] sem trigger, nem o admin escreve direto em metas (só RPC)';
end $$;
reset role;
set local request.jwt.claims = '';
alter table public.metas enable trigger metas_antes_gravar;

-- ------------------------------------------------------------------ inativo
set local role authenticated;
set local request.jwt.claims = '{"sub":"a4000000-0000-4000-8000-0000000000e1","role":"authenticated"}';
do $$
begin
  if (select count(*) from public.metas) <> 0 then raise exception 'FALHA [i1] inativo leu metas' using errcode = 'QA001'; end if;
  perform pg_temp.erro('i2', $s$select public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f2', '2082-12-01', 'horas', null, null, 1, null)$s$, 'inativo');
  perform pg_temp.erro('i3', $s$update public.metas set alvo = 1$s$, 'permission denied');
  perform pg_temp.erro('i4', $s$select public.excluir_meta('d4000000-0000-4000-8000-000000000001')$s$, 'inativo');
  if pg_temp.n($s$select * from public.desempenho_diario('2082-12-01', '2082-12-31')$s$) <> 0
     or pg_temp.n($s$select * from public.desempenho_horario('2082-12-01', '2082-12-31')$s$) <> 0 then
    raise exception 'FALHA [i5] inativo viu desempenho' using errcode = 'QA001';
  end if;
  raise notice 'OK [i] inativo sem acesso';
end $$;
reset role;

-- ------------------------------------------------------------------ admin
set local role authenticated;
set local request.jwt.claims = '{"sub":"a4000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare v uuid;
begin
  if (select count(*) from public.metas where funcionario_id::text like 'a4000000-%' and ativo) <> 5 then
    raise exception 'FALHA [a1] admin deveria ver todas: %', (select count(*) from public.metas) using errcode = 'QA001';
  end if;
  v := public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000f3', '2082-12-05', 'horas', null, null, 10, null);
  perform public.salvar_meta(null, 'a4000000-0000-4000-8000-0000000000a1', '2082-12-01', 'horas', null, null, 10, null);
  perform public.salvar_meta(v, 'a4000000-0000-4000-8000-0000000000f1', '2082-12-05', 'horas', null, null, 10, null);
  perform public.salvar_meta('d4000000-0000-4000-8000-0000000000c1', 'a4000000-0000-4000-8000-0000000000c1', '2082-12-01', 'horas', null, null, 77, null);
  if (select alvo from public.metas where id = 'd4000000-0000-4000-8000-0000000000c1') <> 77 then raise exception 'FALHA [a2]' using errcode = 'QA001'; end if;
  perform pg_temp.erro('a3', format($s$select public.salvar_meta(%L, 'a4000000-0000-4000-8000-0000000000f1', '2082-12-20', 'atendimentos', null, null, 10, null)$s$, v), 'Já existe uma meta');
  perform public.excluir_meta(v);
  if exists (select 1 from public.metas where id = v and ativo) then raise exception 'FALHA [a4]' using errcode = 'QA001'; end if;
  if (select count(distinct cras_id) from public.desempenho_diario('2082-12-01', '2082-12-31') where cras_id::text like 'c4000000-%') <> 2
     or (select sum(atendimentos) from public.desempenho_diario('2082-12-01', '2082-12-31', null, null) where cras_id::text like 'c4000000-%') <> 4 then
    raise exception 'FALHA [a5] admin deveria ver os 2 CRAS' using errcode = 'QA001';
  end if;
  if (select sum(atendimentos) from public.desempenho_horario('2082-12-01', '2082-12-31', 'c4000000-0000-4000-8000-000000000002')) <> 1
     or (select sum(atendimentos) from public.desempenho_horario('2082-12-01', '2082-12-31', null, 'a4000000-0000-4000-8000-0000000000f1')) <> 2 then
    raise exception 'FALHA [a6] filtros do horário' using errcode = 'QA001';
  end if;
  raise notice 'OK [a] admin: tudo em metas (RPC) e RPCs de desempenho';
end $$;
reset role;

-- ------------------------------------------------------------------ índice único (v5) e preservação
do $$
begin
  alter table public.metas disable trigger metas_antes_gravar;
  begin
    insert into public.metas (funcionario_id, mes, indicador, alvo) values ('a4000000-0000-4000-8000-0000000000f3', '2082-12-01', 'atendimentos', 1);
    raise exception 'FALHA [u1] índice único não barrou' using errcode = 'QA001';
  exception when unique_violation then null;
  end;
  begin
    insert into public.metas (funcionario_id, mes, indicador, alvo) values ('a4000000-0000-4000-8000-0000000000f3', '2082-12-02', 'horas', 1);
    raise exception 'FALHA [u2] check de dia 1 não barrou' using errcode = 'QA001';
  exception when check_violation then null;
  end;
  alter table public.metas enable trigger metas_antes_gravar;
  -- v4 já era ON DELETE RESTRICT em funcionario_id (o teste original esperava cascata por engano):
  -- perfil com meta não pode ser apagado (exclusão = desativar).
  begin
    delete from public.perfis where id = 'a4000000-0000-4000-8000-0000000000c1';
    raise exception 'FALHA [u3] perfil com meta foi apagado' using errcode = 'QA001';
  exception when foreign_key_violation or restrict_violation then null;
  end;
  -- excluir o usuário no Auth (Authentication > Users > Delete) também falha: a cascata
  -- auth.users -> perfis esbarra no RESTRICT de metas (c1 tem meta e nenhum atendimento).
  begin
    delete from auth.users where id = 'a4000000-0000-4000-8000-0000000000c1';
    raise exception 'FALHA [u4] usuário com meta foi excluído pelo Auth' using errcode = 'QA001';
  exception when foreign_key_violation or restrict_violation then null;
  end;
  if not exists (select 1 from auth.users where id = 'a4000000-0000-4000-8000-0000000000c1')
     or not exists (select 1 from public.metas where funcionario_id = 'a4000000-0000-4000-8000-0000000000c1') then
    raise exception 'FALHA [u5] usuário ou meta sumiu' using errcode = 'QA001';
  end if;
  raise notice 'OK [u] índice único, check, perfil com meta preservado (restrict), exclusão no Auth recusada';
end $$;

-- ------------------------------------------------------------------ grants (v5)
do $$
begin
  if has_table_privilege('anon', 'public.metas', 'select') or has_table_privilege('anon', 'public.metas', 'insert') then raise exception 'FALHA [g1]' using errcode = 'QA001'; end if;
  if has_table_privilege('authenticated', 'public.metas', 'truncate') then raise exception 'FALHA [g2]' using errcode = 'QA001'; end if;
  if not has_table_privilege('authenticated', 'public.metas', 'select')
     or has_table_privilege('authenticated', 'public.metas', 'insert')
     or has_table_privilege('authenticated', 'public.metas', 'update')
     or has_table_privilege('authenticated', 'public.metas', 'delete') then raise exception 'FALHA [g3] v5: metas só select' using errcode = 'QA001'; end if;
  if has_function_privilege('authenticated', 'public.metas_antes_gravar()', 'execute') then raise exception 'FALHA [g4]' using errcode = 'QA001'; end if;
  if has_function_privilege('anon', 'public.desempenho_diario(date,date,uuid,uuid)', 'execute') then raise exception 'FALHA [g5]' using errcode = 'QA001'; end if;
  if not has_function_privilege('authenticated', 'public.desempenho_horario(date,date,uuid,uuid)', 'execute') then raise exception 'FALHA [g6]' using errcode = 'QA001'; end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')) then raise exception 'FALHA [g7]' using errcode = 'QA001'; end if;
  if exists (select 1 from pg_proc p where p.proname in ('desempenho_diario','desempenho_horario') and (p.prosecdef or p.provolatile <> 's')) then raise exception 'FALHA [g8] RPC não é invoker/stable' using errcode = 'QA001'; end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'metas' and policyname in ('metas_insert','metas_update','metas_delete')) then raise exception 'FALHA [g9] políticas de escrita de metas ainda existem' using errcode = 'QA001'; end if;
  raise notice 'OK [g] grants v4 ajustados à v5';
end $$;


-- #############################################################################
-- PARTE B — v5: feriados, ausências, travamento, auditoria, desempenho ajustado,
--           relatório mensal, alertas, melhorias, novidades, operação, grants
-- #############################################################################
-- volta a ser "SQL Editor" (sem JWT): a fixture grava direto, como postgres
reset role;
set local request.jwt.claims = '';
create or replace function public.hoje() returns date language sql stable set search_path = '' as $f$ select date '2083-03-10' $f$;

-- ============================================================================ fixture (SQL Editor)
-- CRAS A ..0a, CRAS B ..0b. admin a1 (A), coord c1 (A), coord c3 (B), func f1 f2 f4 (A), func f3 (B),
-- coord inativo e1 (A), usuário técnico keepalive k1 (inativo, sem CRAS).
insert into public.cras (id, nome) values
  ('c5000000-0000-4000-8000-00000000000a', 'QA V5 CRAS A'),
  ('c5000000-0000-4000-8000-00000000000b', 'QA V5 CRAS B');
insert into public.tipos_atendimento (grupo, descricao, ordem, marcadores) values
  ('QA V5 GRUPO', 'QA V5 TIPO UM', 1, '{" bpc ","bpc",""}'),
  ('QA V5 GRUPO', 'QA V5 TIPO DOIS', 2, '{}'),
  ('QA V5 OUTRO', 'QA V5 TIPO TRES', 3, '{}');
select set_config('t.t1', (select id::text from public.tipos_atendimento where descricao = 'QA V5 TIPO UM'), true);
select set_config('t.t2', (select id::text from public.tipos_atendimento where descricao = 'QA V5 TIPO DOIS'), true);
select set_config('t.t3', (select id::text from public.tipos_atendimento where descricao = 'QA V5 TIPO TRES'), true);
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('00000000-0000-0000-0000-000000000000', 'a5000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'qa.v5.a1@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V5 Admin"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5000000-0000-4000-8000-0000000000c1', 'authenticated', 'authenticated', 'qa.v5.c1@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V5 Coord A"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5000000-0000-4000-8000-0000000000c3', 'authenticated', 'authenticated', 'qa.v5.c3@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V5 Coord B"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5000000-0000-4000-8000-0000000000f1', 'authenticated', 'authenticated', 'qa.v5.f1@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V5 Func Um"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5000000-0000-4000-8000-0000000000f2', 'authenticated', 'authenticated', 'qa.v5.f2@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V5 Func Dois"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5000000-0000-4000-8000-0000000000f3', 'authenticated', 'authenticated', 'qa.v5.f3@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V5 Func Tres"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5000000-0000-4000-8000-0000000000f4', 'authenticated', 'authenticated', 'qa.v5.f4@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V5 Func Quatro"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5000000-0000-4000-8000-0000000000e1', 'authenticated', 'authenticated', 'qa.v5.e1@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"QA V5 Inativo"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'a5000000-0000-4000-8000-0000000000b1', 'authenticated', 'authenticated', 'qa.v5.k1@teste.invalid', '', now(), '{"provider":"email","providers":["email"]}', '{"nome":"tecnico"}', now(), now());
update public.perfis set cras_id = 'c5000000-0000-4000-8000-00000000000a'
 where id in ('a5000000-0000-4000-8000-0000000000a1', 'a5000000-0000-4000-8000-0000000000c1', 'a5000000-0000-4000-8000-0000000000f1',
              'a5000000-0000-4000-8000-0000000000f2', 'a5000000-0000-4000-8000-0000000000f4', 'a5000000-0000-4000-8000-0000000000e1');
update public.perfis set cras_id = 'c5000000-0000-4000-8000-00000000000b'
 where id in ('a5000000-0000-4000-8000-0000000000c3', 'a5000000-0000-4000-8000-0000000000f3');
update public.perfis set papel = 'admin' where id = 'a5000000-0000-4000-8000-0000000000a1';
update public.perfis set papel = 'coordenador'
 where id in ('a5000000-0000-4000-8000-0000000000c1', 'a5000000-0000-4000-8000-0000000000c3', 'a5000000-0000-4000-8000-0000000000e1');
update public.perfis set ativo = false where id = 'a5000000-0000-4000-8000-0000000000e1';
-- passo de DEPLOY (11.11) do usuário técnico
update public.perfis set ativo = false, cras_id = null, nome = 'Sistema (keepalive)' where email = 'qa.v5.k1@teste.invalid';
-- desligar perfis de outros testes/seed para não poluir contagens globais: nenhum (seed não cria perfis)

-- Atendimentos de out/2082 (critério 154,5): f2, 150 atendimentos em dias úteis fora de 05–09/10.
insert into public.atendimentos (data, funcionario_id, cras_id, nome_rf)
select d.arr[(i % 17) + 1], 'a5000000-0000-4000-8000-0000000000f2', 'c5000000-0000-4000-8000-00000000000a', 'Fulano Teste'
  from generate_series(1, 150) as i,
       (select array_agg(g::date order by g) as arr
          from generate_series('2082-10-01'::timestamp, '2082-10-31', '1 day') g
         where extract(isodow from g) < 6 and g::date not between '2082-10-05' and '2082-10-09') d;
-- jan/2083 (mês anterior do relatório)
insert into public.atendimentos (id, data, funcionario_id, cras_id, nome_rf) values
  ('b5000000-0000-4000-8000-000000000101', '2083-01-11', 'a5000000-0000-4000-8000-0000000000f1', 'c5000000-0000-4000-8000-00000000000a', 'Fulano Teste');
-- fev/2083 (relatório mensal)
insert into public.atendimentos (id, data, funcionario_id, cras_id, nome_rf, codigo_familiar, nis, duracao_segundos) values
  ('b5000000-0000-4000-8000-000000000001', '2083-02-01', 'a5000000-0000-4000-8000-0000000000f1', 'c5000000-0000-4000-8000-00000000000a', 'Familia Um', '00012345', null, 600),
  ('b5000000-0000-4000-8000-000000000002', '2083-02-02', 'a5000000-0000-4000-8000-0000000000f1', 'c5000000-0000-4000-8000-00000000000a', 'Familia Um', '12345', '22222222222', 300),
  ('b5000000-0000-4000-8000-000000000003', '2083-02-03', 'a5000000-0000-4000-8000-0000000000f1', 'c5000000-0000-4000-8000-00000000000a', 'Familia Dois', null, '11111111111', null),
  ('b5000000-0000-4000-8000-000000000004', '2083-02-04', 'a5000000-0000-4000-8000-0000000000f2', 'c5000000-0000-4000-8000-00000000000a', 'Familia Dois', null, '11111111111', null),
  ('b5000000-0000-4000-8000-000000000005', '2083-02-05', 'a5000000-0000-4000-8000-0000000000f2', 'c5000000-0000-4000-8000-00000000000a', 'Sem Ident', null, null, null),
  ('b5000000-0000-4000-8000-000000000006', '2083-02-08', 'a5000000-0000-4000-8000-0000000000f3', 'c5000000-0000-4000-8000-00000000000b', 'Familia Tres', '999', null, null);
insert into public.atendimento_tipos (atendimento_id, tipo_id) values
  ('b5000000-0000-4000-8000-000000000001', current_setting('t.t1')::bigint),
  ('b5000000-0000-4000-8000-000000000001', current_setting('t.t2')::bigint),
  ('b5000000-0000-4000-8000-000000000002', current_setting('t.t1')::bigint),
  ('b5000000-0000-4000-8000-000000000003', current_setting('t.t3')::bigint),
  ('b5000000-0000-4000-8000-000000000004', current_setting('t.t3')::bigint),
  ('b5000000-0000-4000-8000-000000000005', current_setting('t.t3')::bigint),
  ('b5000000-0000-4000-8000-000000000006', current_setting('t.t1')::bigint),
  ('b5000000-0000-4000-8000-000000000101', current_setting('t.t3')::bigint);
-- f3 (CRAS B): 2 por dia útil de 03/02 a 02/03 (base da queda), nada de 03/03 a 09/03.
insert into public.atendimentos (data, funcionario_id, cras_id, nome_rf)
select g::date, 'a5000000-0000-4000-8000-0000000000f3', 'c5000000-0000-4000-8000-00000000000b', 'Fulano Teste'
  from generate_series('2083-02-03'::timestamp, '2083-03-02', '1 day') g, generate_series(1, 2)
 where extract(isodow from g) < 6;
-- f1: 4 por dia de 01 a 05/03 (20 até ontem; último registro em 05/03).
insert into public.atendimentos (data, funcionario_id, cras_id, nome_rf)
select g::date, 'a5000000-0000-4000-8000-0000000000f1', 'c5000000-0000-4000-8000-00000000000a', 'Fulano Teste'
  from generate_series('2083-03-01'::timestamp, '2083-03-05', '1 day') g, generate_series(1, 4);
-- correções: uma aprovada em fev (CRAS A), uma pendente desde 01/03 (CRAS A)
insert into public.solicitacoes_correcao (atendimento_id, solicitante_id, tipo, motivo, status, revisor_id, revisado_em, created_at, cras_id) values
  ('b5000000-0000-4000-8000-000000000003', 'a5000000-0000-4000-8000-0000000000f1', 'exclusao', 'Teste aprovada', 'aprovada',
   'a5000000-0000-4000-8000-0000000000a1', '2083-02-10 12:00-03', '2083-02-09 12:00-03', 'c5000000-0000-4000-8000-00000000000a'),
  ('b5000000-0000-4000-8000-000000000004', 'a5000000-0000-4000-8000-0000000000f2', 'exclusao', 'Teste pendente', 'pendente',
   null, null, '2083-03-01 09:00-03', 'c5000000-0000-4000-8000-00000000000a');
-- meta de out/2082 da f2 (SQL Editor: mês encerrado não bloqueia; auditoria com autor null)
insert into public.metas (id, funcionario_id, mes, indicador, alvo) values
  ('d5000000-0000-4000-8000-000000000010', 'a5000000-0000-4000-8000-0000000000f2', '2082-10-01', 'atendimentos', 200);
-- feriado recorrente de 2082 (para copiar_feriados_ano)
insert into public.feriados (data, descricao, abrangencia, recorrente) values ('2082-12-25', 'Natal', 'nacional', true);

do $$ begin
  perform pg_temp.ok((select marcadores from public.tipos_atendimento where descricao = 'QA V5 TIPO UM') = '{BPC}', 'fx1', 'marcadores normalizados no insert');
  perform pg_temp.ok((select autor_id is null and motivo = '(SQL Editor)' and operacao = 'insert' and encerrado
                        from public.auditoria_gestao where tabela = 'metas' and registro_id = 'd5000000-0000-4000-8000-000000000010'), 'fx2', 'auditoria do SQL Editor');
  raise notice 'OK [fx] fixture';
end $$;

-- ============================================================================ anon
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
do $$
declare t text;
begin
  foreach t in array array['feriados','ausencias','auditoria_gestao','versoes','melhorias','melhoria_eventos','melhoria_leituras','versao_leituras','registros_operacao','metas'] loop
    perform pg_temp.erro('anon-' || t, format('select count(*) from public.%I', t), 'permission denied');
  end loop;
  perform pg_temp.erro('anon-r1', $s$select public.salvar_feriado(null, '2083-04-21', 'Tiradentes', 'nacional', null, false, true)$s$, 'permission denied');
  perform pg_temp.erro('anon-r2', $s$select * from public.criar_melhoria('Titulo de teste', 'melhoria', 'outra', 'Descricao longa o bastante', 'Beneficio', 'todos', 'baixa', null, null, null)$s$, 'permission denied');
  perform pg_temp.erro('anon-r3', $s$select * from public.dias_disponiveis('2083-03-01', '2083-03-31')$s$, 'permission denied');
  perform pg_temp.erro('anon-r4', $s$select * from public.novidades_pendentes()$s$, 'permission denied');
  perform pg_temp.erro('anon-r5', $s$select public.periodo_encerrado('meta', '2083-01-01')$s$, 'permission denied');
  perform pg_temp.erro('anon-r6', $s$select * from public.alertas_gestao()$s$, 'permission denied');
  raise notice 'OK [anon] sem acesso a tabelas e RPCs da v5';
end $$;
reset role;

-- ============================================================================ usuário técnico (keepalive) e coordenador inativo
do $$ begin perform 1; end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000b1","role":"authenticated"}';
do $$
declare t text;
begin
  perform pg_temp.ok(public.hoje() = '2083-03-10', 'k0', 'hoje() deve funcionar para o keepalive');
  foreach t in array array['feriados','ausencias','auditoria_gestao','versoes','melhorias','melhoria_eventos','melhoria_leituras','versao_leituras','registros_operacao','metas','perfis','atendimentos','cras','tipos_atendimento'] loop
    if t <> 'perfis' then
      perform pg_temp.ok(pg_temp.n(format('select * from public.%I', t)) = 0, 'k-' || t, 'keepalive leu ' || t);
    end if;
  end loop;
  perform pg_temp.cod('k1', $s$select public.salvar_feriado(null, '2083-04-21', 'Tiradentes', 'nacional', null, false, true)$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.cod('k2', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-01', '2083-04-01', 'ferias', false, null)$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.cod('k3', $s$select public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-01', 'atendimentos', null, null, 10, null)$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.cod('k4', $s$select public.salvar_metas_lote('[]'::jsonb)$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.cod('k5', $s$select * from public.criar_melhoria('Titulo de teste', 'melhoria', 'outra', 'Descricao longa o bastante', 'Beneficio', 'todos', 'baixa', null, null, null)$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.cod('k6', $s$select * from public.contador_melhorias()$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.cod('k7', $s$select * from public.novidades_pendentes()$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.cod('k8', $s$select public.salvar_versao(null, 'v909', 'Titulo', 'Resumo', '{}')$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.cod('k9', $s$select public.copiar_feriados_ano(2082, 2083)$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.ok(pg_temp.n($s$select * from public.dias_disponiveis('2083-03-01', '2083-03-31')$s$) = 0, 'k10');
  perform pg_temp.ok(pg_temp.n($s$select * from public.desempenho_metas('2082-10-01', '2083-03-31')$s$) = 0, 'k11');
  perform pg_temp.ok(pg_temp.n($s$select * from public.resumo_mensal('2083-02-01')$s$) = 0, 'k12');
  perform pg_temp.ok(pg_temp.n($s$select * from public.resumo_mensal_equipe('2083-02-01')$s$) = 0, 'k13');
  perform pg_temp.ok(pg_temp.n($s$select * from public.alertas_gestao()$s$) = 0, 'k14');
  raise notice 'OK [k] usuário técnico do keepalive: só hoje(); nada de dados, toda RPC recusa ou devolve vazio';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000e1","role":"authenticated"}';
do $$
begin
  perform pg_temp.ok(pg_temp.n('select * from public.feriados') = 0 and pg_temp.n('select * from public.ausencias') = 0
                     and pg_temp.n('select * from public.versoes') = 0 and pg_temp.n('select * from public.auditoria_gestao') = 0, 'i1', 'inativo leu tabelas');
  perform pg_temp.cod('i2', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-01', '2083-04-01', 'ferias', false, null)$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.cod('i3', $s$select public.excluir_meta('d5000000-0000-4000-8000-000000000010')$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.cod('i4', $s$select public.marcar_versao_lida(1)$s$, '42501', 'Perfil inexistente ou inativo.');
  perform pg_temp.ok(pg_temp.n($s$select * from public.dias_disponiveis('2083-03-01', '2083-03-31', null, 'a5000000-0000-4000-8000-0000000000e1')$s$) = 0, 'i5', 'inativo viu os próprios dias');
  raise notice 'OK [i] coordenador inativo sem acesso';
end $$;
reset role;

-- ============================================================================ periodo_encerrado e carência (Q2)
do $$ begin
  perform pg_temp.ok(public.periodo_encerrado('meta', '2083-02-27') and not public.periodo_encerrado('meta', '2083-03-01')
                     and not public.periodo_encerrado('meta', '2083-04-15'), 'pe1');
  perform pg_temp.ok(public.periodo_encerrado('ausencia', '2083-02-27') and not public.periodo_encerrado('feriado', '2083-03-31'), 'pe2');
  perform pg_temp.ok(not public.periodo_encerrado('meta', null), 'pe3');
  perform pg_temp.cod('pe4', $s$select public.periodo_encerrado('outro', '2083-01-01')$s$, 'P0001', 'Tipo de período inválido.');
end $$;
create or replace function public.hoje() returns date language sql stable set search_path = '' as $f$ select date '2083-03-05' $f$;
do $$ begin
  perform pg_temp.ok(not public.periodo_encerrado('feriado', '2083-02-10') and not public.periodo_encerrado('ausencia', '2083-02-28'), 'pe5', 'dia 5: ausência/feriado de fev ainda abertos');
  perform pg_temp.ok(public.periodo_encerrado('meta', '2083-02-10'), 'pe6', 'meta de fev fecha no dia 1');
  perform pg_temp.ok(public.periodo_encerrado('ausencia', '2083-01-31'), 'pe7');
end $$;
-- carência na prática: no dia 05/03 o coordenador ainda registra (e cancela) ausência de fevereiro
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$
declare v uuid;
begin
  v := public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-22', '2083-02-22', 'outro', false, 'atraso');
  perform public.desativar_ausencia(v);
  perform pg_temp.cod('pe8', $s$select public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-01', 'horas', null, null, 10, null)$s$, '42501', 'Mês encerrado: somente o administrador pode alterar, informando o motivo.');
  raise notice 'OK [pe] carência até o dia 5 para ausências; metas fecham no dia 1';
end $$;
reset role;
create or replace function public.hoje() returns date language sql stable set search_path = '' as $f$ select date '2083-03-06' $f$;
do $$ begin perform pg_temp.ok(public.periodo_encerrado('ausencia', '2083-02-28') and public.periodo_encerrado('feriado', '2083-02-01'), 'pe9', 'dia 6: fev encerrado'); end $$;
create or replace function public.hoje() returns date language sql stable set search_path = '' as $f$ select date '2083-03-10' $f$;

-- ============================================================================ feriados
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$ begin
  perform pg_temp.cod('fe1', $s$select public.salvar_feriado(null, '2083-04-21', 'Tiradentes', 'nacional', null, false, true)$s$, '42501', 'Somente administradores cadastram feriados.');
  perform pg_temp.cod('fe2', $s$select public.copiar_feriados_ano(2082, 2083)$s$, '42501', 'Somente administradores cadastram feriados.');
  perform pg_temp.ok(pg_temp.n('select * from public.feriados') >= 1, 'fe3', 'coordenador deveria ler feriados');
  perform pg_temp.erro('fe4', $s$insert into public.feriados (data, descricao, abrangencia) values ('2083-04-22', 'xx direto', 'municipal')$s$, 'permission denied');
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$ begin
  perform pg_temp.cod('fe5', $s$select public.desativar_feriado(1)$s$, '42501', 'Somente administradores cadastram feriados.');
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare v bigint; v2 bigint; r record;
begin
  v := public.salvar_feriado(null, '2083-04-21', '  Tiradentes  ', 'nacional', null, false, true);
  select * into r from public.feriados where id = v;
  perform pg_temp.ok(r.descricao = 'Tiradentes' and r.criado_por = 'a5000000-0000-4000-8000-0000000000a1' and r.ativo, 'fe6', row_to_json(r)::text);
  perform pg_temp.cod('fe7', $s$select public.salvar_feriado(null, '2083-04-21', 'Repetido', 'nacional', null, false, false)$s$, '23505', 'Já existe feriado nesta data para este CRAS.');
  -- mesmo dia, só para o CRAS A: permitido (outra chave)
  v2 := public.salvar_feriado(null, '2083-04-21', 'Ponto local', 'ponto_facultativo', 'c5000000-0000-4000-8000-00000000000a', false, false);
  perform public.desativar_feriado(v2);
  perform pg_temp.cod('fe8', format('select public.desativar_feriado(%s)', v2), 'P0001', 'Feriado não encontrado.');
  perform pg_temp.cod('fe9', $s$select public.salvar_feriado(999999, '2083-04-22', 'Inexistente', 'nacional', null, false, false)$s$, 'P0001', 'Feriado não encontrado.');
  perform pg_temp.cod('fe10', $s$select public.salvar_feriado(null, '2083-04-22', 'xy', 'nacional', null, false, false)$s$, 'P0001', 'de 3 a 120 caracteres');
  perform pg_temp.cod('fe11', $s$select public.salvar_feriado(null, '2083-04-22', 'Feriado X', 'mundial', null, false, false)$s$, 'P0001', 'Abrangência inválida');
  perform pg_temp.cod('fe12', $s$select public.salvar_feriado(null, null, 'Feriado X', 'nacional', null, false, false)$s$, 'P0001', 'Informe a data do feriado.');
  -- meio período só no CRAS A (01/04) — usado em dias_disponiveis
  perform public.salvar_feriado(null, '2083-04-01', 'Meio expediente', 'municipal', 'c5000000-0000-4000-8000-00000000000a', true, false);
  -- mês encerrado (jan/2083 em 10/03): sem motivo / motivo curto / com motivo
  perform pg_temp.cod('fe13', $s$select public.salvar_feriado(null, '2083-01-20', 'Padroeiro', 'municipal', null, false, true)$s$, 'P0001', 'Informe o motivo (10 a 500 caracteres) para alterar dados de mês encerrado.');
  perform pg_temp.cod('fe14', $s$select public.salvar_feriado(null, '2083-01-20', 'Padroeiro', 'municipal', null, false, true, 'curto')$s$, 'P0001', 'Informe o motivo (10 a 500 caracteres)');
  v := public.salvar_feriado(null, '2083-01-20', 'Padroeiro', 'municipal', null, false, true, 'Feriado esquecido no cadastro');
  select * into r from public.auditoria_gestao where tabela = 'feriados' and registro_id = v::text;
  perform pg_temp.ok(r.encerrado and r.motivo = 'Feriado esquecido no cadastro' and r.autor_id = 'a5000000-0000-4000-8000-0000000000a1'
                     and r.cras_id is null and r.mes_ref = '2083-01-01' and r.operacao = 'insert', 'fe15', row_to_json(r)::text);
  -- mover feriado de mês aberto para mês encerrado também exige motivo
  perform pg_temp.cod('fe16', format($s$select public.salvar_feriado(%s, '2083-02-10', 'Tiradentes', 'nacional', null, false, true)$s$,
                                     (select id from public.feriados where data = '2083-04-21' and ativo and cras_id is null)), 'P0001', 'Informe o motivo');
  -- copiar_feriados_ano: só recorrentes e ativos; repetir não duplica
  perform pg_temp.ok(public.copiar_feriados_ano(2082, 2083) = 1, 'fe17', 'deveria copiar só o Natal');
  perform pg_temp.ok(exists (select 1 from public.feriados where data = '2083-12-25' and recorrente and ativo), 'fe18');
  perform pg_temp.ok(public.copiar_feriados_ano(2082, 2083) = 0, 'fe19', 'segunda cópia não pode duplicar');
  perform pg_temp.cod('fe20', $s$select public.copiar_feriados_ano(2083, 2083)$s$, 'P0001', 'devem ser diferentes');
  perform pg_temp.cod('fe21', $s$select public.copiar_feriados_ano(1500, 2083)$s$, 'P0001', 'Ano inválido.');
  raise notice 'OK [fe] feriados: só admin, duplicidade 23505, por CRAS, desativar, validações, mês encerrado com motivo, cópia anual';
end $$;
reset role;

-- ============================================================================ ausências
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare v uuid;
begin
  -- AUS1 f1 15–19/02 férias; AUS2 f2 licença 20/02–31/03 (fevereiro encerrado: admin com motivo)
  perform pg_temp.cod('au0', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-15', '2083-02-19', 'ferias', false, null)$s$, 'P0001', 'Informe o motivo (10 a 500 caracteres)');
  perform set_config('t.aus1', public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-15', '2083-02-19', 'ferias', false, null, 'Férias informadas pelo RH')::text, true);
  perform set_config('t.aus2', public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f2', '2083-02-20', '2083-03-31', 'licenca', false, 'Licença prêmio', 'Portaria publicada com atraso')::text, true);
  perform set_config('t.aus3', public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f4', '2083-02-24', '2083-03-12', 'ferias', false, null, 'Férias informadas pelo RH')::text, true);
  -- admin registra a ausência do coordenador (Q3)
  perform public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000c1', '2083-04-12', '2083-04-12', 'capacitacao', false, 'Reunião regional');
  perform pg_temp.ok((select encerrado and motivo = 'Portaria publicada com atraso' from public.auditoria_gestao
                       where tabela = 'ausencias' and registro_id = current_setting('t.aus2')), 'au1');
  raise notice 'OK [au-a] admin registra ausências (mês encerrado com motivo; do coordenador também)';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$
declare v uuid; r record;
begin
  -- meio período (05/04) da f1: usado em dias_disponiveis
  v := public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-05', '2083-04-05', 'capacitacao', true, '  Curso  ');
  select * into r from public.ausencias where id = v;
  perform pg_temp.ok(r.observacao = 'Curso' and r.meio_periodo and r.criado_por = 'a5000000-0000-4000-8000-0000000000c1', 'au2', row_to_json(r)::text);
  perform pg_temp.cod('au3', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f3', '2083-04-06', '2083-04-06', 'ferias', false, null)$s$, '42501', 'Só é possível registrar ausências de servidores do seu CRAS.');
  perform pg_temp.cod('au4', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000c1', '2083-04-06', '2083-04-06', 'ferias', false, null)$s$, '42501', 'A sua própria ausência deve ser registrada pelo administrador.');
  perform pg_temp.cod('au5', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-06', '2083-04-06', 'saude', false, 'atestado')$s$, 'P0001', 'Não informe diagnóstico ou CID: para atestado, deixe a observação em branco.');
  perform pg_temp.cod('au6', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-06', '2083-04-06', 'outro', false, 'CID F32')$s$, 'P0001', 'Não informe diagnóstico ou CID');
  perform pg_temp.cod('au7', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-06', '2083-04-06', 'outro', false, 'consulta j45.0 no posto')$s$, 'P0001', 'Não informe diagnóstico ou CID');
  perform pg_temp.cod('au8', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-06', '2083-04-07', 'outro', true, null)$s$, 'P0001', 'Meio período só vale para um único dia.');
  perform pg_temp.cod('au9', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-05', '2083-04-09', 'ferias', false, null)$s$, 'P0001', 'Já existe ausência ativa que se sobrepõe a este período.');
  perform pg_temp.cod('au10', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-09', '2083-04-06', 'ferias', false, null)$s$, 'P0001', 'A data final não pode ser anterior à data inicial.');
  perform pg_temp.cod('au11', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-05-01', '2084-05-03', 'licenca', false, null)$s$, 'P0001', 'O período máximo é de 366 dias.');
  perform pg_temp.cod('au12', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-06', '2083-04-06', 'doenca', false, null)$s$, 'P0001', 'Categoria de ausência inválida.');
  perform pg_temp.cod('au13', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-04-06', '2083-04-06', 'outro', false, repeat('a', 201))$s$, 'P0001', 'no máximo 200 caracteres');
  perform pg_temp.cod('au14', format($s$select public.salvar_ausencia(%L, 'a5000000-0000-4000-8000-0000000000f2', '2083-04-05', '2083-04-05', 'capacitacao', true, null)$s$, v), 'P0001', 'Não é possível trocar o servidor');
  -- mês encerrado (fev em 10/03)
  perform pg_temp.cod('au15', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-22', '2083-02-22', 'outro', false, null)$s$, '42501', 'Mês encerrado: somente o administrador pode alterar, informando o motivo.');
  perform pg_temp.cod('au16', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-22', '2083-02-22', 'outro', false, null, 'Motivo bem explicado aqui')$s$, '42501', 'Mês encerrado');
  -- AUS3 atravessa fev→mar: encurtar o fim (só dias de março) é permitido; mexer no início ou cancelar, não.
  perform public.salvar_ausencia(current_setting('t.aus3')::uuid, null, '2083-02-24', '2083-03-11', 'ferias', false, null);
  perform pg_temp.ok((select fim from public.ausencias where id = current_setting('t.aus3')::uuid) = '2083-03-11', 'au17');
  perform pg_temp.cod('au18', format($s$select public.salvar_ausencia(%L, null, '2083-02-25', '2083-03-11', 'ferias', false, null)$s$, current_setting('t.aus3')), '42501', 'Mês encerrado');
  perform pg_temp.cod('au19', format($s$select public.salvar_ausencia(%L, null, '2083-02-24', '2083-03-11', 'licenca', false, null)$s$, current_setting('t.aus3')), '42501', 'Mês encerrado');
  perform pg_temp.cod('au20', format($s$select public.desativar_ausencia(%L)$s$, current_setting('t.aus3')), '42501', 'Mês encerrado');
  -- só a observação de uma ausência de mês encerrado: nenhum dia muda => permitido
  perform public.salvar_ausencia(current_setting('t.aus1')::uuid, null, '2083-02-15', '2083-02-19', 'ferias', false, 'Período aquisitivo 2082');
  perform pg_temp.cod('au21', $s$select public.desativar_ausencia('00000000-0000-4000-8000-000000000000')$s$, 'P0001', 'Ausência não encontrada.');
  perform pg_temp.erro('au22', $s$update public.ausencias set fim = fim + 1$s$, 'permission denied');
  -- leitura: coordenador vê as do seu CRAS (inclusive a própria), não as do B
  perform pg_temp.ok(exists (select 1 from public.ausencias where funcionario_id = 'a5000000-0000-4000-8000-0000000000c1'), 'au23', 'coordenador deveria ver a própria');
  raise notice 'OK [au-c] coordenador: só seu CRAS, não a própria (Q3), CID recusado, sobreposição, meio período, mês encerrado (dias alterados)';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f2","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n($s$select * from public.ausencias where funcionario_id = 'a5000000-0000-4000-8000-0000000000f1'$s$) = 0, 'au24', 'F2 viu ausência de F1');
  perform pg_temp.ok(pg_temp.n('select * from public.ausencias') = 1, 'au25', 'F2 deveria ver só a própria');
  perform pg_temp.cod('au26', $s$select public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f2', '2083-04-06', '2083-04-06', 'ferias', false, null)$s$, '42501', 'Somente coordenadores e administradores registram ausências.');
  perform pg_temp.cod('au27', format($s$select public.desativar_ausencia(%L)$s$, current_setting('t.aus2')), '42501', 'Somente coordenadores e administradores registram ausências.');
  raise notice 'OK [au-f] funcionário só lê as próprias ausências e não grava';
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c3","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n($s$select * from public.ausencias a join public.perfis p on p.id = a.funcionario_id$s$) = 0
                     and pg_temp.n('select * from public.ausencias') = 0, 'au28', 'coordenador B viu ausências do A');
  perform pg_temp.cod('au29', format($s$select public.desativar_ausencia(%L)$s$, current_setting('t.aus1')), '42501', 'Só é possível registrar ausências de servidores do seu CRAS.');
  raise notice 'OK [au-k] coordenador de outro CRAS isolado';
end $$;
reset role;

-- ============================================================================ metas (RPC, grupo, índice, mês encerrado, lote)
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$
declare v uuid; v2 uuid; n bigint;
begin
  perform set_config('t.mf1', public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-03-01', 'atendimentos', null, null, 100, null)::text, true);
  perform public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f2', '2083-03-01', 'atendimentos', null, null, 100, null);
  v := public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-03-01', 'atendimentos', null, 'qa v5 grupo', 30, null);
  perform pg_temp.ok((select grupo from public.metas where id = v) = 'QA V5 GRUPO', 'm1', 'grupo deveria ter a grafia oficial');
  perform pg_temp.cod('m2', $s$select public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-03-01', 'atendimentos', null, ' QA V5 GRUPO ', 5, null)$s$, '23505', 'Já existe uma meta deste indicador (e tipo/grupo) para este funcionário neste mês.');
  perform pg_temp.cod('m3', format($s$select public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-03-01', 'atendimentos', %s, 'QA V5 GRUPO', 5, null)$s$, current_setting('t.t1')), 'P0001', 'Escolha um tipo OU um grupo, não os dois.');
  perform pg_temp.cod('m4', $s$select public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-03-01', 'atendimentos', null, 'NAO EXISTE', 5, null)$s$, 'P0001', 'Grupo inexistente.');
  -- excluir = desativar; a mesma chave pode ser criada de novo (índice parcial where ativo)
  perform public.excluir_meta(v);
  perform pg_temp.ok((select not ativo from public.metas where id = v), 'm5');
  v2 := public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-03-01', 'atendimentos', null, 'QA V5 GRUPO', 40, null);
  perform pg_temp.cod('m6', format('select public.excluir_meta(%L)', v), 'P0001', 'Meta não encontrada.');
  perform pg_temp.cod('m7', format($s$select public.salvar_meta(%L, 'a5000000-0000-4000-8000-0000000000f1', '2083-03-01', 'atendimentos', null, 'QA V5 GRUPO', 41, null)$s$, v), 'P0001', 'Meta não encontrada.');
  -- mês encerrado (fev) para coordenador
  perform pg_temp.cod('m8', $s$select public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-01', 'atendimentos', null, null, 50, null)$s$, '42501', 'Mês encerrado: somente o administrador pode alterar, informando o motivo.');
  perform pg_temp.cod('m9', $s$select public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-01', 'atendimentos', null, null, 50, null, 'Motivo longo o bastante')$s$, '42501', 'Mês encerrado');
  -- mover meta aberta para mês encerrado
  perform pg_temp.cod('m10', format($s$select public.salvar_meta(%L, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-01', 'atendimentos', null, 'QA V5 GRUPO', 40, null)$s$, v2), '42501', 'Mês encerrado');
  -- lote: tudo ou nada
  perform pg_temp.ok(public.salvar_metas_lote('[{"funcionario_id":"a5000000-0000-4000-8000-0000000000f1","mes":"2083-04-01","indicador":"atendimentos","alvo":100},
                                               {"funcionario_id":"a5000000-0000-4000-8000-0000000000f4","mes":"2083-04-01","indicador":"atendimentos","alvo":90,"observacao":"lote"}]') = 2, 'm11');
  select count(*) into n from public.metas;
  perform pg_temp.cod('m12', $s$select public.salvar_metas_lote('[{"funcionario_id":"a5000000-0000-4000-8000-0000000000f2","mes":"2083-04-01","indicador":"atendimentos","alvo":100},
                                                                  {"funcionario_id":"a5000000-0000-4000-8000-0000000000f1","mes":"2083-04-15","indicador":"atendimentos","alvo":100}]')$s$, '23505', 'Já existe uma meta');
  perform pg_temp.cod('m13', $s$select public.salvar_metas_lote('[{"funcionario_id":"a5000000-0000-4000-8000-0000000000f2","mes":"2083-05-01","indicador":"atendimentos","alvo":100},
                                                                  {"funcionario_id":"a5000000-0000-4000-8000-0000000000c1","mes":"2083-05-01","indicador":"atendimentos","alvo":100}]')$s$, '42501', 'Você não pode definir a sua própria meta.');
  perform pg_temp.cod('m14', $s$select public.salvar_metas_lote('[{"funcionario_id":"xyz","mes":"2083-05-01","indicador":"atendimentos","alvo":100}]')$s$, 'P0001', 'Meta inválida na posição 1 do lote.');
  perform pg_temp.cod('m15', format('select public.salvar_metas_lote(%L::jsonb)', (select jsonb_agg(jsonb_build_object('funcionario_id', 'a5000000-0000-4000-8000-0000000000f2', 'mes', '2083-06-01', 'indicador', 'horas', 'alvo', 1)) from generate_series(1, 501))), 'P0001', 'Envie de 1 a 500 metas.');
  perform pg_temp.cod('m16', $s$select public.salvar_metas_lote('[{"funcionario_id":"a5000000-0000-4000-8000-0000000000f2","mes":"2083-02-01","indicador":"atendimentos","alvo":100}]')$s$, '42501', 'Mês encerrado');
  perform pg_temp.ok((select count(*) from public.metas) = n, 'm17', 'lote com erro deixou metas gravadas');
  perform pg_temp.cod('m18', $s$select public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f3', '2083-04-01', 'atendimentos', null, null, 10, null)$s$, '42501', 'Só é possível definir metas para funcionários do seu CRAS.');
  perform pg_temp.cod('m19', $s$select public.excluir_meta('d5000000-0000-4000-8000-000000000010')$s$, '42501', 'Mês encerrado');
  raise notice 'OK [m-c] metas por RPC: grupo normalizado, tipo×grupo, duplicidade 23505, desativar e recriar, mês encerrado, lote tudo-ou-nada';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare v uuid; r record;
begin
  perform pg_temp.cod('m20', $s$select public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-01', 'atendimentos', null, null, 50, null)$s$, 'P0001', 'Informe o motivo (10 a 500 caracteres) para alterar dados de mês encerrado.');
  perform pg_temp.cod('m21', $s$select public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-01', 'atendimentos', null, null, 50, null, 'curto')$s$, 'P0001', 'Informe o motivo');
  perform pg_temp.cod('m22', format($s$select public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-01', 'atendimentos', null, null, 50, null, %L)$s$, repeat('x', 501)), 'P0001', 'no máximo 500 caracteres');
  v := public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-01', 'atendimentos', null, null, 50, null, 'Meta acordada em reunião de fevereiro');
  perform set_config('t.mfev', v::text, true);
  select * into r from public.auditoria_gestao where tabela = 'metas' and registro_id = v::text;
  perform pg_temp.ok(r.encerrado and r.motivo = 'Meta acordada em reunião de fevereiro' and r.autor_id = 'a5000000-0000-4000-8000-0000000000a1'
                     and r.cras_id = 'c5000000-0000-4000-8000-00000000000a' and r.mes_ref = '2083-02-01' and r.antes is null and r.depois ->> 'alvo' = '50.00', 'm23', row_to_json(r)::text);
  -- admin define a meta do coordenador e a própria
  perform public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000c1', '2083-04-01', 'atendimentos', null, null, 60, null);
  perform public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000a1', '2083-04-01', 'horas', null, null, 60, null);
  -- update/desativar geram auditoria
  perform public.salvar_meta(current_setting('t.mf1')::uuid, 'a5000000-0000-4000-8000-0000000000f1', '2083-03-01', 'atendimentos', null, null, 100, 'ajuste');
  perform pg_temp.ok((select string_agg(operacao, ',' order by id) from public.auditoria_gestao where tabela = 'metas' and registro_id = current_setting('t.mf1')) = 'insert,update', 'm24');
  perform pg_temp.erro('m25', $s$insert into public.metas (funcionario_id, mes, indicador, alvo) values ('a5000000-0000-4000-8000-0000000000f1', '2083-07-01', 'horas', 1)$s$, 'permission denied');
  raise notice 'OK [m-a] admin: mês encerrado só com motivo (10..500), auditoria com antes/depois/motivo/autor';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$ begin
  perform pg_temp.cod('m26', $s$select public.salvar_metas_lote('[{"funcionario_id":"a5000000-0000-4000-8000-0000000000f1","mes":"2083-05-01","indicador":"atendimentos","alvo":1}]')$s$, '42501', 'Somente coordenadores e administradores podem definir metas.');
  perform pg_temp.ok(pg_temp.n($s$select * from public.metas where funcionario_id <> 'a5000000-0000-4000-8000-0000000000f1'$s$) = 0, 'm27');
  raise notice 'OK [m-f] funcionário não grava metas';
end $$;
reset role;

do $$ begin
  perform pg_temp.ok(exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'metas_unica_v5_idx'
                              and indexdef ilike '%coalesce(grupo%' and indexdef like '%WHERE ativo%'), 'ix1', 'metas_unica_v5_idx');
  perform pg_temp.ok(not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'metas_unica_idx'), 'ix2', 'índice antigo deveria ter saído');
  alter table public.metas disable trigger metas_antes_gravar;
  begin
    insert into public.metas (funcionario_id, mes, indicador, grupo, alvo) values ('a5000000-0000-4000-8000-0000000000f1', '2083-03-01', 'atendimentos', 'QA V5 GRUPO', 1);
    raise exception 'FALHA [ix3] índice v5 não barrou duplicata ativa' using errcode = 'QA001';
  exception when unique_violation then null;
  end;
  insert into public.metas (funcionario_id, mes, indicador, grupo, alvo, ativo) values ('a5000000-0000-4000-8000-0000000000f1', '2083-03-01', 'atendimentos', 'QA V5 GRUPO', 1, false);
  begin
    insert into public.metas (funcionario_id, mes, indicador, tipo_id, grupo, alvo) values ('a5000000-0000-4000-8000-0000000000f1', '2083-08-01', 'atendimentos', current_setting('t.t1')::bigint, 'QA V5 GRUPO', 1);
    raise exception 'FALHA [ix4] check tipo ou grupo não barrou' using errcode = 'QA001';
  exception when check_violation then null;
  end;
  alter table public.metas enable trigger metas_antes_gravar;
  raise notice 'OK [ix] índice único v5 (parcial, com grupo) e check tipo/grupo';
end $$;

-- ============================================================================ auditoria imutável + RLS
do $$ begin
  perform pg_temp.erro('ag1', 'update public.auditoria_gestao set motivo = $x$x$x$', 'A auditoria da gestão não pode ser alterada nem apagada.');
  perform pg_temp.erro('ag2', 'delete from public.auditoria_gestao', 'A auditoria da gestão não pode ser alterada nem apagada.');
  perform pg_temp.erro('ag3', 'truncate public.auditoria_gestao', 'O histórico não pode ser apagado.');
  perform pg_temp.ok(not has_table_privilege('authenticated', 'public.auditoria_gestao', 'insert')
                     and not has_table_privilege('authenticated', 'public.auditoria_gestao', 'update')
                     and not has_table_privilege('authenticated', 'public.auditoria_gestao', 'delete'), 'ag4');
  raise notice 'OK [ag] auditoria imutável (nem o superusuário altera/apaga sem desligar o trigger)';
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n('select * from public.auditoria_gestao') > 0
                     and pg_temp.n($s$select * from public.auditoria_gestao where cras_id is distinct from 'c5000000-0000-4000-8000-00000000000a'$s$) = 0, 'ag5', 'coordenador A');
  perform pg_temp.erro('ag6', 'delete from public.auditoria_gestao', 'permission denied');
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c3","role":"authenticated"}';
do $$ begin perform pg_temp.ok(pg_temp.n($s$select * from public.auditoria_gestao where cras_id = 'c5000000-0000-4000-8000-00000000000a'$s$) = 0, 'ag7'); end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$ begin perform pg_temp.ok(pg_temp.n('select * from public.auditoria_gestao') = 0, 'ag8', 'funcionário leu auditoria'); end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n('select * from public.auditoria_gestao where cras_id is null') > 0, 'ag9', 'admin vê feriado geral');
  raise notice 'OK [ag-rls] auditoria: admin tudo; coordenador só o seu CRAS; funcionário nada';
end $$;
reset role;

-- ============================================================================ dias_disponiveis / desempenho_metas
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare r record;
begin
  -- critério G-E1: 200 × 17/22 = 154,55; "5 dias (Férias)"; out/2082 fechado: 150 ⇒ 97,1% ⇒ atencao.
  -- (ausência de out/2082 via SQL Editor seria igual; aqui o admin registra com motivo)
  perform public.salvar_ausencia(null, 'a5000000-0000-4000-8000-0000000000f2', '2082-10-05', '2082-10-09', 'ferias', false, null, 'Lançamento retroativo autorizado');
  select * into r from public.desempenho_metas('2082-10-01', '2082-10-31', null, 'a5000000-0000-4000-8000-0000000000f2');
  perform pg_temp.ok(r.dias_disponiveis_periodo = 17 and r.dias_uteis_mes = 22 and r.dias_disponiveis_mes = 17 and r.alvo_ajustado = 154.55
                     and r.dias_ausencia_periodo = 5 and r.ausencias_resumo = '5 dias (Férias)' and r.realizado = 150
                     and r.percentual = 97.1 and r.status = 'atencao' and r.projecao is null and r.funcionario_nome = 'QA V5 Func Dois'
                     and r.cras_nome = 'QA V5 CRAS A', 'd1', row_to_json(r)::text);
  -- período parcial (01–16/10): disponíveis 7 (1,2 e 12–16), alvo 200×7/22 = 63,64
  select * into r from public.desempenho_metas('2082-10-01', '2082-10-16', null, 'a5000000-0000-4000-8000-0000000000f2');
  perform pg_temp.ok(r.dias_disponiveis_periodo = 7 and r.alvo_ajustado = 63.64 and r.dias_disponiveis_mes = 17, 'd2', row_to_json(r)::text);
  -- G-E2: feriado 20/01/2083 => 21 úteis viram 20 (base) e o dia fica indisponível
  perform pg_temp.ok((select sum(base) = 20 and sum(disponivel) = 20 from public.dias_disponiveis('2083-01-01', '2083-01-31', null, 'a5000000-0000-4000-8000-0000000000f1')), 'd3');
  perform pg_temp.ok((select feriado = 'Padroeiro' and disponivel = 0 and util from public.dias_disponiveis('2083-01-20', '2083-01-20', null, 'a5000000-0000-4000-8000-0000000000f1')), 'd4');
  -- meio período: feriado meio expediente só CRAS A (01/04) e ausência meio período da f1 (05/04)
  perform pg_temp.ok((select string_agg(disponivel::text, ',' order by dia) from public.dias_disponiveis('2083-04-01', '2083-04-05', null, 'a5000000-0000-4000-8000-0000000000f1')) = '0.5,1.0,0.0,0.0,0.5', 'd5',
                     (select string_agg(disponivel::text, ',' order by dia) from public.dias_disponiveis('2083-04-01', '2083-04-05', null, 'a5000000-0000-4000-8000-0000000000f1')));
  perform pg_temp.ok((select disponivel = 1 and feriado is null from public.dias_disponiveis('2083-04-01', '2083-04-01', null, 'a5000000-0000-4000-8000-0000000000f3')), 'd6', 'feriado do CRAS A não vale para o B');
  perform pg_temp.ok((select ausencia = 'capacitacao' from public.dias_disponiveis('2083-04-05', '2083-04-05', null, 'a5000000-0000-4000-8000-0000000000f1')), 'd7');
  -- mês corrente (mar/2083, hoje 10/03): f1 20 até ontem em 7 dias ⇒ projeção 65,7 < 90 ⇒ em_risco
  select * into r from public.desempenho_metas('2083-03-01', '2083-03-31', null, 'a5000000-0000-4000-8000-0000000000f1') where grupo is null;
  perform pg_temp.ok(r.alvo_ajustado = 100 and r.realizado = 20 and r.projecao = 65.7 and r.status = 'em_risco' and r.dias_disponiveis_mes = 23, 'd8', row_to_json(r)::text);
  -- f2 de licença o mês todo ⇒ sem_dias
  select * into r from public.desempenho_metas('2083-03-01', '2083-03-31', null, 'a5000000-0000-4000-8000-0000000000f2');
  perform pg_temp.ok(r.alvo_ajustado = 0 and r.status = 'sem_dias' and r.percentual is null and r.ausencias_resumo = '23 dias (Licença)', 'd9', row_to_json(r)::text);
  -- meta por grupo conta atendimentos distintos com algum tipo do grupo (fev: at1 com 2 tipos conta 1)
  perform public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-01', 'atendimentos', null, 'QA V5 GRUPO', 10, null, 'Meta de grupo para o teste');
  perform public.salvar_meta(null, 'a5000000-0000-4000-8000-0000000000f1', '2083-02-01', 'horas', null, null, 10, null, 'Meta de horas para o teste');
  perform pg_temp.ok((select realizado from public.desempenho_metas('2083-02-01', '2083-02-28', null, 'a5000000-0000-4000-8000-0000000000f1') where grupo = 'QA V5 GRUPO') = 2, 'd10');
  perform pg_temp.ok((select realizado from public.desempenho_metas('2083-02-01', '2083-02-28', null, 'a5000000-0000-4000-8000-0000000000f1') where indicador = 'horas') = 0.25, 'd11', 'horas = 900 s');
  -- meta desativada não aparece; período > 366 recusado; vários meses = uma linha por mês
  perform pg_temp.ok(pg_temp.n($s$select * from public.desempenho_metas('2083-03-01', '2083-03-31', null, 'a5000000-0000-4000-8000-0000000000f1')$s$) = 2, 'd12');
  perform pg_temp.cod('d13', $s$select * from public.desempenho_metas('2082-01-01', '2083-01-02')$s$, 'P0001', 'O período máximo é de 366 dias.');
  perform pg_temp.cod('d14', $s$select * from public.dias_disponiveis('2082-01-01', '2083-01-02')$s$, 'P0001', 'O período máximo é de 366 dias.');
  perform pg_temp.ok(pg_temp.n($s$select * from public.desempenho_metas('2082-10-15', '2083-04-30', null, 'a5000000-0000-4000-8000-0000000000f1')$s$) >= 5, 'd15');
  raise notice 'OK [d] dias_disponiveis e desempenho_metas: 154,55 / 17 dias / "5 dias (Férias)", feriados (inclusive por CRAS e meio período), projeção, em_risco, sem_dias, grupo, horas';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f2","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok((select alvo_ajustado from public.desempenho_metas('2082-10-01', '2082-10-31')) = 154.55, 'd16', 'Minha meta (F2) deveria mostrar 154,55');
  perform pg_temp.ok(pg_temp.n($s$select * from public.desempenho_metas('2083-02-01', '2083-04-30') where funcionario_id <> 'a5000000-0000-4000-8000-0000000000f2'$s$) = 0, 'd17');
  perform pg_temp.ok(pg_temp.n($s$select * from public.dias_disponiveis('2083-03-01', '2083-03-31') where funcionario_id <> 'a5000000-0000-4000-8000-0000000000f2'$s$) = 0, 'd18');
  perform pg_temp.ok(pg_temp.n($s$select * from public.dias_disponiveis('2083-03-01', '2083-03-31', null, 'a5000000-0000-4000-8000-0000000000f1')$s$) = 0, 'd19');
  perform pg_temp.ok(pg_temp.n($s$select * from public.alertas_gestao()$s$) = 0, 'd20', 'funcionário não recebe alertas');
  raise notice 'OK [d-f] funcionário só vê o próprio desempenho e disponibilidade';
end $$;
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c3","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n($s$select * from public.desempenho_metas('2082-10-01', '2083-04-30')$s$) = 0, 'd21', 'coord B viu metas do A');
  perform pg_temp.ok(pg_temp.n($s$select * from public.dias_disponiveis('2083-03-01', '2083-03-31') where funcionario_id not in ('a5000000-0000-4000-8000-0000000000c3','a5000000-0000-4000-8000-0000000000f3')$s$) = 0, 'd22');
end $$;
reset role;

-- ============================================================================ resumo_mensal (famílias distintas)
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare r record;
begin
  select * into r from public.resumo_mensal('2083-02-15', 'c5000000-0000-4000-8000-00000000000a') where nivel = 'total' and mes = '2083-02-01';
  perform pg_temp.ok(r.atendimentos = 5 and r.familias = 2 and r.sem_identificacao = 1 and r.segundos = 900 and r.com_tempo = 2, 'rm1', row_to_json(r)::text);
  select * into r from public.resumo_mensal('2083-02-01', 'c5000000-0000-4000-8000-00000000000a') where nivel = 'grupo' and mes = '2083-02-01' and grupo = 'QA V5 GRUPO';
  perform pg_temp.ok(r.atendimentos = 2 and r.familias = 1 and r.segundos = 900 and r.com_tempo = 2, 'rm2', 'atendimento com 2 tipos do grupo conta 1: ' || row_to_json(r)::text);
  select * into r from public.resumo_mensal('2083-02-01', 'c5000000-0000-4000-8000-00000000000a') where nivel = 'grupo' and mes = '2083-02-01' and grupo = 'QA V5 OUTRO';
  perform pg_temp.ok(r.atendimentos = 3 and r.familias = 1 and r.sem_identificacao = 1, 'rm3', row_to_json(r)::text);
  perform pg_temp.ok((select atendimentos from public.resumo_mensal('2083-02-01', 'c5000000-0000-4000-8000-00000000000a') where nivel = 'tipo' and mes = '2083-02-01' and descricao = 'QA V5 TIPO UM') = 2
                     and (select atendimentos from public.resumo_mensal('2083-02-01', 'c5000000-0000-4000-8000-00000000000a') where nivel = 'tipo' and mes = '2083-02-01' and descricao = 'QA V5 TIPO DOIS') = 1, 'rm4');
  perform pg_temp.ok((select atendimentos from public.resumo_mensal('2083-02-01', 'c5000000-0000-4000-8000-00000000000a') where nivel = 'marcador' and marcador = 'BPC' and mes = '2083-02-01') = 2, 'rm5');
  -- comparativo: mês anterior (jan) e mesmo mês do ano anterior (fev/2082, sem dados)
  perform pg_temp.ok((select atendimentos from public.resumo_mensal('2083-02-01', 'c5000000-0000-4000-8000-00000000000a') where nivel = 'total' and mes = '2083-01-01') = 1, 'rm6');
  perform pg_temp.ok(pg_temp.n($s$select * from public.resumo_mensal('2083-02-01') where mes = '2082-02-01'$s$) = 0, 'rm7');
  -- todos os CRAS: total = soma dos CRAS; famílias = 3 (C12345, N11111111111, C999); famílias ≤ atendimentos sempre
  perform pg_temp.ok((select atendimentos from public.resumo_mensal('2083-02-01') where nivel = 'total' and mes = '2083-02-01')
                     = (select sum(atendimentos) from public.resumo_mensal('2083-02-01') where nivel = 'cras' and mes = '2083-02-01'), 'rm8');
  perform pg_temp.ok((select familias from public.resumo_mensal('2083-02-01') where nivel = 'total' and mes = '2083-02-01') = 3, 'rm9');
  perform pg_temp.ok(not exists (select 1 from public.resumo_mensal('2083-02-01') where familias > atendimentos), 'rm10');
  perform pg_temp.cod('rm11', $s$select * from public.resumo_mensal(null)$s$, 'P0001', 'Informe o mês.');
  raise notice 'OK [rm] resumo_mensal: famílias distintas (código sem zeros à esquerda, senão NIS), sem identificação, grupo/tipo/marcador, comparativo';
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok((select atendimentos from public.resumo_mensal('2083-02-01') where nivel = 'total' and mes = '2083-02-01') = 5, 'rm12', 'coordenador A deveria ver só o seu CRAS');
  perform pg_temp.ok(pg_temp.n($s$select * from public.resumo_mensal('2083-02-01', 'c5000000-0000-4000-8000-00000000000b')$s$) = 0, 'rm13');
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok((select atendimentos from public.resumo_mensal('2083-02-01') where nivel = 'total' and mes = '2083-02-01') = 3, 'rm14', 'funcionário só os próprios');
  raise notice 'OK [rm-rls] resumo_mensal respeita o escopo do papel';
end $$;
reset role;

-- ============================================================================ resumo_mensal_equipe
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare r record;
begin
  -- fev/2083 CRAS A: servidores a1,c1,f1,f2,f4 = 5 × 20 úteis = 100; ausências: f1 férias 5, f2 licença 5 (22–26), f4 férias 3 (24–26)
  select * into r from public.resumo_mensal_equipe('2083-02-01', 'c5000000-0000-4000-8000-00000000000a');
  perform pg_temp.ok(r.servidores = 5 and r.dias_disponiveis = 87 and r.dias_ausencia = 13
                     and (r.ausencias_por_categoria ->> 'ferias')::numeric = 8 and (r.ausencias_por_categoria ->> 'licenca')::numeric = 5
                     and r.meta_ajustada = 37.5 and r.realizado_meta = 3 and r.atendimentos_por_servidor_dia = 0.06
                     and r.correcoes_aprovadas = 1 and r.correcoes_pendentes = 1, 'eq1', row_to_json(r)::text);
  perform pg_temp.ok(pg_temp.n($s$select * from public.resumo_mensal_equipe('2083-02-01')$s$) >= 2, 'eq2', 'admin vê os 2 CRAS');
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c3","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n($s$select * from public.resumo_mensal_equipe('2083-02-01') where cras_id = 'c5000000-0000-4000-8000-00000000000a'$s$) = 0, 'eq3');
  raise notice 'OK [eq] resumo_mensal_equipe: servidores, dias, ausências por categoria, meta geral, produtividade, correções';
end $$;
reset role;

-- ============================================================================ alertas_gestao (hoje = 10/03/2083)
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$
declare r record;
begin
  select * into r from public.alertas_gestao() where tipo = 'meta_em_risco';
  perform pg_temp.ok(r.funcionario_id = 'a5000000-0000-4000-8000-0000000000f1' and r.valor = 65.7 and r.referencia = 100
                     and (r.detalhe ->> 'faltam')::int = 80 and (r.detalhe ->> 'dias_restantes')::numeric = 16 and (r.detalhe ->> 'por_dia')::int = 5, 'al1', row_to_json(r)::text);
  select * into r from public.alertas_gestao() where tipo = 'dias_sem_registro' and funcionario_id = 'a5000000-0000-4000-8000-0000000000f1';
  perform pg_temp.ok(r.valor = 2 and r.detalhe ->> 'desde' = '2083-03-08', 'al2', coalesce(row_to_json(r)::text, 'sem alerta'));
  perform pg_temp.ok(not exists (select 1 from public.alertas_gestao() where tipo = 'dias_sem_registro'
                                  and funcionario_id in ('a5000000-0000-4000-8000-0000000000f2', 'a5000000-0000-4000-8000-0000000000f4')), 'al3', 'servidor de licença/férias não pode aparecer');
  perform pg_temp.ok(not exists (select 1 from public.alertas_gestao() where tipo = 'queda_producao'), 'al4');
  select * into r from public.alertas_gestao() where tipo = 'correcoes_paradas';
  perform pg_temp.ok(r.cras_id = 'c5000000-0000-4000-8000-00000000000a' and r.valor = 1 and r.funcionario_id is null, 'al5', coalesce(row_to_json(r)::text, 'sem alerta'));
  perform pg_temp.ok((select array_agg(funcionario_id order by funcionario_id)::text from public.alertas_gestao() where tipo = 'sem_meta')
                     = '{a5000000-0000-4000-8000-0000000000a1,a5000000-0000-4000-8000-0000000000c1,a5000000-0000-4000-8000-0000000000f4}', 'al6',
                     (select array_agg(funcionario_id order by funcionario_id)::text from public.alertas_gestao() where tipo = 'sem_meta'));
  perform pg_temp.ok(not exists (select 1 from public.alertas_gestao() where cras_id is distinct from 'c5000000-0000-4000-8000-00000000000a'), 'al7');
  raise notice 'OK [al-c] alertas do coordenador A: meta em risco (faltam 80 em 16 dias → 5/dia), dias sem registro (férias/licença fora), correções paradas, sem meta';
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c3","role":"authenticated"}';
do $$
declare r record;
begin
  select * into r from public.alertas_gestao() where tipo = 'queda_producao' and funcionario_id = 'a5000000-0000-4000-8000-0000000000f3';
  perform pg_temp.ok(r.valor = 100 and r.referencia = 2.05, 'al8', coalesce(row_to_json(r)::text, 'sem alerta'));
  select * into r from public.alertas_gestao() where tipo = 'queda_producao' and funcionario_id is null;
  perform pg_temp.ok(r.cras_id = 'c5000000-0000-4000-8000-00000000000b' and r.valor = 100 and r.referencia = 1.03, 'al9', coalesce(row_to_json(r)::text, 'sem alerta'));
  raise notice 'OK [al-k] queda de produção por servidor e por CRAS';
end $$;
reset role;
-- dia 1 do mês: sem "até ontem" no mês ⇒ sem dias_sem_registro nem projeção
create or replace function public.hoje() returns date language sql stable set search_path = '' as $f$ select date '2083-03-01' $f$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(not exists (select 1 from public.alertas_gestao() where tipo in ('dias_sem_registro', 'meta_em_risco')), 'al10');
  raise notice 'OK [al-1] dia 1 do mês sem alertas de sequência/projeção';
end $$;
reset role;
create or replace function public.hoje() returns date language sql stable set search_path = '' as $f$ select date '2083-03-10' $f$;

-- ============================================================================ melhorias
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$
declare r record;
begin
  select * into r from public.criar_melhoria('  Relatório por bairro  ', 'relatorio', 'painel', 'Gostaria de ver os atendimentos por bairro', 'Planejar visitas', 'meu_cras', 'media', 'ignorada', null, 'ignorado');
  perform set_config('t.m1', r.id::text, true);
  perform pg_temp.ok(r.numero is not null, 'me1');
  select * into r from public.melhorias where id = current_setting('t.m1')::uuid;
  perform pg_temp.ok(r.titulo = 'Relatório por bairro' and r.solicitante_nome = 'QA V5 Func Um' and r.cras_id = 'c5000000-0000-4000-8000-00000000000a'
                     and r.estado = 'recebida' and r.justificativa_urgencia is null and r.motivo_prazo is null, 'me2', row_to_json(r)::text);
  perform pg_temp.ok((select tipo = 'criacao' and estado_para = 'recebida' and autor_nome = 'QA V5 Func Um' from public.melhoria_eventos where melhoria_id = current_setting('t.m1')::uuid), 'me3');
  perform pg_temp.cod('me4', $s$select * from public.criar_melhoria('Curt', 'melhoria', 'outra', 'Descricao longa o bastante', 'Beneficio', 'todos', 'baixa', null, null, null)$s$, 'P0001', 'O título deve ter de 5 a 120 caracteres.');
  perform pg_temp.cod('me5', $s$select * from public.criar_melhoria('Titulo valido', 'melhoria', 'outra', 'Descricao longa o bastante', 'Beneficio', 'todos', 'urgente', 'curta', null, null)$s$, 'P0001', 'Justifique a prioridade urgente.');
  perform pg_temp.cod('me6', $s$select * from public.criar_melhoria('Titulo valido', 'melhoria', 'outra', 'Descricao longa o bastante', 'Beneficio', 'todos', 'baixa', null, '2083-03-09', null)$s$, 'P0001', 'O prazo desejado não pode estar no passado.');
  perform pg_temp.cod('me7', $s$select * from public.criar_melhoria('Titulo valido', 'elogio', 'outra', 'Descricao longa o bastante', 'Beneficio', 'todos', 'baixa', null, null, null)$s$, 'P0001', 'Tipo de solicitação inválido.');
  perform pg_temp.cod('me8', $s$select * from public.criar_melhoria('Titulo valido', 'melhoria', 'outra', 'curta', 'Beneficio', 'todos', 'baixa', null, null, null)$s$, 'P0001', 'A descrição deve ter de 10 a 2000 caracteres.');
  perform pg_temp.erro('me9', $s$insert into public.melhorias (solicitante_id, solicitante_nome, titulo, tipo, area, descricao, beneficio, alcance, prioridade_sugerida) values ('a5000000-0000-4000-8000-0000000000f1','x','Titulo','melhoria','outra','Descricao longa','Benef','todos','baixa')$s$, 'permission denied');
  perform public.comentar_melhoria(current_setting('t.m1')::uuid, 'Mais detalhes: por bairro e por mês');
  perform set_config('t.ev1', (select max(id)::text from public.melhoria_eventos where melhoria_id = current_setting('t.m1')::uuid), true);
  perform public.editar_comentario_melhoria(current_setting('t.ev1')::bigint, 'Mais detalhes: por bairro');
  perform pg_temp.ok((select texto = 'Mais detalhes: por bairro' and editado_em is not null from public.melhoria_eventos where id = current_setting('t.ev1')::bigint), 'me10');
  perform pg_temp.cod('me11', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'em_analise')$s$, '42501', 'Somente administradores alteram o estado da solicitação.');
  perform pg_temp.cod('me12', $s$select public.triar_melhoria(current_setting('t.m1')::uuid, 'alta', 'v906', 1)$s$, '42501', 'Somente administradores fazem a triagem.');
  perform pg_temp.cod('me13', $s$select public.ocultar_comentario_melhoria(current_setting('t.ev1')::bigint, 'motivo qualquer')$s$, '42501', 'Somente administradores ocultam comentários.');
  raise notice 'OK [me-f] funcionário cria (nome/CRAS copiados, evento criação), valida campos, comenta e corrige o próprio comentário';
end $$;
reset role;

-- limite diário (usa a data real para casar com created_at = now())
create or replace function public.hoje() returns date language sql stable set search_path = '' as $f$ select (now() at time zone 'America/Fortaleza')::date $f$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f4","role":"authenticated"}';
do $$ begin
  for i in 1..10 loop
    perform public.criar_melhoria('Pedido numero ' || i, 'duvida', 'outra', 'Descricao longa o bastante', 'Beneficio', 'so_eu', 'baixa', null, null, null);
  end loop;
  perform pg_temp.cod('me14', $s$select * from public.criar_melhoria('Pedido numero 11', 'duvida', 'outra', 'Descricao longa o bastante', 'Beneficio', 'so_eu', 'baixa', null, null, null)$s$, 'P0001', 'Limite de 10 solicitações por dia atingido.');
  raise notice 'OK [me-lim] limite de 10 solicitações por dia';
end $$;
reset role;
create or replace function public.hoje() returns date language sql stable set search_path = '' as $f$ select date '2083-03-10' $f$;

-- visibilidade enquanto "recebida"
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f2","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n($s$select * from public.melhorias where id = current_setting('t.m1')::uuid$s$) = 0
                     and pg_temp.n($s$select * from public.melhoria_eventos where melhoria_id = current_setting('t.m1')::uuid$s$) = 0, 'me15', 'colega viu pedido recebido');
  perform pg_temp.cod('me16', $s$select public.comentar_melhoria(current_setting('t.m1')::uuid, 'oi')$s$, '42501', 'Você não pode comentar nesta solicitação.');
  perform pg_temp.cod('me17', $s$select public.marcar_melhoria_lida(current_setting('t.m1')::uuid)$s$, 'P0001', 'Solicitação não encontrada.');
  perform pg_temp.cod('me18', $s$select public.editar_comentario_melhoria(current_setting('t.ev1')::bigint, 'invasão')$s$, '42501', 'Você só pode corrigir os seus próprios comentários.');
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c3","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n($s$select * from public.melhorias where id = current_setting('t.m1')::uuid$s$) = 0, 'me19', 'coordenador B viu pedido do A');
  perform pg_temp.cod('me20', $s$select public.comentar_melhoria(current_setting('t.m1')::uuid, 'oi')$s$, '42501', 'Você não pode comentar nesta solicitação.');
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n($s$select * from public.melhorias where id = current_setting('t.m1')::uuid$s$) = 1
                     and pg_temp.n($s$select * from public.melhoria_eventos where melhoria_id = current_setting('t.m1')::uuid$s$) = 2, 'me21', 'coordenador A deveria ver');
  perform public.comentar_melhoria(current_setting('t.m1')::uuid, 'Apoio o pedido');
  raise notice 'OK [me-v] recebida: só solicitante, coordenador do CRAS e admin veem/comentam';
end $$;
reset role;

-- admin: máquina de estados
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$
declare m uuid := current_setting('t.m1')::uuid; v bigint; d uuid; r record;
begin
  perform pg_temp.ok((select recebidas from public.contador_melhorias()) >= 11, 'me22', 'admin: recebidas');
  perform pg_temp.cod('me23', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'entregue')$s$, 'P0001', 'Transição de estado não permitida: recebida → entregue.');
  perform pg_temp.cod('me24', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'inventado')$s$, 'P0001', 'Transição de estado não permitida: recebida → inventado.');
  perform pg_temp.cod('me25', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'aguardando_informacao')$s$, 'P0001', 'Informe a pergunta ao solicitante.');
  perform public.mudar_estado_melhoria(m, 'aguardando_informacao', 'Quais bairros?');
  perform pg_temp.cod('me26', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'aguardando_informacao', 'de novo')$s$, 'P0001', 'Transição de estado não permitida');
  perform pg_temp.cod('me27', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'planejada', null, 'v906 – abr/2083')$s$, 'P0001', 'Informe a versão ou o mês previsto.');
  perform pg_temp.cod('me28', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'planejada', null, null, 'alta')$s$, 'P0001', 'Informe a versão ou o mês previsto.');
  perform public.mudar_estado_melhoria(m, 'planejada', null, 'v906 – abr/2083', 'alta');
  perform pg_temp.cod('me29', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'em_testes')$s$, 'P0001', 'Transição de estado não permitida: planejada → em_testes.');
  perform public.mudar_estado_melhoria(m, 'em_desenvolvimento');
  perform pg_temp.cod('me30', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'em_testes')$s$, 'P0001', 'Informe como testar.');
  perform public.mudar_estado_melhoria(m, 'em_testes', null, null, null, null, 'Abra o Painel e filtre por bairro');
  perform pg_temp.cod('me31', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'entregue')$s$, 'P0001', 'publique uma versão');
  -- triagem
  perform public.triar_melhoria(m, 'urgente', null, 5);
  perform pg_temp.ok((select prioridade_final = 'urgente' and ordem = 5 and previsao = 'v906 – abr/2083' from public.melhorias where id = m), 'me32');
  perform pg_temp.ok((select texto from public.melhoria_eventos where melhoria_id = m and tipo = 'triagem') = 'Prioridade: Urgente · Previsão: v906 – abr/2083', 'me33');
  perform pg_temp.cod('me34', $s$select public.triar_melhoria(current_setting('t.m1')::uuid, null, '', null)$s$, 'P0001', 'Informe a versão ou o mês previsto.');
  -- versões
  perform pg_temp.cod('me35', $s$select public.salvar_versao(null, 'v4', 'Repetida', 'Resumo', '{}')$s$, '23505', 'Já existe esta versão.');
  perform pg_temp.cod('me36', $s$select public.salvar_versao(null, '6', 'Sem v', 'Resumo', '{}')$s$, 'P0001', 'Número de versão inválido');
  perform pg_temp.cod('me37', $s$select public.salvar_versao(null, 'v906', 'Titulo ok', 'Resumo', '{"outra":["x"]}')$s$, 'P0001', 'Lista de mudanças inválida');
  perform pg_temp.cod('me38', $s$select public.salvar_versao(null, 'v906', 'Titulo ok', 'Resumo', '{"funcionario":[1]}')$s$, 'P0001', 'Lista de mudanças inválida');
  v := public.salvar_versao(null, 'V906', 'Relatórios por bairro', 'Resumo da versão 6', '{"funcionario":["Filtro por bairro"],"atencao":[]}');
  perform set_config('t.v906', v::text, true);
  perform pg_temp.ok((select numero from public.versoes where id = v) = 'v906', 'me39');
  perform public.salvar_versao(v, 'v906', 'Relatórios por bairro (corrigido)', 'Resumo da versão 6', '{}');
  -- publicar: melhoria recebida não pode ir para entregue
  select id into d from public.melhorias where solicitante_id = 'a5000000-0000-4000-8000-0000000000f4' order by numero limit 1;
  perform set_config('t.m4', d::text, true);
  perform pg_temp.cod('me40', format('select public.publicar_versao(%s, array[%L, %L]::uuid[])', v, m, d), 'P0001', 'não está planejada, em desenvolvimento ou em testes');
  perform pg_temp.ok((select estado from public.melhorias where id = m) = 'em_testes', 'me41', 'publicação com erro deveria desfazer tudo');
  perform public.publicar_versao(v, array[m]);
  select * into r from public.melhorias where id = m;
  perform pg_temp.ok(r.estado = 'entregue' and r.versao_id = v and r.entregue_em is not null, 'me42', row_to_json(r)::text);
  perform pg_temp.ok((select publicada and publicada_em is not null from public.versoes where id = v), 'me43');
  perform pg_temp.cod('me44', format('select public.publicar_versao(%s, null)', v), 'P0001', 'Versão já publicada.');
  -- recusa / duplicada / reabrir
  perform pg_temp.cod('me45', format($s$select public.mudar_estado_melhoria(%L, 'recusada')$s$, d), 'P0001', 'Informe a justificativa da recusa.');
  perform pg_temp.cod('me46', format($s$select public.mudar_estado_melhoria(%L, 'duplicada')$s$, d), 'P0001', 'Informe a solicitação original.');
  perform pg_temp.cod('me47', format($s$select public.mudar_estado_melhoria(%L, 'duplicada', null, null, null, %L)$s$, d, d), 'P0001', 'Informe a solicitação original.');
  perform public.mudar_estado_melhoria(d, 'duplicada', null, null, null, m);
  perform pg_temp.ok((select duplicada_de from public.melhorias where id = d) = m, 'me48');
  perform public.mudar_estado_melhoria(d, 'em_analise');
  perform pg_temp.ok((select duplicada_de is null and estado = 'em_analise' from public.melhorias where id = d), 'me49');
  perform public.mudar_estado_melhoria(d, 'recusada', 'Fora do escopo do sistema');
  perform public.mudar_estado_melhoria(d, 'em_analise');
  -- redação e ocultação (minimização LGPD)
  perform public.redigir_melhoria(m, null, 'Ver atendimentos por bairro (texto revisado)', null, 'Remover nome de família');
  perform pg_temp.ok((select descricao from public.melhorias where id = m) = 'Ver atendimentos por bairro (texto revisado)'
                     and exists (select 1 from public.melhoria_eventos where melhoria_id = m and tipo = 'redacao' and texto = 'Remover nome de família'), 'me50');
  perform pg_temp.cod('me51', $s$select public.ocultar_comentario_melhoria(current_setting('t.ev1')::bigint, 'xx')$s$, 'P0001', 'Informe o motivo (5 a 300 caracteres).');
  perform public.ocultar_comentario_melhoria(current_setting('t.ev1')::bigint, 'Continha dado pessoal');
  select * into r from public.melhoria_eventos where id = current_setting('t.ev1')::bigint;
  perform pg_temp.ok(r.texto is null and r.oculto and r.oculto_motivo = 'Continha dado pessoal' and r.oculto_por = 'a5000000-0000-4000-8000-0000000000a1', 'me52', row_to_json(r)::text);
  perform pg_temp.cod('me53', $s$select public.ocultar_comentario_melhoria(current_setting('t.ev1')::bigint, 'de novo sim')$s$, 'P0001', 'Este comentário já está oculto.');
  perform public.comentar_melhoria(m, 'Entregue, confira por favor');
  raise notice 'OK [me-a] admin: transições válidas/ inválidas com exigências, triagem, versões, publicação atômica, duplicada/recusa/reabrir, redação, ocultação';
end $$;
reset role;

-- roteiro (Q5): entregue/planejada visível a todos; solicitante reabre em 30 dias com comentário
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f3","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n($s$select * from public.melhorias where id = current_setting('t.m1')::uuid$s$) = 1
                     and pg_temp.n($s$select * from public.melhoria_eventos where melhoria_id = current_setting('t.m1')::uuid$s$) > 3, 'me54', 'roteiro deveria ser visível a todos');
  perform pg_temp.ok(pg_temp.n($s$select * from public.melhorias where id = current_setting('t.m4')::uuid$s$) = 0, 'me55', 'em análise não é roteiro');
  perform pg_temp.cod('me56', $s$select public.comentar_melhoria(current_setting('t.m1')::uuid, 'oi')$s$, '42501', 'Você não pode comentar nesta solicitação.');
  perform public.marcar_melhoria_lida(current_setting('t.m1')::uuid);
  perform pg_temp.cod('me57', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'em_analise', 'não atendeu')$s$, '42501', 'Somente administradores alteram o estado da solicitação.');
  perform pg_temp.ok((select texto from public.melhoria_eventos where id = current_setting('t.ev1')::bigint) is null, 'me58', 'texto oculto vazou');
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c3","role":"authenticated"}';
do $$ begin
  perform public.comentar_melhoria(current_setting('t.m1')::uuid, 'Também queremos no CRAS B');
  raise notice 'OK [me-r] roteiro visível a todos (Q5), funcionário não-solicitante não comenta; coordenador comenta';
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok((select nao_lidas from public.contador_melhorias()) = 1 and (select recebidas from public.contador_melhorias()) = 0, 'me59', 'contador do solicitante');
  perform public.marcar_melhoria_lida(current_setting('t.m1')::uuid);
  perform pg_temp.ok((select nao_lidas from public.contador_melhorias()) = 0, 'me60');
  perform pg_temp.ok(pg_temp.n('select * from public.melhoria_leituras') = 1, 'me61', 'leituras: só as próprias');
  perform pg_temp.cod('me62', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'em_analise')$s$, 'P0001', 'Explique por que a entrega não atendeu.');
  perform public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'em_analise', 'Faltou o filtro por mês');
  perform pg_temp.ok((select estado = 'em_analise' and versao_id is null and entregue_em is null from public.melhorias where id = current_setting('t.m1')::uuid), 'me63');
  -- comentário de 16 min atrás não pode mais ser corrigido
  perform public.comentar_melhoria(current_setting('t.m1')::uuid, 'Comentário antigo');
  perform set_config('t.ev2', (select max(id)::text from public.melhoria_eventos where melhoria_id = current_setting('t.m1')::uuid), true);
end $$;
reset role;
alter table public.melhoria_eventos disable trigger melhoria_eventos_imutavel;
update public.melhoria_eventos set created_at = now() - interval '16 minutes' where id = current_setting('t.ev2')::bigint;
alter table public.melhoria_eventos enable trigger melhoria_eventos_imutavel;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$ begin
  perform pg_temp.cod('me64', $s$select public.editar_comentario_melhoria(current_setting('t.ev2')::bigint, 'corrigido')$s$, 'P0001', 'O prazo de 15 minutos para corrigir o comentário terminou.');
  perform pg_temp.cod('me65', $s$select public.editar_comentario_melhoria(current_setting('t.ev1')::bigint, 'corrigido')$s$, 'P0001', 'Comentário oculto não pode ser corrigido.');
  raise notice 'OK [me-s] contador/leitura, reabertura pelo solicitante com comentário, janela de 15 min';
end $$;
reset role;
-- reabertura após 30 dias: recusada
update public.melhorias set estado = 'entregue', versao_id = current_setting('t.v906')::bigint, entregue_em = now() - interval '31 days'
 where id = current_setting('t.m1')::uuid;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f1","role":"authenticated"}';
do $$ begin
  perform pg_temp.cod('me66', $s$select public.mudar_estado_melhoria(current_setting('t.m1')::uuid, 'em_analise', 'não atendeu')$s$, 'P0001', 'O prazo de 30 dias para reabrir a entrega terminou.');
  raise notice 'OK [me-30] reabertura pelo solicitante só até 30 dias';
end $$;
reset role;

-- linha do tempo imutável
do $$ begin
  perform pg_temp.erro('mi1', 'delete from public.melhoria_eventos', 'O histórico das solicitações não pode ser apagado.');
  perform pg_temp.erro('mi2', $s$update public.melhoria_eventos set texto = 'adulterado'$s$, 'O histórico das solicitações não pode ser alterado.');
  perform pg_temp.erro('mi3', 'truncate public.melhoria_eventos cascade', 'O histórico não pode ser apagado.');
  perform set_config('app.melhoria_evento', '1', true);
  perform pg_temp.erro('mi4', $s$update public.melhoria_eventos set tipo = 'validacao'$s$, 'O histórico das solicitações não pode ser alterado.');
  perform set_config('app.melhoria_evento', '', true);
  perform pg_temp.ok(not has_table_privilege('authenticated', 'public.melhoria_eventos', 'update')
                     and not has_table_privilege('authenticated', 'public.melhoria_eventos', 'delete')
                     and not has_table_privilege('authenticated', 'public.melhorias', 'insert'), 'mi5');
  perform pg_temp.ok(exists (select 1 from pg_policies where tablename = 'melhorias' and policyname = 'melhorias_select' and qual like '%melhoria_no_roteiro%'), 'mi6', 'Q5 numa função única');
  raise notice 'OK [mi] melhoria_eventos imutável (delete, update fora da RPC, troca de colunas fixas, truncate)';
end $$;

-- ============================================================================ novidades
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$ begin
  perform set_config('t.v907', public.salvar_versao(null, 'v907', 'Rascunho', 'Ainda não publicada', '{}')::text, true);
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000f2","role":"authenticated"}';
do $$
declare r record; total bigint;
begin
  -- f2 é usuário novo: todas as versões publicadas (reais + v906) estão não lidas
  total := pg_temp.n('select * from public.versoes where publicada');
  perform pg_temp.ok(pg_temp.n($s$select * from public.versoes where numero in ('v1','v2','v3','v4','v906')$s$) = 5, 'nv1', 'versões publicadas visíveis');
  perform pg_temp.ok(pg_temp.n($s$select * from public.versoes where numero = 'v907'$s$) = 0, 'nv2', 'rascunho visível ao funcionário');
  select * into r from public.novidades_pendentes();
  perform pg_temp.ok(r.numero = 'v906' and r.nao_lidas = total and total >= 5, 'nv3', row_to_json(r)::text);
  perform public.marcar_versao_lida(r.id);
  perform public.marcar_versao_lida(r.id);  -- idempotente
  select * into r from public.novidades_pendentes();
  perform pg_temp.ok(r.nao_lidas = total - 1, 'nv4', row_to_json(r)::text);
  perform pg_temp.cod('nv5', format('select public.marcar_versao_lida(%s)', current_setting('t.v907')), 'P0001', 'Versão não encontrada.');
  perform pg_temp.cod('nv6', $s$select public.salvar_versao(null, 'v908', 'Titulo', 'Resumo', '{}')$s$, '42501', 'Somente administradores gerenciam versões.');
  perform pg_temp.cod('nv7', format('select public.publicar_versao(%s, null)', current_setting('t.v907')), '42501', 'Somente administradores gerenciam versões.');
  perform pg_temp.ok(pg_temp.n('select * from public.versao_leituras') = 1, 'nv8');
  raise notice 'OK [nv] novidades: só publicadas, pendentes/lidas, rascunho invisível, só admin edita/publica';
end $$;
reset role;
do $$ begin
  perform pg_temp.ok((select count(*) from public.versoes where numero in ('v1','v2','v3','v4') and publicada) = 4, 'nv9', 'seed de novidades');
  perform pg_temp.ok(public._mudancas_validas((select mudancas from public.versoes where numero = 'v3')), 'nv10', 'seed com lista vazia válida');
end $$;

-- ============================================================================ registros_operacao, marcadores
insert into public.registros_operacao (tipo, status, detalhes) values ('backup', 'ok', '{"banco_bytes": 12345678}');
do $$ begin
  perform pg_temp.erro('ro0', $s$insert into public.registros_operacao (tipo, status) values ('outro', 'ok')$s$, 'violates check constraint');
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000a1","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n('select * from public.registros_operacao') >= 1, 'ro1');
  perform pg_temp.erro('ro2', $s$insert into public.registros_operacao (tipo, status) values ('backup', 'ok')$s$, 'permission denied');
  update public.tipos_atendimento set marcadores = '{" tsee ","bpc","BPC",""}' where descricao = 'QA V5 TIPO DOIS';
  perform pg_temp.ok((select marcadores from public.tipos_atendimento where descricao = 'QA V5 TIPO DOIS') = '{BPC,TSEE}', 'tm1');
  perform pg_temp.erro('tm2', $s$update public.tipos_atendimento set marcadores = '{a,b,c,d,e,f,g,h,i,j,k}' where descricao = 'QA V5 TIPO DOIS'$s$, 'no máximo 10 marcadores');
  perform pg_temp.erro('tm3', format($s$update public.tipos_atendimento set marcadores = array[%L] where descricao = 'QA V5 TIPO DOIS'$s$, repeat('x', 31)), 'no máximo 30 caracteres');
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a5000000-0000-4000-8000-0000000000c1","role":"authenticated"}';
do $$ begin
  perform pg_temp.ok(pg_temp.n('select * from public.registros_operacao') = 0, 'ro3', 'coordenador leu registros de backup');
  update public.tipos_atendimento set marcadores = '{X}' where descricao = 'QA V5 TIPO DOIS';
  perform pg_temp.ok((select marcadores from public.tipos_atendimento where descricao = 'QA V5 TIPO DOIS') = '{BPC,TSEE}', 'tm4', 'coordenador alterou marcadores');
  raise notice 'OK [ro/tm] registros_operacao só admin lê e ninguém grava pela API; marcadores normalizados, só admin';
end $$;
reset role;

-- ============================================================================ grants / estrutura
do $$
declare f record; t text;
begin
  foreach t in array array['feriados','ausencias','auditoria_gestao','versoes','melhorias','melhoria_eventos','melhoria_leituras','versao_leituras','registros_operacao'] loop
    perform pg_temp.ok((select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), 'g-rls-' || t);
    perform pg_temp.ok(not has_table_privilege('anon', 'public.' || t, 'select,insert,update,delete'), 'g-anon-' || t);
    perform pg_temp.ok(has_table_privilege('authenticated', 'public.' || t, 'select')
                       and not has_table_privilege('authenticated', 'public.' || t, 'insert')
                       and not has_table_privilege('authenticated', 'public.' || t, 'update')
                       and not has_table_privilege('authenticated', 'public.' || t, 'delete')
                       and not has_table_privilege('authenticated', 'public.' || t, 'truncate'), 'g-auth-' || t);
    perform pg_temp.ok(not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and cmd <> 'SELECT'), 'g-pol-' || t, 'política de escrita em ' || t);
  end loop;
  for f in select p.oid::regprocedure as fn from pg_proc p where p.pronamespace = 'public'::regnamespace loop
    perform pg_temp.ok(not has_function_privilege('anon', f.fn, 'execute'), 'g-anon-fn', f.fn::text);
  end loop;
  for f in select p.oid::regprocedure as fn, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
            and (p.proname like '\_%' or p.proname in ('v5_antes_gravar','v5_antes_gravar_autor','historico_sem_truncate','tipos_normaliza_marcadores',
                                                    'metas_antes_gravar','auditoria_gestao_registrar','auditoria_gestao_imutavel','melhoria_eventos_imutavel')) loop
    perform pg_temp.ok(not has_function_privilege('authenticated', f.fn, 'execute'), 'g-int', f.fn::text);
  end loop;
  foreach t in array array['salvar_feriado','desativar_feriado','copiar_feriados_ano','salvar_ausencia','desativar_ausencia','salvar_meta','excluir_meta',
                           'salvar_metas_lote','criar_melhoria','comentar_melhoria','editar_comentario_melhoria','ocultar_comentario_melhoria','redigir_melhoria',
                           'mudar_estado_melhoria','triar_melhoria','marcar_melhoria_lida','contador_melhorias','salvar_versao','publicar_versao',
                           'novidades_pendentes','marcar_versao_lida'] loop
    perform pg_temp.ok((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'] and has_function_privilege('authenticated', p.oid, 'execute'))
                          from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = t), 'g-def-' || t);
  end loop;
  foreach t in array array['dias_disponiveis','desempenho_metas','resumo_mensal','resumo_mensal_equipe','alertas_gestao','periodo_encerrado'] loop
    perform pg_temp.ok((select bool_and(not p.prosecdef and p.provolatile = 's' and p.proconfig @> array['search_path=""'] and has_function_privilege('authenticated', p.oid, 'execute'))
                          from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = t), 'g-inv-' || t);
  end loop;
  -- toda função security definer do schema public tem search_path fixo vazio
  perform pg_temp.ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                                  and not coalesce(p.proconfig @> array['search_path=""'], false)), 'g-sp',
                     (select string_agg(proname, ',') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and not coalesce(p.proconfig @> array['search_path=""'], false)));
  perform pg_temp.ok(not has_table_privilege('authenticated', 'public.metas', 'insert'), 'g-metas');
  raise notice 'OK [g] grants v5: RLS ligada, nada para anon, authenticated só select nas tabelas novas, internas sem execute, RPCs definer/invoker corretas';
end $$;


do $$ begin raise notice 'OK [fim] v5_test.sql concluído sem falhas (tudo será desfeito pelo ROLLBACK)'; end $$;

rollback;

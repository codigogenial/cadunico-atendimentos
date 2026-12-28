-- Rodar ANTES de restaurar schema.sql num banco Supabase (projeto novo ou local).
--
-- Por quê: o Supabase define "default privileges" que dão GRANT ALL em toda tabela,
-- sequência e função nova do schema public para anon e authenticated. Ao recriar os
-- objetos a partir do dump, esses grants padrão seriam aplicados ANTES dos GRANT/REVOKE
-- do dump — e o pg_dump não emite REVOKE para o que não existia em produção. Resultado
-- sem este passo: anon (qualquer pessoa com a chave pública do site) e authenticated
-- ganhariam EXECUTE em funções internas (ex.: atendimento_gravar_interno, funções de
-- trigger) e privilégios em tabelas — escalada de privilégio silenciosa pós-restauração.
-- (Procedimento oficial: "Note on Privilege Migration" do `supabase db dump`.)
--
-- Idempotente; pode rodar várias vezes. Não lê nem altera dados.
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated, public;

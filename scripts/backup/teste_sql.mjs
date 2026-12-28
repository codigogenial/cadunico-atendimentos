// Testes dos SQLs de backup/restauração no PGlite (Postgres em WebAssembly), sem banco real.
// Uso:  cd scripts/backup && npm i --no-save --no-package-lock @electric-sql/pglite && node teste_sql.mjs
// Cobre: extras_auth_storage.sql (gera e recria triggers/políticas), assinatura_acl.sql,
// sanidade.sql (detecta contagem errada, tabela ausente, RLS off, grants a anon, interna para
// authenticated) e a prova de que pre_restauracao.sql evita a escalada de privilégio causada
// pelos "default privileges" do Supabase ao restaurar o schema.
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const D = path.dirname(fileURLToPath(import.meta.url)) + '/';
const ler = f => fs.readFileSync(D + f, 'utf8');
const lit = s => "'" + String(s).replace(/'/g, "''") + "'";
function psqlish(sql, vars = {}) {
  return sql.split('\n').filter(l => !l.trim().startsWith('\\')).join('\n')
    .replace(/:'(\w+)'/g, (_, v) => lit(vars[v]));
}
async function linhas(db, sql) {
  const rs = await db.exec(sql);
  return rs.flatMap(r => r.rows.map(x => Object.values(x)[0]));
}
const base = `
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth; create schema storage;
create table auth.users (id uuid primary key, email text);
create table storage.objects (id serial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(n text) returns text[] language sql as $$ select string_to_array(n,'/') $$;
`;
const prod = `
create table public.cras (id int primary key, nome text);
create table public.perfis (id uuid primary key, nome text, papel text, ativo boolean default true, cras_id int);
create table public.semrls (id int);
alter table public.cras enable row level security;
alter table public.perfis enable row level security;
create function public.hoje() returns date language sql as $$ select current_date $$;
create function public.meu_papel() returns text language sql security definer set search_path='' as $$ select 'admin' $$;
create function public.handle_new_user() returns trigger language plpgsql security definer set search_path='' as $$ begin insert into public.perfis(id,nome) values (new.id, new.email) on conflict do nothing; return new; end $$;
create function public.atendimento_gravar_interno(x int) returns void language sql as $$ select $$;
revoke all on all tables in schema public from anon, public;
revoke execute on all functions in schema public from anon, public;
grant select on public.cras, public.perfis to authenticated;
grant execute on function public.hoje(), public.meu_papel() to authenticated;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
create policy avatares_select on storage.objects for select to authenticated
  using (bucket_id = 'avatares' and (select public.meu_papel()) is not null and (storage.foldername(name))[1] = 'x');
create policy avatares_insert on storage.objects for insert to authenticated, anon with check (bucket_id = 'avatares' and name ~ '^[0-9a-f]{8}/avatar[.](jpg|png)$');
insert into public.cras values (1,'A'),(2,'B'); insert into auth.users values ('00000000-0000-0000-0000-000000000001','a@b.c');
`;
let ok = true; const check = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) ok = false; };

// ---- produção simulada
const db = new PGlite(); await db.exec(base + prod);
check((await linhas(db, 'select count(*)::int from public.perfis'))[0] === 1, 'trigger em auth.users ativo na origem');
const extras = (await linhas(db, ler('extras_auth_storage.sql'))).join('\n');
const nTrig = (extras.match(/^CREATE .*TRIGGER /mg) || []).length, nPol = (extras.match(/^create policy /mg) || []).length;
check(nTrig === 1 && nPol === 2, `extras gerou ${nTrig} trigger(s) e ${nPol} política(s)`);
const acl1 = (await linhas(db, ler('assinatura_acl.sql'))).pop();
check(/^[0-9a-f]{32} \d+$/.test(acl1), 'assinatura ACL: ' + acl1);
// recria a partir do gerado
await db.exec(`drop trigger on_auth_user_created on auth.users; drop policy avatares_select on storage.objects; drop policy avatares_insert on storage.objects;`);
await db.exec(extras); await db.exec(extras); // idempotente
const n2 = (await linhas(db, `select (select count(*) from pg_trigger where tgname='on_auth_user_created') || ' ' || (select count(*) from pg_policy where polrelid='storage.objects'::regclass)`))[0];
check(n2 === '1 2', 'auth_storage.sql recria trigger e políticas (2x, idempotente): ' + n2);
const extras2 = (await linhas(db, ler('extras_auth_storage.sql'))).slice(1).join('\n');
check(extras2 === extras.split('\n').slice(1).join('\n'), 'regenerado é idêntico (definição preservada)');
await db.exec(`insert into auth.users values ('00000000-0000-0000-0000-000000000002','z@b.c')`);
check((await linhas(db, 'select count(*)::int from public.perfis'))[0] === 2, 'trigger recriado funciona');

// ---- sanidade
async function sanidade(dbx, vars) {
  const sql = psqlish(ler('sanidade.sql'), vars);
  const i = sql.indexOf('do $');
  const saida = (await linhas(dbx, sql.slice(0, i))).filter(x => typeof x === 'string');
  let erro = null; try { await dbx.exec(sql.slice(i)); } catch (e) { erro = e.message; }
  await dbx.exec('drop table pg_temp._falhas, pg_temp._esperado');
  return { erro, saida };
}
const funcsFaltantes = ['meu_cras','salvar_atendimento','excluir_atendimento','solicitar_correcao','revisar_correcao','relatorio_atendimentos','perfis_protege_campos'];
for (const f of funcsFaltantes) await db.exec(`create function public.${f}() returns void language sql as $$ select $$; revoke execute on function public.${f}() from public;`);
await db.exec(`alter table public.semrls enable row level security`);
let r = await sanidade(db, { contagens: JSON.stringify({ 'public.cras': 2, 'public.perfis': 2, 'auth.users': 2 }), triggers_esperados: 1, politicas_esperadas: 2 });
check(r.erro === null && r.saida.includes('OK'), 'sanidade OK no banco correto ' + JSON.stringify(r));
r = await sanidade(db, { contagens: JSON.stringify({ 'public.cras': 3, 'public.sumiu': 1, 'auth.users': 2 }), triggers_esperados: 2, politicas_esperadas: 2 });
check(r.erro && r.saida.filter(x=>x.startsWith("FALHOU")).length === 3, 'sanidade detecta contagem errada, tabela ausente e trigger faltando: ' + JSON.stringify(r.saida));
await db.exec(`alter table public.semrls disable row level security; grant select on public.cras to anon; grant execute on function public.atendimento_gravar_interno(int) to authenticated, anon;`);
r = await sanidade(db, { contagens: JSON.stringify({ 'public.cras': 2 }), triggers_esperados: 1, politicas_esperadas: 2 });
check(r.erro && r.saida.filter(x=>x.startsWith("FALHOU")).length === 4, 'sanidade detecta RLS off, anon em tabela/função e interna p/ authenticated: ' + JSON.stringify(r.saida));
const acl2 = (await linhas(db, ler('assinatura_acl.sql'))).pop();
check(acl2 !== acl1, 'assinatura ACL muda quando há grant novo: ' + acl2);

// ---- prova do achado: default privileges do Supabase na restauração
async function restaurar(comPre) {
  const t = new PGlite();
  await t.exec(base);
  // como o Supabase faz para o papel postgres
  await t.exec(`alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
                alter default privileges in schema public grant all on functions to anon, authenticated, service_role;`);
  if (comPre) await t.exec(ler('pre_restauracao.sql'));
  // o que o pg_dump emite para a função interna e para hoje()/tabela (só diferenças vs. acldefault)
  await t.exec(`create table public.cras (id int primary key, nome text); alter table public.cras enable row level security;
    create function public.atendimento_gravar_interno(x int) returns void language sql as $$ select $$;
    create function public.hoje() returns date language sql as $$ select current_date $$;
    revoke all on function public.atendimento_gravar_interno(int) from public;
    revoke all on function public.hoje() from public;
    grant all on function public.hoje() to authenticated;
    grant select on table public.cras to authenticated;`);
  return linhas(t, `select string_agg(x, ', ' order by x) from (
     select 'anon executa interna' x where has_function_privilege('anon','public.atendimento_gravar_interno(int)','execute')
     union all select 'authenticated executa interna' where has_function_privilege('authenticated','public.atendimento_gravar_interno(int)','execute')
     union all select 'anon le/grava cras' where has_table_privilege('anon','public.cras','select,insert,delete')
     union all select 'authenticated grava cras' where has_table_privilege('authenticated','public.cras','insert,update,delete')) s`);
}
const sem = (await restaurar(false))[0], com = (await restaurar(true))[0];
check(sem !== null, 'SEM pre_restauracao.sql: ' + sem);
check(com === null, 'COM pre_restauracao.sql: nenhum privilégio indevido (' + com + ')');
console.log(ok ? '\nTODOS OS TESTES PASSARAM' : '\nHOUVE FALHAS'); process.exit(ok ? 0 : 1);

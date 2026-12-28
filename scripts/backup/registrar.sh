#!/usr/bin/env bash
# Registra o resultado do backup em public.registros_operacao (criada na v5).
# Se a tabela ainda não existe (v5 não aplicada), apenas informa e sai com sucesso.
#
# Entrada: SUPABASE_DB_URL, STATUS ('ok' | 'falha'), RESUMO (arquivo resumo.json, opcional),
#          RUN_ID (opcional). Só números/ids vão para a coluna detalhes.
DIR_SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$DIR_SCRIPTS/lib.sh"

STATUS="${STATUS:-falha}"
if [[ "$STATUS" != "ok" && "$STATUS" != "falha" ]]; then
  erro "STATUS inválido."
  exit 1
fi

if [[ "$STATUS" == "ok" && -n "${RESUMO:-}" && -s "${RESUMO}" ]]; then
  DETALHES="$(jq -c '{run_id, arquivo_bytes, sha256, banco_bytes, postgres_major, contagens}' "$RESUMO")"
else
  DETALHES="$(jq -nc --arg run_id "${RUN_ID:-}" '{run_id: $run_id}')"
fi

carregar_pg_env
garantir_psql

# \if evita erro de "relação inexistente" antes da v5; variáveis psql (:'x') fazem o
# escape correto do JSON (sem montar SQL por concatenação).
if ! saida="$(psql -X -q -A -t -v ON_ERROR_STOP=1 -v status="$STATUS" -v detalhes="$DETALHES" 2>&1 <<'SQL'
select (to_regclass('public.registros_operacao') is not null) as existe \gset
\if :existe
  insert into public.registros_operacao (tipo, status, detalhes)
  values ('backup', :'status', :'detalhes'::jsonb);
  select 'registrado';
\else
  select 'tabela public.registros_operacao ainda não existe (v5 não aplicada) — registro ignorado';
\endif
SQL
)"; then
  erro "Não foi possível registrar o backup no banco."
  printf '%s\n' "$saida" | sed -E 's#postgres(ql)?://[^[:space:]]+#postgresql://***#g' | tail -n 5
  exit 1
fi
info "registros_operacao: $saida (status=$STATUS)"

#!/usr/bin/env bash
# Keepalive do Supabase Free (evita a pausa por 7 dias sem uso) — ADR-010.
# Faz login com o usuário TÉCNICO (perfil inativo, sem CRAS => sem acesso a dados),
# chama rpc/hoje (só devolve a data) e faz logout. Não existe RPC para anon.
#
# Entrada: SUPABASE_URL, SUPABASE_ANON_KEY (públicas), KEEPALIVE_EMAIL, KEEPALIVE_PASSWORD.
# Log: só códigos HTTP e "ok". Nenhum corpo de resposta, token ou senha é impresso.
DIR_SCRIPTS="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "$DIR_SCRIPTS/lib.sh"

for v in SUPABASE_URL SUPABASE_ANON_KEY KEEPALIVE_EMAIL KEEPALIVE_PASSWORD; do
  if [[ -z "${!v:-}" ]]; then
    erro "Secret $v ausente."
    exit 1
  fi
done
mascarar "$KEEPALIVE_PASSWORD"
mascarar "$KEEPALIVE_EMAIL"

BASE="${SUPABASE_URL%/}"
if [[ ! "$BASE" =~ ^https://[a-z0-9-]+\.supabase\.co$ ]]; then
  erro "VITE_SUPABASE_URL em formato inesperado (esperado https://<ref>.supabase.co)."
  exit 1
fi

TRAB="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/kpa.XXXXXXXX")"
trap 'rm -rf "$TRAB"' EXIT

# Cabeçalhos em arquivo (curl -H @arquivo): chave e token fora do argv.
printf 'apikey: %s\nContent-Type: application/json\n' "$SUPABASE_ANON_KEY" >"$TRAB/h_base"

chamar() { # metodo url arquivo_cabecalhos [arquivo_corpo]  -> imprime o código HTTP
  local metodo="$1" url="$2" cab="$3" corpo="${4:-}"
  local args=(-sS -o "$TRAB/resposta" -w '%{http_code}' --max-time 30 --retry 2 --retry-delay 5
              -X "$metodo" -H "@$cab")
  if [[ -n "$corpo" ]]; then args+=(--data-binary "@$corpo"); fi
  curl "${args[@]}" "$url" || echo "000"
}

# 1. Login (corpo montado pelo jq a partir do ambiente: senha fora do argv).
jq -n '{email: env.KEEPALIVE_EMAIL, password: env.KEEPALIVE_PASSWORD}' >"$TRAB/login.json"
codigo="$(chamar POST "$BASE/auth/v1/token?grant_type=password" "$TRAB/h_base" "$TRAB/login.json")"
rm -f "$TRAB/login.json"
if [[ "$codigo" != "200" ]]; then
  erro "Login do usuário técnico falhou (HTTP $codigo). Confira KEEPALIVE_EMAIL/KEEPALIVE_PASSWORD e se o projeto está pausado."
  exit 1
fi
TOKEN="$(jq -r '.access_token // empty' "$TRAB/resposta")"
REFRESH="$(jq -r '.refresh_token // empty' "$TRAB/resposta")"
rm -f "$TRAB/resposta"
mascarar "$TOKEN"
mascarar "$REFRESH"
[[ -n "$TOKEN" ]] || { erro "Login sem token."; exit 1; }
info "login: ok"

cp "$TRAB/h_base" "$TRAB/h_auth"
printf 'Authorization: Bearer %s\n' "$TOKEN" >>"$TRAB/h_auth"

# 2. Uma chamada real à API (PostgREST + Postgres).
printf '{}' >"$TRAB/vazio.json"
codigo="$(chamar POST "$BASE/rest/v1/rpc/hoje" "$TRAB/h_auth" "$TRAB/vazio.json")"
rm -f "$TRAB/resposta"
falhou=0
if [[ "$codigo" == "200" ]]; then
  info "rpc/hoje: ok"
else
  erro "rpc/hoje respondeu HTTP $codigo."
  falhou=1
fi

# 3. Logout (revoga a sessão do usuário técnico) — sempre, mesmo se o passo 2 falhou.
codigo="$(chamar POST "$BASE/auth/v1/logout" "$TRAB/h_auth")"
rm -f "$TRAB/resposta"
if [[ "$codigo" == "204" || "$codigo" == "200" ]]; then
  info "logout: ok"
else
  aviso "logout respondeu HTTP $codigo (o token expira sozinho em 1 h)."
fi
exit "$falhou"

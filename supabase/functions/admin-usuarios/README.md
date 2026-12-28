# Edge Function `admin-usuarios` (v5.1)

Cadastra usuários e gera senhas provisórias a partir do app, sem expor a `service_role` no navegador.
Contrato: `ARQUITETURA.md` seção 12. Publicação passo a passo: `docs/DEPLOY.md` seção 1.2.1.
Depende da migration `supabase/migrations/20261228060000_v5_1.sql`.

- Arquivo único (`index.ts`), para poder colar no editor do painel. Nome da função: `admin-usuarios`. Verify JWT: ligado.
- Segredo obrigatório: `SITE_ORIGINS` (origens separadas por vírgula, ex.: `https://codigogenial.github.io,http://localhost:5173`).
  `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` já são fornecidos pelo Supabase.
- Só admin **ativo** e **sem senha provisória pendente** (`trocar_senha = false`, conferido em `perfis` com a service_role e de novo
  no banco) pode chamar; admin recém-criado/redefinido recebe 403 "Defina sua nova senha antes de gerenciar usuários." até trocar a senha.
  Origem fora de `SITE_ORIGINS` recebe 403. Corpo limitado a 8 KB, inclusive sem `Content-Length` (413).

## Requisições (POST, JSON)

| Ação | Corpo | Resposta 200 |
|---|---|---|
| criar | `{acao:"criar", nome, email, telefone?, usuario?, papel, cras_id}` (`cras_id` opcional só para `admin`) | `{id, senha_provisoria}` |
| redefinir senha | `{acao:"redefinir_senha", user_id}` | `{senha_provisoria, sessoes_encerradas}` |

Erros: sempre `{erro: "<mensagem em português>"}` — 400 validação, 401 sessão inválida, 403 não-admin/origem,
404 usuário não encontrado, 405 método, 409 e-mail/nome de usuário já existe ou usuário inativo, 413 corpo grande, 500 interno.
No `supabase-js`, erros não-2xx chegam em `error` (FunctionsHttpError); a mensagem está em `await error.context.json()`.

## Comportamento

- Senha provisória: 14 caracteres via `crypto.getRandomValues`, com maiúscula, minúscula, dígito e símbolo, sem
  caracteres ambíguos (I, O, l, o, 0, 1). Nunca é gravada nem registrada em log; o perfil fica com `trocar_senha = true`.
- Criar: se completar o perfil falhar, o usuário recém-criado é apagado (rollback).
- Redefinir: só para perfis ativos e nunca para si mesmo; a troca pela API admin do Auth é reforçada pela RPC
  `admin_usuario_concluir_redefinicao`, que apaga sessões e refresh tokens do usuário (`sessoes_encerradas`).
  Tokens de acesso já emitidos valem até expirar (até 1 h), e com `trocar_senha = true` o app exige a troca de senha antes de qualquer outra tela.
- Tudo fica em `auditoria_usuarios` (imutável; sem senha e sem e-mail).
- Logs: só etapa e códigos técnicos (nunca senha, e-mail, telefone ou token).

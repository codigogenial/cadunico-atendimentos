# Registro de Atendimentos — CadÚnico Carnaubal

Sistema web **gratuito** para os funcionários dos CRAS registrarem os atendimentos realizados no dia
(substitui o formulário Access "Registro de Atendimentos Realizados").

- Frontend: Vite + React + TypeScript, publicado no **GitHub Pages**.
- Banco, login e API: **Supabase** (plano Free), com segurança por políticas RLS.

Documentação:

- [ARQUITETURA.md](ARQUITETURA.md) — contrato do sistema (tabelas, papéis, telas).
- [docs/DEPLOY.md](docs/DEPLOY.md) — como colocar no ar (Supabase + GitHub Pages).

## Rodar localmente

Pré-requisito: Node.js 20+ (recomendado 24).

```bash
cd web
npm install
cp .env.example .env.local   # no Windows: copy .env.example .env.local
# edite .env.local com a URL do projeto e a chave anon (pública) do Supabase
npm run dev
```

Outros comandos (dentro de `web/`):

| Comando | O que faz |
|---|---|
| `npm test` | roda os testes (Vitest) |
| `npm run build` | verifica tipos e gera `web/dist` |
| `npm run preview` | serve o build localmente |

> Nunca coloque a chave **service_role** no `.env.local`, no código ou nos secrets do GitHub usados pelo frontend.

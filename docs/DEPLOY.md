# Como colocar o sistema no ar (passo a passo, custo zero)

Este guia é para quem nunca usou Supabase ou GitHub. Siga na ordem. Tempo estimado: 40 minutos.

Você vai usar dois serviços gratuitos:

- **Supabase** (plano Free): guarda os dados e faz o login dos usuários.
- **GitHub Pages**: hospeda o site (as telas do sistema).

Nenhum deles pede cartão de crédito nos planos usados aqui.

---

## Parte 1: Supabase (banco de dados e login)

### 1.1 Criar a conta e o projeto

1. Acesse <https://supabase.com> e clique em **Start your project**. Entre com uma conta do GitHub ou com um e-mail.
2. Clique em **New project**.
3. Preencha:
   - **Name**: `apontamento-cras` (ou outro nome).
   - **Database Password**: clique em **Generate a password** e **guarde essa senha num local seguro**. Ela só é necessária para backup (Parte 4).
   - **Region**: **South America (São Paulo)**.
   - **Plan**: **Free**.
4. Clique em **Create new project** e aguarde uns 2 minutos até o projeto ficar pronto.

### 1.2 Criar as tabelas (migration)

1. No menu da esquerda, abra **SQL Editor**.
2. Clique em **New query**.
3. Abra o arquivo `supabase/migrations/20261228000000_init.sql` deste repositório, copie **todo** o conteúdo e cole no editor.
4. Clique em **Run** (ou Ctrl+Enter). Deve aparecer `Success. No rows returned`.

> Rode a migration **uma única vez**. Se rodar de novo, vai aparecer erro dizendo que as tabelas já existem. Isso não estraga nada.

5. Agora a **segunda migration (segurança)**, obrigatória: **New query**, copie todo o conteúdo de `supabase/migrations/20261228010000_seguranca.sql`, cole e clique em **Run**. Deve aparecer `Success`.
   - Ela cria a função `salvar_atendimento` (o site **não consegue salvar atendimentos sem ela**), protege o último administrador e reforça as regras de acesso.
   - Pode ser rodada mais de uma vez sem problema. Se você já tinha rodado a init antes, basta rodar esta.
6. Por último a **terceira migration (versão 2)**, obrigatória para o site novo: **New query**, copie todo o conteúdo de `supabase/migrations/20261228020000_v2.sql`, cole e clique em **Run**. Deve aparecer `Success`.
   - Ela cria o registro do **tempo gasto** (cronômetro), as **solicitações de correção** e passa a permitir que **somente administradores** alterem ou excluam atendimentos já salvos (funcionários e coordenadores pedem a correção e um admin aprova ou rejeita).
   - Rode **depois** da init e da segurança. Pode ser rodada mais de uma vez sem problema.
   - **Se o sistema já está no ar**: rode esta migration **antes** (ou junto) de publicar o site novo no GitHub. O site novo não funciona sem ela; o site antigo continua cadastrando, mas o botão de editar dele deixa de funcionar para quem não é admin.
   - Para conferir, rode `supabase/tests/rls_test.sql` no SQL Editor: deve terminar sem erro (tudo é desfeito no final, nenhum dado de teste fica gravado).
7. Depois a **quarta migration (versão 3)**, obrigatória para o site novo: **New query**, copie todo o conteúdo de `supabase/migrations/20261228030000_v3.sql`, cole e clique em **Run**. Deve aparecer `Success`.
   - Ela torna **obrigatórios** o NIS (11 dígitos), o endereço e as ações realizadas nos novos atendimentos (os registros antigos não são alterados; quando um admin editar um registro antigo, terá de preencher esses campos), aceita pequenas diferenças no relógio do celular no cronômetro e, ao excluir um atendimento, recusa automaticamente os pedidos de correção pendentes dele.
   - Cria os campos do **perfil do usuário** (telefone, nome de usuário e foto) e o local onde as fotos ficam guardadas: um bucket **privado** chamado `avatares` no **Storage** do Supabase (limite de 1 MB por foto; JPEG, PNG ou WebP), com as regras de acesso (cada pessoa só envia a própria foto; só usuários logados e ativos veem as fotos).
   - Rode **depois** da init, da segurança e da v2. Pode ser rodada mais de uma vez sem problema.
   - Para conferir: em **Storage** deve aparecer o bucket `avatares` marcado como privado (sem o selo "Public"). **Não** marque o bucket como público.
   - **Se o sistema já está no ar**: rode esta migration **antes** (ou junto) de publicar o site novo. O site antigo continua funcionando, mas passa a receber a mensagem "Informe o NIS (11 dígitos)." se alguém tentar salvar sem NIS, endereço ou ações realizadas.
8. Por fim a **quinta migration (versão 4 — Gestão)**, obrigatória para o site novo: **New query**, copie todo o conteúdo de `supabase/migrations/20261228040000_v4.sql`, cole e clique em **Run**. Deve aparecer `Success`.
   - Ela cria a tabela de **metas individuais mensais** (`metas`: quantidade de atendimentos ou horas por mês, opcionalmente por tipo de atendimento) e as funções de **desempenho** usadas nos gráficos da página Gestão (`desempenho_diario` e `desempenho_horario`).
   - Regras de acesso: o **admin** define metas para qualquer pessoa; o **coordenador** define metas só para as pessoas do seu CRAS e **não** define a própria; o **funcionário** apenas vê as próprias metas. Os relatórios de desempenho aceitam no máximo 366 dias por consulta.
   - Rode **depois** da init, da segurança, da v2 e da v3. Pode ser rodada mais de uma vez sem problema. Não altera nenhum dado existente.
   - **Se o sistema já está no ar**: rode esta migration **antes** (ou junto) de publicar o site novo. O site antigo continua funcionando normalmente; só a página Gestão do site novo depende dela.
   - Para conferir: em **Table Editor** deve aparecer a tabela `metas` com o selo de RLS ativado, e `supabase/tests/rls_test.sql` deve continuar terminando sem erro.
9. **Versão 5** (ausências/feriados, relatório mensal, Melhorias e Novidades, registro de backups) — só **depois** de configurar o backup automático (**Parte 4**). Ordem obrigatória:
   1. **Actions → Backup → Run workflow** e espere o **✓ verde** (Parte 4.3). Sem backup verde, **não** continue.
   2. Se a v4 ainda não foi aplicada, aplique a v4 (item 8) — e rode o Backup de novo antes do passo seguinte.
   3. **New query** → todo o conteúdo de `supabase/migrations/20261228050000_v5.sql` → **Run** → `Success`.
   4. **New query** → todo o conteúdo de `supabase/seed_v5_novidades.sql` → **Run** (notas das versões; pode rodar de novo sem duplicar).
   5. Publique o site v5 **logo em seguida** (push na `main` ou **Actions → Deploy GitHub Pages → Run workflow**). Entre aplicar a v5 e publicar o site, "salvar meta" no site antigo dá erro de permissão — os dados não são afetados.
   6. Em **Administração**, confira o quadro "Último backup" (aparece depois do próximo backup).
   - O que a v5 faz no banco: cria `feriados`, `ausencias`, `auditoria_gestao` (histórico imutável), `versoes`, `melhorias`, `melhoria_eventos` (imutável), `melhoria_leituras`, `versao_leituras` e `registros_operacao`; acrescenta `metas.grupo`, `metas.ativo` (excluir meta passa a ser **desativar**) e `tipos_atendimento.marcadores`; troca o índice único das metas por `metas_unica_v5_idx` (cria o novo antes de remover o antigo). Ela **não apaga nem altera** dados existentes: todas as metas atuais ficam ativas e sem grupo. Pode ser rodada mais de uma vez sem erro (o seed também).
   - Metas, ausências, feriados, melhorias e versões passam a ser gravados **somente pelas funções do sistema** (o site). Mês encerrado: metas fecham no dia 1 do mês seguinte; ausências e feriados, no dia 5. Depois disso só o administrador altera, informando o motivo, e tudo fica na auditoria.
   - Para conferir (SQL Editor, **New query**):
     ```sql
     select count(*) as versoes_publicadas from public.versoes where publicada;            -- 4 (v1 a v4)
     select count(*) as metas_inativas from public.metas where not ativo;                  -- 0
     select indexname from pg_indexes where tablename = 'metas' and indexname like 'metas_unica%'; -- só metas_unica_v5_idx
     select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity; -- nenhuma linha
     ```
     E `supabase/tests/rls_test.sql` deve continuar terminando sem erro.
   - Regra permanente: migration já aplicada **nunca** é editada nem "rodada de novo com mudanças"; toda mudança vem numa migration nova. **Antes de qualquer migration, rode o Backup.**
10. **Versão 5.1 (cadastro de usuários pelo app)** — veja a seção **1.2.1** logo abaixo.

### 1.2.1 Versão 5.1 — cadastro de usuários pelo próprio app

Com a v5.1, o administrador cadastra pessoas em **Administração → Usuários → Novo usuário**. O sistema gera uma
**senha provisória** (mostrada uma única vez) e a pessoa é obrigada a criar a própria senha no primeiro acesso.
O botão **Gerar nova senha provisória** substitui o "esqueci a senha" por e-mail (que não funciona no plano gratuito
sem SMTP). São **duas partes**: a migration (banco) e a **Edge Function** `admin-usuarios` (um pequeno programa que roda
no servidor do Supabase; é ela que usa a chave `service_role`, que **nunca** vai para o site). Edge Functions estão
incluídas no plano gratuito.

**Ordem obrigatória:**

1. **Actions → Backup → Run workflow** e espere o **✓ verde** (Parte 4.3). Sem backup verde, **não** continue.
2. **Migration**: SQL Editor → **New query** → copie **todo** o conteúdo de `supabase/migrations/20261228060000_v5_1.sql` → **Run** → `Success`.
   - Ela só **acrescenta**: a coluna `perfis.trocar_senha` (todos os perfis atuais ficam `false`, nada muda para quem já usa),
     a função `senha_trocada`, a tabela `auditoria_usuarios` (histórico **imutável** de quem cadastrou quem e de cada senha
     provisória gerada; só administradores leem; **nunca** guarda senha nem e-mail) e duas funções que só a Edge Function
     pode executar. Pode ser rodada mais de uma vez sem erro.
   - Para conferir: **New query** → cole todo o `supabase/tests/v5_1_test.sql` → **Run** → deve terminar sem erro
     (tudo é desfeito no final). `supabase/tests/rls_test.sql` e `supabase/tests/v5_test.sql` devem continuar sem erro.
3. **Edge Function pelo painel** (sem instalar nada):
   1. Menu da esquerda → **Edge Functions** → **Deploy a new function** → **Via Editor**.
   2. Apague o código de exemplo do arquivo `index.ts`, abra `supabase/functions/admin-usuarios/index.ts` deste
      repositório, copie **todo** o conteúdo e cole no editor.
   3. No campo do nome da função (embaixo, à direita), escreva exatamente **`admin-usuarios`** (o site chama por esse nome).
   4. Clique em **Deploy function** e espere aparecer que a função foi publicada.
   5. Abra a função → aba **Details** (ou **Settings**) → confirme que **Enforce JWT Verification** / **Verify JWT** está
      **ligado** (é o padrão). A função também confere o login por conta própria e só aceita administradores ativos.
      > Se o projeto usa as **novas chaves de assinatura JWT** e o site receber "Invalid JWT" ao chamar a função,
      > desligar essa opção é seguro: a função valida o token e o perfil de administrador sozinha.
4. **Segredo `SITE_ORIGINS`**: **Edge Functions → Secrets** (ou **Manage secrets**) → **Add new secret**:
   - Name: `SITE_ORIGINS`
   - Value: `https://codigogenial.github.io` (endereço do site, **sem** a parte `/cadunico-atendimentos/` e sem barra no
     final). Para testar no computador, acrescente separado por vírgula: `https://codigogenial.github.io,http://localhost:5173`.
   - **Save**. Só essas origens conseguem chamar a função pelo navegador.
   - **Não** crie `SUPABASE_URL` nem `SUPABASE_SERVICE_ROLE_KEY`: o Supabase já fornece essas duas à função automaticamente.
     Nunca copie a chave `service_role` para o GitHub, para o site ou para mensagens.
5. Publique o site v5.1 (push na `main` ou **Actions → Deploy GitHub Pages → Run workflow**) **depois** dos passos 2 a 4.
6. Teste: entre como administrador → **Administração → Usuários → Novo usuário** → cadastre uma pessoa de teste →
   anote a senha provisória → saia → entre com o e-mail dela e a senha provisória → o site deve exigir
   **"Defina sua nova senha"**. Depois inative o usuário de teste (não exclua: usuários cadastrados pelo app ficam na
   auditoria e por isso **não podem ser excluídos** em Authentication → Users; inativar é o procedimento correto).

**Alternativa via Supabase CLI** (para quem já usa o CLI; mesmo resultado):

```bash
supabase login
supabase link --project-ref SEU_PROJECT_REF
supabase db push                                               # aplica a migration 20261228060000_v5_1.sql
supabase secrets set SITE_ORIGINS=https://codigogenial.github.io
supabase functions deploy admin-usuarios                       # verify JWT fica ligado por padrão
```

**Se algo der errado:** se o site mostrar "O cadastro pelo aplicativo ainda não foi ativado", confira os passos 3 e 4
(com `SITE_ORIGINS` ausente ou errado o navegador bloqueia a resposta, e as mensagens abaixo só aparecem nos **Logs**
da função). Nos Logs/respostas: "Função não configurada: defina o segredo SITE_ORIGINS." indica o passo 4;
"Origem não permitida." indica que o endereço do site não está em `SITE_ORIGINS` (confira `https://` e a ausência de barra
final); os registros da função ficam em **Edge Functions → admin-usuarios → Logs** e **nunca** contêm senha, e-mail ou token.
Os cadastros pelo painel (**Authentication → Users → Add user**, item 1.7) continuam funcionando normalmente.

### 1.3 Carregar os CRAS e os tipos de atendimento (seed)

1. No SQL Editor, clique em **New query** de novo.
2. Copie todo o conteúdo de `supabase/seed.sql`, cole e clique em **Run**.
3. Esse arquivo pode ser rodado mais de uma vez sem duplicar nada.
4. Os CRAS de exemplo são `CRAS I`, `CRAS II` e `Sede CadÚnico`. Depois você pode renomeá-los ou criar outros na tela **Administração** do sistema, ou em **Table Editor → cras**.

### 1.4 Desativar o cadastro público

Só o administrador cria usuários. Ninguém pode se cadastrar sozinho.

1. Menu **Authentication → Sign In / Providers** (em versões antigas do painel: **Authentication → Providers** e **Settings**).
2. Desligue **Allow new users to sign up**.
3. Em **Email**, confirme que o provedor está ligado (é ele que permite login com e-mail e senha).
4. Se o painel mostrar a opção de tamanho mínimo da senha (**Minimum password length**), coloque **8** ou mais.
5. Deixe **Allow anonymous sign-ins** desligado.
6. Deixe **Confirm email** ligado (os usuários criados com **Auto Confirm User** no passo 1.7 já entram confirmados).
7. Se aparecer **Secure email change** (troca de e-mail confirmada nos dois endereços), deixe **ligado**.
8. Se aparecer **Secure password change** / **Require reauthentication** (pedir nova autenticação para trocar a senha), **ligue**.
9. Se aparecer **Prevent use of leaked passwords**, ligue (em alguns planos só existe no pago; se não aparecer, ignore).
10. Em **Email → Email OTP Expiration** (validade do link de "esqueci a senha"), coloque **3600** segundos (1 hora) ou menos.
11. Clique em **Save**.

Outras proteções (menu **Authentication → Rate Limits**, se existir na sua versão do painel):
- mantenha os limites padrão ou mais baixos; **não aumente** os limites de e-mails enviados, de login e de verificação de OTP;
- em **Authentication → Attack Protection**, se houver CAPTCHA gratuito (hCaptcha/Turnstile), pode ser ligado depois. Isso exige mudança no site, então só faça com apoio técnico.

E em **Authentication → Sessions** (se existir): deixe **Detect and revoke compromised refresh tokens** ligado. Opcionalmente defina **Inactivity timeout** (por exemplo, 8 horas) para encerrar sessões esquecidas em computadores compartilhados.

### 1.5 Configurar o endereço do site (Site URL)

Faça isso depois de saber o endereço do GitHub Pages (Parte 2). O formato é:

```
https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/
```

1. Menu **Authentication → URL Configuration**.
2. **Site URL**: cole o endereço acima.
3. **Redirect URLs**: clique em **Add URL** e adicione **exatamente** (sem `*` nem `**`):
   - `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`
   - (opcional, só enquanto testa no seu computador) `http://localhost:5173/`. **Remova** depois de colocar no ar.
4. Salve.

> **Por que sem curinga (`*`)?** O link de "esqueci a senha" leva um código de acesso. Se a lista aceitar qualquer endereço parecido (por exemplo `https://*.github.io/**`), um golpista pode pedir um link para o e-mail de um funcionário apontando para um site dele e capturar o acesso quando o funcionário clicar. Com o endereço exato, o Supabase recusa qualquer outro destino.

### 1.6 E-mails ("esqueci a senha" e convites)

O servidor de e-mail que vem com o Supabase gratuito é só para testes. Ele envia poucos e-mails por hora e **apenas para os e-mails da equipe do projeto Supabase**. Na prática, o "esqueci a senha" não chega aos funcionários.

Você tem duas opções:

- **Mais simples**: o administrador define a senha de cada usuário ao criá-lo (passo 1.7). Quando alguém esquecer a senha, o admin abre **Authentication → Users**, clica no usuário e troca a senha.
- **Com e-mail funcionando, também grátis**: configure um SMTP próprio em **Authentication → Emails → SMTP Settings**. Serve, por exemplo, o plano gratuito da Brevo (300 e-mails/dia) ou uma conta Gmail com "senha de app".

### 1.7 Criar os usuários (funcionários)

1. Menu **Authentication → Users → Add user → Create new user**.
2. Informe o **e-mail** e uma **senha** com pelo menos 8 caracteres. Marque **Auto Confirm User**.
3. Clique em **Create user**.
4. O sistema cria sozinho o perfil desse usuário com papel `funcionario`, **sem CRAS**. Enquanto não tiver CRAS, o usuário entra mas vê "aguardando liberação" e não consegue registrar atendimentos.
5. Repita para cada funcionário.

> A partir da v5.1 (seção 1.2.1) o administrador também pode cadastrar pelo próprio site, em **Administração → Usuários → Novo usuário**.

> O nome de exibição começa igual à parte do e-mail antes do `@`. O admin pode corrigir o nome e definir o CRAS e o papel na tela **Administração → Usuários**.

### 1.8 Promover o primeiro administrador

Crie o seu próprio usuário (passo 1.7). Depois, no **SQL Editor**, rode o comando abaixo, trocando o e-mail e o nome do CRAS:

```sql
update public.perfis
   set papel   = 'admin',
       cras_id = (select id from public.cras where nome = 'Sede CadÚnico'),
       nome    = 'Seu Nome'
 where email = 'seu-email@exemplo.com';
```

Deve aparecer `Success. 1 rows affected`. Se aparecer `0 rows`, o e-mail está diferente do cadastrado. Confira em **Authentication → Users**.

A partir daí, o admin gerencia tudo pela tela **Administração** do sistema:

- papel de cada usuário: `funcionario`, `coordenador` ou `admin`;
- CRAS de cada usuário;
- ativar e desativar usuários.

Para desativar um usuário, marque-o como **inativo** em vez de excluí-lo. Excluir não é possível quando a pessoa já tem atendimentos registrados, e o histórico precisa ser preservado.

Se quiser fazer o mesmo por SQL, os comandos são estes:

```sql
-- tornar alguém coordenador do CRAS I
update public.perfis
   set papel = 'coordenador',
       cras_id = (select id from public.cras where nome = 'CRAS I')
 where email = 'coordenadora@exemplo.com';

-- liberar um funcionário no CRAS II
update public.perfis
   set cras_id = (select id from public.cras where nome = 'CRAS II')
 where email = 'funcionario@exemplo.com';
```

### 1.9 Pegar a URL e a chave pública do projeto

1. Menu **Project Settings → API** (ou **Project Settings → API Keys** / **Data API**).
2. Anote:
   - **Project URL**, algo como `https://abcdefghijkl.supabase.co`.
   - **anon public key**, também chamada de **publishable key** (começa com `eyJ...` ou `sb_publishable_...`).

> A chave **anon/publishable** é pública por natureza e pode ir para o site. A segurança está nas regras do banco (RLS).
> **NUNCA** copie a chave **service_role** nem a **secret key** para o site, para o GitHub ou para mensagens. Ela ignora todas as regras de segurança.

---

## Parte 2: GitHub (código e site)

### 2.1 Criar o repositório

1. Crie uma conta em <https://github.com>, se ainda não tiver.
2. Clique em **New repository**.
3. Dê um nome, por exemplo `apontamento-cras`.
4. Escolha a visibilidade:
   - **Public**: o GitHub Pages é grátis para repositórios públicos em contas gratuitas. O código fica visível, mas **nenhum dado nem senha fica no código**.
   - **Private**: o Pages exige um plano pago do GitHub.
5. Envie os arquivos deste projeto para o repositório. Pode usar o botão **Add file → Upload files** ou o `git push`. A branch deve ser a **`main`**.

### 2.2 Cadastrar os segredos (secrets)

1. No repositório, abra **Settings → Secrets and variables → Actions → New repository secret**.
2. Crie dois secrets:

   | Nome | Valor |
   |---|---|
   | `VITE_SUPABASE_URL` | a Project URL do passo 1.9 |
   | `VITE_SUPABASE_ANON_KEY` | a anon/publishable key do passo 1.9 |

### 2.3 Ativar o GitHub Pages

1. Abra **Settings → Pages**.
2. Em **Build and deployment → Source**, escolha **GitHub Actions**.
3. A publicação é feita pelo workflow `.github/workflows/deploy.yml`, que já está no repositório. Ele roda a cada push na `main`.
4. Para publicar a primeira vez, faça um push ou abra **Actions → (workflow de deploy) → Run workflow**.
5. Quando o workflow terminar com sucesso, o endereço aparece em **Settings → Pages**, no formato `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`.
6. Volte ao passo **1.5** e configure esse endereço no Supabase.
7. Marque **Enforce HTTPS** em **Settings → Pages** (normalmente já vem marcado).

### 2.4 Proteções do repositório (grátis, recomendadas)

1. **Settings → Actions → General → Workflow permissions**: escolha **Read repository contents and packages permissions** (o workflow já pede só o que precisa).
2. Na mesma tela, em **Fork pull request workflows**, mantenha a exigência de aprovação para contribuidores externos.
3. **Settings → Environments → github-pages → Deployment branches**: deixe só a `main`.
4. **Settings → Branches → Add branch ruleset** (ou *branch protection*) para `main`: bloqueie *force push* e exclusão.
5. **Settings → Code security**: ligue **Dependabot alerts**, **Dependabot security updates** e **Secret scanning / Push protection**. O arquivo `.github/dependabot.yml` já está no repositório.
6. Ative a **verificação em duas etapas (2FA)** na sua conta do GitHub **e** na conta do Supabase. Quem controla essas contas controla o sistema.
7. Nunca coloque arquivos `.env`, backups (`.sql`, `.csv`) ou planilhas exportadas no repositório. O `.gitignore` já bloqueia `.env`, mas **backups e CSV não**: guarde-os fora da pasta do projeto.

### 2.5 Testar

1. Abra o endereço do site e entre com o usuário admin.
2. Libere um funcionário de teste (defina o CRAS dele).
3. Entre como esse funcionário e registre um atendimento.
4. Entre como admin ou coordenador e confira o atendimento no **Painel**.

---

## Parte 3: Avisos importantes do plano gratuito

- **Pausa por inatividade**: no plano Free, o Supabase **pausa o projeto depois de 7 dias sem nenhum acesso**. O workflow **Keepalive** (Parte 4) acessa o sistema 2 vezes por semana para evitar isso em férias e recessos. Se mesmo assim pausar, entre no painel do Supabase e clique em **Restore project** (os dados não se perdem). Projeto pausado por **mais de 90 dias** não pode mais ser restaurado pelo painel — só pelo backup.
- **Limites**: 500 MB de banco (dá para muitos anos de atendimentos de texto) e 2 projetos ativos por conta.
- **Sem backup automático para baixar** no plano Free. Por isso o repositório tem o workflow **Backup** semanal cifrado (Parte 4).

---

## Parte 4: Backup automático e "manter acordado" (gratuito)

O guia completo, para leigos, está em **[docs/BACKUP.md](BACKUP.md)**. Resumo do que configurar **uma vez**:

### 4.1 O que roda sozinho

| Workflow | Quando | O que faz |
|---|---|---|
| **Backup** (`.github/workflows/backup.yml`) | domingo 03:23 (Fortaleza) + manual | cópia completa do banco **cifrada (AES-256)**, guardada 90 dias em *Artifacts* |
| **Keepalive** (`.github/workflows/keepalive.yml`) | segunda e quinta 09:17 | login do usuário técnico → consulta a data → logout (evita a pausa de 7 dias) |
| **Restaurar (teste)** (`.github/workflows/restaurar-teste.yml`) | dia 1º, 04:41 | restaura o último backup num banco descartável e confere contagens e regras de segurança |

### 4.2 Configuração (lista exata)

1. **Senha do backup** (48 caracteres, comando PowerShell em BACKUP.md 2.1) guardada em **2 lugares fora do GitHub** (cofre de senhas + envelope lacrado).
2. **Usuário técnico** no Supabase: **Authentication → Users → Add user → Create new user** (e-mail institucional que não seja de pessoa, senha aleatória forte, **Auto Confirm User**), e **em seguida** no SQL Editor:
   ```sql
   update public.perfis set ativo = false, cras_id = null, nome = 'Sistema (keepalive)'
    where email = '<e-mail técnico>';
   ```
3. **GitHub → Settings → Environments → New environment** `backup` → *Deployment branches and tags*: **Selected branches** → regra `main`. Secrets do environment:
   - `SUPABASE_DB_URL` = Supabase → **Connect** → *Connection String* → *Type* URI → **Session pooler** (porta 5432), com `[YOUR-PASSWORD]` trocado pela senha do banco **codificada para URL** (`[uri]::EscapeDataString('senha')` no PowerShell);
   - `BACKUP_PASSPHRASE` = a senha do backup.
4. Environment `keepalive` (mesma restrição à `main`). Secrets: `KEEPALIVE_EMAIL`, `KEEPALIVE_PASSWORD` (do usuário técnico).
5. `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (repository secrets da Parte 2.2) são reaproveitados — nada a fazer.
6. *Settings → Actions → General → Workflow permissions* continua **Read repository contents** (cada workflow pede só o que precisa).
7. Rode **Actions → Keepalive → Run workflow** e **Actions → Backup → Run workflow**: os dois devem ficar **✓ verdes**. Depois do primeiro backup, rode também **Actions → Restaurar (teste) → Run workflow**.

### 4.3 Antes de toda migration

**Actions → Backup → Run workflow** (branch `main`) → espere o ✓ verde e confira que apareceu o artifact `backup-AAAA-MM-DD`. Só então rode a migration no SQL Editor.

### 4.4 Todo mês

Entre os dias 1 e 5: confira que **Restaurar (teste)** ficou verde, baixe o artifact do backup mais recente e guarde o `.zip` (**sem abrir**; ele continua cifrado) num local da Prefeitura com acesso restrito. Mantenha 12 meses. Detalhes, como abrir um backup no Windows (Gpg4win) e como restaurar em emergência: **[docs/BACKUP.md](BACKUP.md)**.

### 4.5 Cópia avulsa em planilha (opcional)

O CSV do Painel ou o **Export → CSV** do Table Editor continuam disponíveis para consultas pontuais, mas **não substituem o backup** (não levam usuários, regras de segurança nem a estrutura). Os arquivos contêm dados pessoais: guarde em pasta restrita e apague depois do uso.

**Cuidado**: a senha do banco, a connection string, a senha do backup e os arquivos abertos dão acesso total aos dados. Não envie por WhatsApp/e-mail e não coloque no repositório.

---

## Parte 5: LGPD (lembrete)

O sistema guarda nome, NIS, endereço e contato de famílias em situação de vulnerabilidade. Por isso:

- crie um usuário por pessoa e nunca compartilhe login;
- desative (inative) quem sair da equipe no mesmo dia;
- guarde os backups em local com acesso restrito e apague cópias antigas;
- não use a chave `service_role` fora do painel do Supabase;
- o CSV exportado no Painel contém dados pessoais: guarde em pasta restrita e apague depois do uso.

Detalhes, checklist completo e o que fazer em caso de incidente: **[docs/SECURITY.md](SECURITY.md)**.

---

## (Opcional) Usando o Supabase CLI em vez do SQL Editor

Para quem tem o CLI instalado:

```bash
supabase login
supabase link --project-ref SEU_PROJECT_REF   # o ref está na URL do painel
supabase db push                               # aplica supabase/migrations (init + seguranca + v2 + v3 + v4, em ordem)
# o seed não é aplicado pelo push no projeto hospedado: rode supabase/seed.sql no SQL Editor
```

O arquivo `supabase/config.toml` vale para o ambiente local do CLI. As configurações de Authentication do projeto na nuvem continuam sendo feitas pelo painel (Parte 1).

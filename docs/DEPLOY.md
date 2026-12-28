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

- **Pausa por inatividade**: no plano Free, o Supabase **pausa o projeto depois de 7 dias sem nenhum acesso**. Com o uso diário pelos CRAS isso não acontece. Em férias ou recesso longo, o projeto pode pausar. Para reativar, entre no painel do Supabase e clique em **Restore project**. Os dados não se perdem, mas o sistema fica fora do ar até alguém restaurar.
- **Limites**: 500 MB de banco (dá para muitos anos de atendimentos de texto) e 2 projetos ativos por conta.
- **Sem backup automático para baixar** no plano Free. Faça o backup você mesmo (Parte 4).

---

## Parte 4: Backup (gratuito)

Faça pelo menos **uma vez por mês**, e sempre antes de mudanças grandes.

### Opção A: planilha (CSV), sem instalar nada

1. No Supabase, abra **Table Editor**.
2. Para cada tabela (`atendimentos`, `atendimento_tipos`, `solicitacoes_correcao`, `perfis`, `cras`, `tipos_atendimento`), clique em **Export → Export to CSV**. Dependendo da versão do painel, o botão fica no menu "..." da tabela.
3. Guarde os arquivos numa pasta protegida. Eles contêm dados pessoais das famílias (veja a LGPD abaixo).

Também dá para exportar pelo SQL Editor: rode `select * from public.atendimentos where data >= '2026-01-01';` e clique em **Export → CSV**.

### Opção B: cópia completa do banco (pg_dump)

1. Instale o **Supabase CLI** (<https://supabase.com/docs/guides/cli>) ou o PostgreSQL client (`pg_dump`). Os dois são gratuitos.
2. No painel, clique em **Connect** (topo da página) e copie a connection string **Session pooler**. Troque `[YOUR-PASSWORD]` pela senha do banco do passo 1.1.
3. Rode:

```bash
# com o Supabase CLI
supabase db dump --db-url "postgresql://postgres.xxxx:SENHA@aws-0-sa-east-1.pooler.supabase.com:5432/postgres" -f backup_schema.sql
supabase db dump --db-url "postgresql://..." --data-only -f backup_dados.sql

# ou com pg_dump direto
pg_dump "postgresql://postgres.xxxx:SENHA@aws-0-sa-east-1.pooler.supabase.com:5432/postgres" \
  --schema=public --no-owner -f backup_completo.sql
```

**Cuidado**: a senha do banco e os arquivos de backup dão acesso total aos dados. Não envie por WhatsApp e não suba para o GitHub.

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

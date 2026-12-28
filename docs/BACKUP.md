# Backup, restauração e "manter acordado" — guia para quem não é da área de TI

Este guia explica, passo a passo, como o sistema protege os dados contra perda e o que
**você** precisa configurar uma única vez. Tempo estimado da configuração: 30 minutos.

> **Resumo em 4 linhas**
> 1. Todo domingo de madrugada o GitHub faz uma cópia completa do banco, **trancada com uma senha** (a "senha do backup").
> 2. Duas vezes por semana o GitHub "acessa" o Supabase para ele não entrar em pausa por falta de uso.
> 3. Todo dia 1º o GitHub testa sozinho se a cópia mais recente realmente pode ser restaurada.
> 4. Uma vez por mês, você baixa a cópia mais recente e guarda fora do GitHub.

---

## 1. O que é feito automaticamente

| O quê | Quando | Arquivo | O que faz |
|---|---|---|---|
| **Backup** | domingo, 03:23 (Fortaleza) e quando você mandar | `.github/workflows/backup.yml` | Copia todo o banco (tabelas, usuários de login, regras de segurança), compacta, **tranca com AES-256** usando a senha do backup e guarda a cópia no GitHub por **90 dias** (cerca de 13 cópias). Se a versão 5 já estiver instalada, anota o resultado na tela de Administração ("Último backup"). |
| **Keepalive** | segunda e quinta, 09:17 | `.github/workflows/keepalive.yml` | Entra no sistema com um **usuário técnico sem acesso a nada**, pergunta "que dia é hoje?" e sai. Isso evita que o Supabase gratuito pause o projeto depois de 7 dias sem uso (férias, recesso). Também impede que o GitHub desligue os agendamentos. |
| **Teste de restauração** | dia 1º de cada mês, 04:41 | `.github/workflows/restaurar-teste.yml` | Pega o backup mais recente, destranca, monta um banco **de mentira e descartável** dentro do próprio GitHub, restaura tudo e confere se a quantidade de registros de cada tabela bate e se as regras de segurança continuam iguais. **Não toca no banco real** (nem tem a senha dele). |

Se qualquer um deles falhar, o GitHub manda um **e-mail** para o dono do repositório e o
item aparece com um **X vermelho** em **Actions**.

### Por que a cópia é trancada com senha?

O repositório é **público** (é o que deixa o site gratuito). Isso significa que **qualquer
pessoa com conta no GitHub consegue baixar as cópias de backup**. Por isso elas são
cifradas com AES-256 antes de sair do computador do GitHub: sem a senha do backup, o
arquivo é inútil. Os registros (logs) mostram só "ok", tamanhos e quantidades — nunca
nomes, NIS ou endereços.

### O que **não** entra no backup

- **Fotos de perfil** (arquivos do Storage). Entram só os "dados sobre as fotos". Numa
  restauração de emergência, cada pessoa envia a foto de novo; até lá o sistema mostra as
  iniciais do nome.
- **Sessões abertas e tokens de login** (por segurança e LGPD). Depois de uma restauração,
  todos precisam entrar de novo — as **senhas continuam as mesmas**.
- Configurações do painel do Supabase (Authentication, URL do site). Elas estão anotadas no
  `docs/DEPLOY.md` e precisam ser refeitas num projeto novo.

---

## 2. Configuração (uma única vez)

Você vai criar: **uma senha do backup**, **a senha do banco no formato certo**, **um usuário
técnico** e **dois "environments" no GitHub** com 4 secrets.

### 2.1 Gerar a senha do backup (passphrase)

1. No Windows, abra o menu Iniciar, digite **PowerShell** e abra o **Windows PowerShell**.
2. Copie e cole o comando abaixo e tecle Enter:

   ```powershell
   $b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') })
   ```

3. Aparece uma sequência de **48 letras e números** (só `0-9` e `a-f`), por exemplo
   `3f9c0a...` (a sua será diferente). **Essa é a senha do backup.**
4. **Guarde-a em DOIS lugares fora do GitHub, antes de continuar:**
   - **Lugar 1 — cofre de senhas**: um gerenciador de senhas gratuito (Bitwarden ou
     KeePassXC) da conta institucional, com o nome "Senha do backup — Apontamento CRAS".
   - **Lugar 2 — envelope lacrado**: imprima (ou escreva com letra legível) a senha, a data
     e "Senha do backup do sistema de apontamento — não descartar"; lacre num envelope e
     entregue ao responsável para guardar no **cofre/arquivo da Secretaria**, longe do
     computador.
5. **Não** envie essa senha por e-mail ou WhatsApp, não salve em arquivo no computador e
   não coloque no repositório.

> **Sem a senha do backup, todas as cópias são inúteis — ninguém consegue recuperá-las,
> nem o GitHub, nem o Supabase.** Por isso os dois lugares.

### 2.2 Pegar a connection string do banco (Session pooler)

A "connection string" é o endereço completo do banco, com usuário e senha. Ela dá
**acesso total** aos dados: trate como a chave do arquivo.

1. Entre em <https://supabase.com/dashboard> e abra o projeto.
2. Clique no botão **Connect** (no topo da página, ao lado do nome do projeto).
3. Na janela que abre, aba **Connection String**:
   - **Type**: `URI`
   - **Method** (ou "Connection method"): escolha **Session pooler**
     (não use "Direct connection" — o GitHub não consegue alcançá-la — nem "Transaction pooler").
4. Copie o texto. Ele tem este formato (porta **5432**):

   ```
   postgresql://postgres.abcdefghijklmnop:[YOUR-PASSWORD]@aws-0-sa-east-1.pooler.supabase.com:5432/postgres
   ```

5. Troque `[YOUR-PASSWORD]` (inclusive os colchetes) pela **senha do banco** (a que foi
   criada com o projeto — `docs/DEPLOY.md`, passo 1.1).
   - Esqueceu a senha do banco? **Project Settings → Database → Reset database password**.
     Use **Generate a password** — e prefira uma senha só com letras e números. Guarde-a no
     mesmo cofre de senhas. (Trocar a senha do banco não afeta o site.)
6. **Se a senha do banco tiver símbolos** (`@ : / ? # [ ] % & + =` espaço etc.), ela precisa
   ser "codificada para URL". No PowerShell:

   ```powershell
   [uri]::EscapeDataString('COLE-A-SENHA-AQUI')
   ```

   Exemplo: `S@nha/1#` vira `S%40nha%2F1%23`. Use o resultado no lugar de `[YOUR-PASSWORD]`.
   Senha só com letras e números não muda.
7. O resultado final (sem colchetes, sem espaços) é o valor do secret `SUPABASE_DB_URL`.
   Não salve esse texto em arquivo; cole direto no GitHub no passo 2.5.

### 2.3 Criar o usuário técnico do keepalive

Esse usuário existe só para "acessar" o sistema 2 vezes por semana. Ele fica **inativo e
sem CRAS**: o banco recusa tudo para ele. Se a senha dele vazar, o máximo que alguém
consegue é saber a data de hoje.

1. Gere uma senha forte com o mesmo comando do passo 2.1 (outra execução, outra senha).
2. No Supabase: **Authentication → Users → Add user → Create new user**.
   - **Email**: um endereço que seja da Prefeitura/Secretaria e que **não** seja de uma
     pessoa, por exemplo `sistema.keepalive@SEU-DOMINIO` (não precisa receber e-mails).
   - **Password**: a senha gerada.
   - Marque **Auto Confirm User**.
   - Clique em **Create user**.
3. **Logo em seguida**, abra **SQL Editor → New query**, cole (trocando o e-mail) e clique em **Run**:

   ```sql
   update public.perfis
      set ativo = false, cras_id = null, nome = 'Sistema (keepalive)'
    where email = 'sistema.keepalive@SEU-DOMINIO';
   ```

   Deve aparecer `Success. 1 rows affected` (ou "1 row"). Se aparecer 0, confira o e-mail.
4. Na tela de Administração do sistema esse usuário aparece como **inativo**. **Nunca o
   ative** e nunca dê papel ou CRAS a ele.

### 2.4 Criar os environments no GitHub

"Environment" é um cofre de secrets que só a branch `main` pode abrir.

1. No repositório: **Settings → Environments → New environment**.
2. **Name**: `backup` → **Configure environment**.
3. Em **Deployment branches and tags**, troque "No restriction" por **Selected branches and
   tags** → **Add deployment branch or tag rule** → digite `main` → **Add rule**.
4. (Opcional, recomendado) Não marque "Required reviewers" — senão o backup agendado fica
   esperando aprovação.
5. Repita os passos 1 a 3 para um segundo environment chamado `keepalive`.

### 2.5 Cadastrar os secrets

1. **Settings → Environments → backup → Environment secrets → Add environment secret**:

   | Name | Value |
   |---|---|
   | `SUPABASE_DB_URL` | a connection string do passo 2.2 (Session pooler, porta 5432, senha codificada) |
   | `BACKUP_PASSPHRASE` | a senha do backup do passo 2.1 |

2. **Settings → Environments → keepalive → Environment secrets → Add environment secret**:

   | Name | Value |
   |---|---|
   | `KEEPALIVE_EMAIL` | o e-mail do usuário técnico (passo 2.3) |
   | `KEEPALIVE_PASSWORD` | a senha do usuário técnico |

3. Os secrets `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (do site) já existem em
   **Settings → Secrets and variables → Actions** e são reaproveitados pelo keepalive. Não
   precisa criar de novo.
4. **Nunca** cadastre a chave `service_role` / `secret key` do Supabase no GitHub.

### 2.6 Conferir a versão do Postgres (informativo)

No **SQL Editor**, rode `show server_version;` e anote o número (ex.: `17.4`). O teste de
restauração usa essa versão automaticamente; anotar ajuda em caso de emergência.

---

## 3. Rodar o backup manualmente (sempre antes de aplicar uma migration)

1. No repositório: **Actions** → na lista da esquerda, **Backup** → botão **Run workflow** →
   **Branch: main** → **Run workflow**.
2. Espere 2 a 5 minutos. Clique na execução que apareceu.
3. Tem que ficar com o **✓ verde**. No passo "Gerar backup cifrado" aparecem linhas como:

   ```
   Postgres 17; tamanho do banco: 12 MB de 500 MB.
   Backup pronto: backup-2026-12-28.tar.gpg (850 KB), sha256 3a7f...
   Tabelas: public.atendimentos=1520, public.cras=4, ..., auth.users=23
   ```

4. No fim da página, em **Artifacts**, aparece `backup-AAAA-MM-DD`. Só então aplique a migration.

**Se ficar vermelho**: abra o passo com X e leia a mensagem (em português). As mais comuns:

| Mensagem | O que fazer |
|---|---|
| `Secret SUPABASE_DB_URL ausente` / `BACKUP_PASSPHRASE ausente` | O secret não foi criado **dentro do environment `backup`** (passo 2.5), ou o nome está diferente. |
| `BACKUP_PASSPHRASE muito curta` | Gere a senha com o comando do passo 2.1 (48 caracteres). |
| `Não foi possível conectar ao banco` | Senha do banco errada ou não codificada (passo 2.2, item 6); ou usou "Direct connection"; ou o projeto está **pausado** (no Supabase, clique em **Restore project**). |
| `SUPABASE_DB_URL usa a porta 6543` | Copiou o "Transaction pooler". Pegue o **Session pooler** (porta 5432). |
| Execução fica "Waiting" | O environment pede aprovação (desmarque "Required reviewers") ou a branch não é `main`. |

---

## 4. Rotina mensal (5 minutos) — cópia fora do GitHub

O GitHub apaga cada cópia depois de 90 dias e não é um lugar para depender sozinho.
**Todo mês, entre os dias 1 e 5:**

1. **Actions → Restaurar (teste)**: a execução do dia 1º deve estar **✓ verde**. Se estiver
   vermelha, avise o responsável técnico (os backups podem não estar servindo).
2. **Actions → Backup** → clique na execução verde mais recente → em **Artifacts**, clique em
   `backup-AAAA-MM-DD` (precisa estar logado no GitHub). Baixa um `.zip`.
3. **Não abra nem descompacte.** Copie o `.zip` como está (ele continua trancado) para um
   local da Prefeitura/Secretaria com acesso restrito: pasta de rede institucional, HD
   externo ou pendrive guardado no cofre.
4. Mantenha as cópias dos **últimos 12 meses** e apague as mais antigas (LGPD: não guardar
   dados pessoais por mais tempo que o necessário).
5. Anote numa planilha simples: data, nome do arquivo, onde foi guardado, quem guardou.

**A cada 6 meses** (exercício): faça o passo 5 deste guia (abrir uma cópia no Windows) para
ter certeza de que a senha do backup guardada no envelope/cofre está correta. Apague os
arquivos abertos ao final.

---

## 5. Baixar e abrir (descriptografar) um backup no Windows

> Os arquivos abertos contêm **dados pessoais de famílias** (nome, NIS, endereço). Faça
> isso só quando necessário, num computador da Secretaria com senha, e **apague tudo no
> final** (Shift+Delete e esvaziar a Lixeira). Nunca envie por e-mail/WhatsApp.

1. Instale o **Gpg4win** (gratuito): <https://www.gpg4win.org> → Download → pode escolher
   "$0" e baixar. Na instalação, basta o componente **GnuPG** (Kleopatra é opcional).
2. Baixe o artifact (passo 4, item 2) e extraia o `.zip` numa pasta, por exemplo
   `C:\restauracao`. Dentro há dois arquivos:
   `backup-AAAA-MM-DD.tar.gpg` e `backup-AAAA-MM-DD.tar.gpg.sha256`.
3. Abra o **PowerShell** e vá até a pasta:

   ```powershell
   cd C:\restauracao
   ```

4. (Recomendado) Confira se o arquivo não foi alterado — os dois códigos devem ser iguais
   (o Windows mostra em maiúsculas, o arquivo em minúsculas; tanto faz):

   ```powershell
   (Get-FileHash .\backup-AAAA-MM-DD.tar.gpg -Algorithm SHA256).Hash
   Get-Content .\backup-AAAA-MM-DD.tar.gpg.sha256
   ```

5. Destranque (vai abrir uma janelinha pedindo a **senha do backup**):

   ```powershell
   gpg --output backup.tar.gz --decrypt .\backup-AAAA-MM-DD.tar.gpg
   ```

   Se aparecer `Bad session key` / "decryption failed", a senha está errada.
6. Descompacte (o Windows 10/11 já tem o `tar`):

   ```powershell
   tar -xzf backup.tar.gz
   ```

   Aparece a pasta `backup-AAAA-MM-DD` com:

   | Arquivo | Conteúdo |
   |---|---|
   | `manifest.json` | data, versão do Postgres, tamanho e **quantidade de registros por tabela** (sem dados pessoais) |
   | `roles.sql` | papéis do banco |
   | `schema.sql` | estrutura: tabelas, funções, regras de segurança (RLS) |
   | `data.sql` | **os dados** (inclui os usuários de login, com as senhas protegidas por hash) |
   | `auth_storage.sql` | gatilhos do login (criar perfil ao cadastrar usuário) e regras do Storage (fotos) |

---

## 6. Restauração de emergência (o projeto foi perdido ou apagado)

Use só se o projeto do Supabase não puder ser recuperado pelo painel (por exemplo, ficou
pausado por mais de 90 dias ou foi excluído). Precisa de: a cópia `.tar.gpg`, a senha do
backup e ~1 hora. Se possível, peça ajuda a alguém de TI.

1. **Abra o backup** no Windows (passo 5).
2. **Instale o psql** (gratuito): <https://www.postgresql.org/download/windows/> → "Download
   the installer" → versão igual à do `manifest.json` (campo `postgres.major`, ex.: 17). Na
   instalação, marque **somente "Command Line Tools"**. O `psql` fica em
   `C:\Program Files\PostgreSQL\17\bin\psql.exe`.
3. **Crie um projeto novo** no Supabase (Free, região São Paulo), como em `docs/DEPLOY.md`
   passo 1.1, com uma senha de banco **só com letras e números**. **Não** rode as migrations
   nem o seed: tudo vem do backup.
4. Pegue a connection string **Session pooler** do projeto novo (passo 2.2).
5. Baixe do repositório o arquivo `scripts/backup/pre_restauracao.sql` (abra-o no GitHub →
   botão **Download raw file**) e coloque dentro da pasta `backup-AAAA-MM-DD`.
   - Ele **impede uma falha de segurança**: sem ele, o Supabase novo daria a qualquer pessoa
     com a chave pública do site permissão para executar funções internas do sistema.
6. No PowerShell, dentro da pasta `backup-AAAA-MM-DD`, primeiro tire do `roles.sql` as linhas
   `ALTER ROLE ... SET ...` (configurações que só superusuário define; sem elas a restauração
   falha com "permission denied for parameter ..."; não são dados nem permissões):

   ```powershell
   Get-Content roles.sql | Where-Object { $_ -notmatch '^\s*ALTER ROLE .* SET ' } | Set-Content -Encoding utf8 roles_filtrado.sql
   ```

   Depois rode (uma linha só; troque a connection string):

   ```powershell
   & "C:\Program Files\PostgreSQL\17\bin\psql.exe" --single-transaction -v ON_ERROR_STOP=1 -f pre_restauracao.sql -f roles_filtrado.sql -f schema.sql -c "SET session_replication_role = replica" -f data.sql -c "SET session_replication_role = DEFAULT" -f auth_storage.sql "postgresql://postgres.NOVOREF:SENHA@aws-0-sa-east-1.pooler.supabase.com:5432/postgres"
   ```

   Se der erro, **nada é gravado** (é tudo ou nada). Anote a mensagem e peça ajuda.
7. No **SQL Editor** do projeto novo, rode as conferências:

   ```sql
   -- quantidades devem bater com "contagens" do manifest.json
   select 'atendimentos' t, count(*) from public.atendimentos
   union all select 'perfis', count(*) from public.perfis
   union all select 'auth.users', count(*) from auth.users;

   -- as fotos não vieram: o sistema volta a mostrar as iniciais
   update public.perfis set avatar_path = null where avatar_path is not null;
   ```

8. **Painel do Supabase do projeto novo** — refaça as configurações de `docs/DEPLOY.md`:
   cadastro público **desligado** (1.4), **Site URL** e **Redirect URLs** (1.5), e-mail (1.6).
   Em **Storage**, confira que o bucket `avatares` existe e está **Private** (se não
   existir, rode no SQL Editor só o trecho "insert into storage.buckets" da migration v3).
   Rode o **Security Advisor** (não pode haver "RLS disabled").
9. **GitHub**: atualize os secrets `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (Settings →
   Secrets and variables → Actions) com os do projeto novo e `SUPABASE_DB_URL` (environment
   `backup`) com a connection string nova. Depois **Actions → Deploy GitHub Pages → Run workflow**.
10. Teste: entre no site com o admin (mesma senha de antes), confira o Painel; avise a equipe
    que todos precisam entrar de novo e reenviar a foto (opcional).
11. Rode o **Backup** manualmente no projeto novo.
12. Apague a pasta `C:\restauracao` (Shift+Delete) e esvazie a Lixeira.

### Restaurar só uma tabela ou alguns registros (apagados por engano)

**Nunca** rode o `data.sql` inteiro por cima do banco em uso — ele duplicaria ou apagaria
dados lançados depois do backup. O caminho seguro:

1. Crie um **segundo projeto** Free temporário (o plano permite 2) e restaure o backup nele
   (passos 3 a 7 acima).
2. No projeto temporário, encontre os registros com um `select` no SQL Editor.
3. Copie para o projeto real **somente** o que falta (por exemplo, exportando o resultado em
   CSV e conferindo linha a linha antes de inserir), de preferência com ajuda de TI.
4. **Exclua o projeto temporário** ao terminar (Project Settings → General → Delete project).

---

## 7. Perguntas frequentes

**Perdi a senha do backup.** As cópias antigas não podem mais ser abertas. Gere uma senha
nova (passo 2.1), guarde nos dois lugares, troque o secret `BACKUP_PASSPHRASE` e rode o
Backup manualmente na hora. Descarte as cópias antigas guardadas fora do GitHub.

**A senha do backup vazou.** Troque o secret por uma nova e rode o Backup. As cópias antigas
(no GitHub e fora dele) continuam abríveis com a senha vazada: apague-as do GitHub
(**Actions** → execução → **Artifacts** → lixeira) e das cópias externas assim que houver
cópias novas suficientes.

**A connection string (ou a senha do banco) vazou.** No Supabase: **Project Settings →
Database → Reset database password**; monte a connection string nova e atualize
`SUPABASE_DB_URL`. Recomenda-se trocar a senha do banco **uma vez por ano** mesmo sem
vazamento.

**O keepalive falhou com HTTP 400.** E-mail/senha do usuário técnico errados nos secrets, ou o
usuário foi apagado. **HTTP 000/5xx**: projeto pausado ou fora do ar — entre no painel e
clique em **Restore project**.

**Ficou um tempo sem ninguém mexer no repositório. Os agendamentos param?** O GitHub desliga
agendamentos de repositório público após 60 dias sem atividade. O keepalive e o backup
religam um ao outro automaticamente; se mesmo assim pararem, a tela de Administração avisa
"backup atrasado" (versão 5) — basta abrir **Actions**, escolher o workflow e clicar em
**Enable workflow**.

**Quanto custa?** Nada: tudo roda nos minutos gratuitos do GitHub (repositório público) e no
plano Free do Supabase.

**O backup é igual ao do Supabase pago?** Não: o pago guarda cópias diárias e permite voltar a
qualquer minuto. Aqui, no pior caso, perdem-se os lançamentos desde o último domingo (ou
desde o último backup manual).

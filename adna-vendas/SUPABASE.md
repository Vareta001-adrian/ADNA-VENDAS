# SUPABASE.md — Adna Vendas (do zero)

Guia passo a passo para o Adrian criar o projeto novo no Supabase.
Não use o projeto antigo. Crie um projeto novo, com outro nome.

Tempo estimado: 10 a 15 minutos. Não precisa pagar nada, o plano gratuito serve.

## O que você vai precisar

- Um e-mail seu (pode ser o seu, não precisa ser o da Adna) para entrar no Supabase.
- Uma senha para o banco de dados. Crie uma senha forte e guarde. Ela não é a senha do aplicativo.
- O Gmail da Adna só vai ser usado depois, dentro do aplicativo, para criar a conta da loja.

## Passo 1 — Entrar no Supabase

1. Abra o navegador no computador e vá para: https://supabase.com
2. Clique em **Start your project** ou **Sign in**.
3. Entre com GitHub ou com e-mail e senha. Se for a primeira vez, crie a conta.
4. Se pedir para confirmar e-mail, confirme e volte.

## Passo 2 — Criar o projeto novo

1. Na tela inicial do Supabase, clique em **New project**.
2. Se pedir para escolher uma organização, escolha a sua ou crie uma com o nome `Adna Vendas`.
3. Preencha:
   - **Name:** `Adna Vendas`
   - **Database Password:** crie uma senha forte e anote em um lugar seguro. Clique em **Generate** se quiser que ele crie uma. Guarde essa senha.
   - **Region:** escolha **South America (São Paulo)** — é a mais perto do Brasil. O nome técnico é `sa-east-1`.
4. Clique em **Create new project**.
5. Aguarde 1 a 3 minutos. Não feche a aba. Vai aparecer a tela do projeto quando estiver pronto.

## Passo 3 — Pegar a URL e a chave anon

É aqui que muita gente se perde. São só 2 valores.

1. No menu da esquerda, clique em **Settings** (ícone de engrenagem, embaixo).
2. Clique em **API**.
3. Você vai ver:
   - **Project URL:** começa com `https://` e termina com `.supabase.co`
     Exemplo: `https://abcdefghijk.supabase.co`
   - **Project API keys — anon public:** uma chave bem longa que começa com `eyJ`
4. Copie os 2 valores e guarde em um bloco de notas por enquanto.

Também dá para achar pelo botão **Connect** no topo da tela, depois em **API Keys** ou **App Frameworks**. O lugar certo é o mesmo: URL + chave `anon`.

> Nunca copie a chave `service_role` ou `secret`. Ela é secreta e nunca vai para o site.
> Só usamos a chave `anon public`.

Depois, esses 2 valores vão para o arquivo `config.js` do aplicativo:

```js
window.ADNA_CONFIG = {
  SUPABASE_URL: "https://SEU-PROJETO.supabase.co",
  SUPABASE_ANON_KEY: "SUA-CHAVE-ANON-LONGA-COMECANDO-COM-eyJ"
};
```

Não cole a chave aqui no chat. Cole só no `config.js`.

## Passo 4 — Desligar a confirmação de e-mail

Sem isso, a Adna não consegue entrar na hora.

1. No menu da esquerda, clique em **Authentication**.
2. Clique em **Sign-in / Providers** ou em **Configuration**.
3. Procure **Email**.
4. Desligue a opção **Confirm email** / **Enable email confirmations**.
   Deixe desligado.
5. Deixe ligado o login por **Email e senha**.
6. Procure a opção de recuperação de senha e deixe ligada:
   **Allow password recovery** / **Enable password reset**.

Se o nome da opção estiver um pouco diferente na sua tela, é a opção que fala de confirmar e-mail. Desligue só essa.

## Passo 5 — Criar a tabela `dados`

É uma tabela só, com uma linha por conta.

1. No menu da esquerda, clique em **SQL Editor**.
2. Clique em **New query**.
3. Apague o que estiver na caixa e cole o código abaixo, inteiro:

```sql
-- Tabela única do Adna Vendas: uma linha por conta
create table if not exists public.dados (
  user_id uuid primary key references auth.users(id) on delete cascade,
  conteudo jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

-- Liga a proteção por linha (RLS)
alter table public.dados enable row level security;

-- Cada conta só lê a própria linha
create policy "Ler os proprios dados"
  on public.dados for select
  using (auth.uid() = user_id);

-- Cada conta só cria a própria linha
create policy "Criar os proprios dados"
  on public.dados for insert
  with check (auth.uid() = user_id);

-- Cada conta só atualiza a própria linha
create policy "Atualizar os proprios dados"
  on public.dados for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Cada conta só apaga a própria linha
create policy "Apagar os proprios dados"
  on public.dados for delete
  using (auth.uid() = user_id);
```

4. Clique em **Run** (ou aperte Ctrl + Enter).
5. Tem que aparecer **Success. No rows returned** ou uma mensagem de sucesso.
6. Se aparecer erro de política já existente, é porque rodou 2 vezes. Pode apagar as políticas antigas em **Authentication > Policies** ou me avisar com o print do erro.

## Passo 6 — Conferir se deu certo

1. No menu da esquerda, clique em **Table Editor**.
2. Tem que aparecer a tabela **dados** na lista.
3. Clique nela. Ela vai estar vazia, isso é normal.
4. As colunas têm que ser: `user_id`, `conteudo`, `atualizado_em`.
5. No menu **Authentication > Policies**, tem que aparecer as 4 políticas da tabela `dados`.

## Checklist final

Marque quando fizer:

- [ ] Projeto `Adna Vendas` criado em São Paulo
- [ ] Anotei a senha do banco de dados
- [ ] Copiei a Project URL
- [ ] Copiei a chave `anon public` (começa com `eyJ`)
- [ ] Desliguei a confirmação de e-mail
- [ ] Deixei ligada a recuperação de senha
- [ ] Rodei o SQL e deu sucesso
- [ ] A tabela `dados` aparece no Table Editor

## Se travar

Me diga em qual passo travou e, se puder, mande um print da tela.

- Não achou a URL e a chave? Me diga o que aparece quando clica em **Settings > API**.
- Deu erro no SQL? Copie a mensagem de erro inteira.
- Não achou a opção de confirmar e-mail? Me diga o que aparece em **Authentication**.

Depois que terminar, me avise: "Supabase pronto". Aí eu crio o aplicativo e coloco a URL e a chave no `config.js`.

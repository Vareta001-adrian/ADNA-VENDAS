-- supabase.sql - Adna Vendas (projeto novo, do zero)
-- Rodar em SQL Editor > New query. Ver SUPABASE.md, passo 5.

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

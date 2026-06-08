-- =====================================================================
-- SEGURANÇA: RLS (Row Level Security)
-- =====================================================================
-- Rode DEPOIS de trocar a chave do backend para a SERVICE ROLE key
-- (veja as instruções na conversa). Isso bloqueia o acesso direto ao
-- banco por quem tiver só a chave pública. A sua API (com service role)
-- continua funcionando porque a service role ignora o RLS.

alter table contas     enable row level security;
alter table transacoes enable row level security;
alter table contatos   enable row level security;

-- Sem nenhuma policy de SELECT/INSERT/etc para o papel "anon",
-- ninguém com a chave pública consegue ler ou escrever.
-- (A service role, usada pela sua API, ignora o RLS e segue funcionando.)
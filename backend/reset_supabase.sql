-- =====================================================================
-- RESET COMPLETO DO BANCO — Banco Digital (TechBank)
-- =====================================================================
-- Rode UMA vez no Supabase: SQL Editor -> New query -> cole tudo -> Run.
--
-- ATENÇÃO: este script APAGA as tabelas e recria do zero. Todas as contas
-- e transações de teste serão perdidas (você cria novas no app depois).
-- Como você quer redefinir, é exatamente o que precisa.
-- =====================================================================

-- 1) LIMPEZA: remove funções e tabelas antigas (se existirem).
drop function if exists realizar_pix(text, text, numeric);
drop function if exists realizar_deposito(text, numeric);
drop table if exists contatos   cascade;
drop table if exists transacoes cascade;
drop table if exists contas      cascade;

-- 2) TABELA: contas
create table contas (
    id           bigint generated always as identity primary key,
    email        text not null unique,
    senha        text not null,            -- guarda o HASH do bcrypt
    nome_titular text not null,
    saldo        numeric(15,2) not null default 0,
    criado_em    timestamptz default now()
);

-- 3) TABELA: transacoes
create table transacoes (
    id            bigint generated always as identity primary key,
    email_origem  text,                    -- nulo em depósitos
    email_destino text not null,
    valor         numeric(15,2) not null,
    tipo          text not null default 'PIX',   -- 'PIX' ou 'DEPOSITO'
    data_hora     timestamptz default now()
);

-- 4) TABELA: contatos (favoritos)
create table contatos (
    id            bigint generated always as identity primary key,
    dono_email    text not null,
    nome          text not null,
    email_contato text not null,
    criado_em     timestamptz default now()
);

-- 5) FUNÇÃO: PIX atômico (debita + credita + registra, tudo ou nada)
create or replace function realizar_pix(
    p_email_origem  text,
    p_email_destino text,
    p_valor         numeric
)
returns numeric
language plpgsql
as $$
declare
    v_saldo_origem numeric;
begin
    select saldo into v_saldo_origem
    from contas where email = p_email_origem for update;
    if not found then
        raise exception 'ORIGEM_NAO_ENCONTRADA';
    end if;

    perform 1 from contas where email = p_email_destino for update;
    if not found then
        raise exception 'DESTINO_NAO_ENCONTRADA';
    end if;

    if v_saldo_origem < p_valor then
        raise exception 'SALDO_INSUFICIENTE';
    end if;

    update contas set saldo = saldo - p_valor where email = p_email_origem;
    update contas set saldo = saldo + p_valor where email = p_email_destino;

    insert into transacoes (email_origem, email_destino, valor, tipo)
    values (p_email_origem, p_email_destino, p_valor, 'PIX');

    return v_saldo_origem - p_valor;
end;
$$;

-- 6) FUNÇÃO: depósito atômico (soma no saldo + registra)
create or replace function realizar_deposito(
    p_email text,
    p_valor numeric
)
returns numeric
language plpgsql
as $$
declare
    v_novo_saldo numeric;
begin
    update contas set saldo = saldo + p_valor
    where email = p_email
    returning saldo into v_novo_saldo;

    if not found then
        raise exception 'CONTA_NAO_ENCONTRADA';
    end if;

    insert into transacoes (email_origem, email_destino, valor, tipo)
    values (null, p_email, p_valor, 'DEPOSITO');

    return v_novo_saldo;
end;
$$;

-- =====================================================================
-- PRONTO. NÃO ligue o RLS agora (você está usando a chave publishable).
-- O RLS só deve ser ligado DEPOIS de trocar a chave para a service_role.
-- =====================================================================
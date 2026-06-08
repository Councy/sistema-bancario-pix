"""
Testes automatizados das regras de negócio do banco.

Como rodar (na pasta backend):
    pip install pytest httpx
    pytest -v

Estes testes NÃO usam o banco real: a gente substitui o Supabase por um
"dublê" (fake) que devolve respostas controladas. Assim os testes são rápidos,
não dependem de internet e nunca mexem em dados de verdade.
"""
import os

# Define variáveis ANTES de importar o main (ele exige isso ao subir).
os.environ.setdefault("SUPABASE_URL", "https://teste.supabase.co")
os.environ.setdefault("SUPABASE_KEY", "chave-de-teste")
os.environ.setdefault("JWT_SECRET", "segredo-de-teste")

import bcrypt
import pytest
from fastapi.testclient import TestClient

import main

client = TestClient(main.app)


def token_de(email: str) -> dict:
    """Gera um cabeçalho Authorization válido para um e-mail (sem tocar no banco)."""
    return {"Authorization": f"Bearer {main.criar_token(email)}"}


# --------------------------------------------------------------------------
# Dublê (fake) do Supabase: imita o encadeamento .table().select().eq()...
# --------------------------------------------------------------------------
class _Resultado:
    def __init__(self, data):
        self.data = data


class _Builder:
    def __init__(self, resultado):
        self._resultado = resultado

    # todos esses métodos só devolvem o próprio builder (ignoram os argumentos)
    def select(self, *a, **k): return self
    def eq(self, *a, **k): return self
    def or_(self, *a, **k): return self
    def order(self, *a, **k): return self
    def range(self, *a, **k): return self
    def insert(self, *a, **k): return self
    def delete(self, *a, **k): return self

    def execute(self):
        return self._resultado


class _Rpc:
    def __init__(self, retorno=None, erro=None):
        self._retorno = retorno
        self._erro = erro

    def execute(self):
        if self._erro:
            raise Exception(self._erro)
        return _Resultado(self._retorno)


class FakeSupabase:
    def __init__(self, dados_tabela=None, rpc_retorno=None, rpc_erro=None):
        self._dados = dados_tabela if dados_tabela is not None else []
        self._rpc_retorno = rpc_retorno
        self._rpc_erro = rpc_erro

    def table(self, _nome):
        return _Builder(_Resultado(self._dados))

    def rpc(self, _nome, _params):
        return _Rpc(retorno=self._rpc_retorno, erro=self._rpc_erro)


# --------------------------------------------------------------------------
# TESTES — regras que NEM tocam no banco (rodam antes de qualquer consulta)
# --------------------------------------------------------------------------
def test_pix_sem_token_retorna_401():
    resp = client.post("/pix/", json={
        "email_destino": "outro@x.com", "valor": 10, "senha_confirmacao": "x"
    })
    assert resp.status_code == 401


def test_pix_valor_zero_e_bloqueado():
    resp = client.post("/pix/",
        headers=token_de("eu@x.com"),
        json={"email_destino": "outro@x.com", "valor": 0, "senha_confirmacao": "x"})
    assert resp.status_code == 400
    assert "maior que zero" in resp.json()["detail"]


def test_pix_para_si_mesmo_e_bloqueado():
    resp = client.post("/pix/",
        headers=token_de("eu@x.com"),
        json={"email_destino": "eu@x.com", "valor": 10, "senha_confirmacao": "x"})
    assert resp.status_code == 400
    assert "si mesmo" in resp.json()["detail"]


def test_deposito_valor_zero_e_bloqueado():
    resp = client.post("/deposito/", headers=token_de("eu@x.com"), json={"valor": 0})
    assert resp.status_code == 400


def test_deposito_acima_do_limite_e_bloqueado():
    resp = client.post("/deposito/", headers=token_de("eu@x.com"), json={"valor": 999999})
    assert resp.status_code == 400


# --------------------------------------------------------------------------
# TESTES — usando o dublê do Supabase
# --------------------------------------------------------------------------
def test_pix_senha_errada_e_bloqueado(monkeypatch):
    # A conta de origem tem a senha "certa"; mandamos "errada".
    hash_certo = bcrypt.hashpw(b"certa", bcrypt.gensalt()).decode()
    fake = FakeSupabase(dados_tabela=[{"senha": hash_certo}])
    monkeypatch.setattr(main, "supabase", fake)

    resp = client.post("/pix/",
        headers=token_de("eu@x.com"),
        json={"email_destino": "outro@x.com", "valor": 10, "senha_confirmacao": "errada"})
    assert resp.status_code == 401
    assert "Senha de transação" in resp.json()["detail"]


def test_pix_saldo_insuficiente(monkeypatch):
    # Senha correta passa, mas a função do banco "reclama" de saldo insuficiente.
    hash_certo = bcrypt.hashpw(b"certa", bcrypt.gensalt()).decode()
    fake = FakeSupabase(dados_tabela=[{"senha": hash_certo}], rpc_erro="SALDO_INSUFICIENTE")
    monkeypatch.setattr(main, "supabase", fake)

    resp = client.post("/pix/",
        headers=token_de("eu@x.com"),
        json={"email_destino": "outro@x.com", "valor": 999999, "senha_confirmacao": "certa"})
    assert resp.status_code == 400
    assert "Saldo insuficiente" in resp.json()["detail"]


def test_pix_sucesso(monkeypatch):
    # Senha correta + função do banco devolve o novo saldo.
    hash_certo = bcrypt.hashpw(b"certa", bcrypt.gensalt()).decode()
    fake = FakeSupabase(dados_tabela=[{"senha": hash_certo}], rpc_retorno=90.0)
    monkeypatch.setattr(main, "supabase", fake)

    resp = client.post("/pix/",
        headers=token_de("eu@x.com"),
        json={"email_destino": "outro@x.com", "valor": 10, "senha_confirmacao": "certa"})
    assert resp.status_code == 200
    corpo = resp.json()
    assert corpo["novo_saldo"] == 90.0
    assert corpo["comprovante"]["para"] == "outro@x.com"
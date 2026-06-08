import os
from datetime import datetime, timedelta, timezone

import bcrypt
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordBearer
from jose import jwt, JWTError
from pydantic import BaseModel
from supabase import create_client, Client

# ---------------------------------------------------------------------------
# CONFIGURAÇÃO (lida do arquivo .env — nada de segredo escrito no código)
# ---------------------------------------------------------------------------
load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
JWT_SECRET = os.getenv("JWT_SECRET")
JWT_EXPIRA_HORAS = 1

if not all([SUPABASE_URL, SUPABASE_KEY, JWT_SECRET]):
    raise RuntimeError(
        "Faltam variáveis no .env. Confira SUPABASE_URL, SUPABASE_KEY e JWT_SECRET."
    )

supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)

app = FastAPI(title="API - Banco Digital Profissional")

# CORS: lista explícita (origem do Vite). Em produção, troque pelo seu domínio.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

oauth2 = OAuth2PasswordBearer(tokenUrl="login")


# ---------------------------------------------------------------------------
# MODELOS DE DADOS
# ---------------------------------------------------------------------------
class ContaCriar(BaseModel):
    nome_titular: str
    email: str
    senha: str
    saldo_inicial: float


class LoginDados(BaseModel):
    email: str
    senha: str


class TransferenciaPix(BaseModel):
    # A origem vem do token (de quem está logado), nunca do body.
    email_destino: str
    valor: float
    senha_confirmacao: str


class Deposito(BaseModel):
    valor: float


class ContatoCriar(BaseModel):
    nome: str
    email_contato: str


# ---------------------------------------------------------------------------
# FUNÇÕES DE APOIO (segurança / token)
# ---------------------------------------------------------------------------
def criar_token(email: str) -> str:
    expira = datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRA_HORAS)
    return jwt.encode({"sub": email, "exp": expira}, JWT_SECRET, algorithm="HS256")


def usuario_logado(token: str = Depends(oauth2)) -> str:
    """Lê o token e devolve o email de quem está logado. Barra com 401 se inválido."""
    try:
        dados = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        return dados["sub"]
    except JWTError:
        raise HTTPException(status_code=401, detail="Sessão inválida ou expirada. Faça login novamente.")


# ---------------------------------------------------------------------------
# ROTAS PÚBLICAS
# ---------------------------------------------------------------------------
@app.post("/contas/", status_code=201)
def criar_conta(conta: ContaCriar):
    if conta.saldo_inicial < 0:
        raise HTTPException(status_code=400, detail="O saldo inicial não pode ser negativo.")

    # Evita cadastro duplicado com mensagem amigável
    existe = supabase.table("contas").select("email").eq("email", conta.email).execute()
    if existe.data:
        raise HTTPException(status_code=400, detail="Já existe uma conta com este e-mail.")

    try:
        salt = bcrypt.gensalt()
        senha_segura = bcrypt.hashpw(conta.senha.encode("utf-8"), salt).decode("utf-8")
        nova_conta = {
            "email": conta.email,
            "senha": senha_segura,
            "nome_titular": conta.nome_titular,
            "saldo": conta.saldo_inicial,
        }
        supabase.table("contas").insert(nova_conta).execute()
        return {"mensagem": "Conta criada com sucesso!"}
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Erro ao criar conta: {str(e)}")


@app.post("/login/")
def fazer_login(credenciais: LoginDados):
    res = supabase.table("contas").select("*").eq("email", credenciais.email).execute()
    # Mensagem genérica de propósito: não revelamos se o e-mail existe.
    if not res.data:
        raise HTTPException(status_code=401, detail="E-mail ou senha inválidos.")

    usuario = res.data[0]
    if not bcrypt.checkpw(credenciais.senha.encode("utf-8"), usuario["senha"].encode("utf-8")):
        raise HTTPException(status_code=401, detail="E-mail ou senha inválidos.")

    return {
        "access_token": criar_token(usuario["email"]),
        "token_type": "bearer",
        "nome_titular": usuario["nome_titular"],
        "email": usuario["email"],
        "saldo": usuario["saldo"],
    }


# ---------------------------------------------------------------------------
# ROTAS PROTEGIDAS
# ---------------------------------------------------------------------------
@app.get("/me")
def quem_sou_eu(email_logado: str = Depends(usuario_logado)):
    res = (
        supabase.table("contas")
        .select("nome_titular, email, saldo")
        .eq("email", email_logado)
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=404, detail="Conta não encontrada.")
    return res.data[0]


@app.get("/contas/saldo")
def consultar_saldo(email_logado: str = Depends(usuario_logado)):
    res = supabase.table("contas").select("saldo").eq("email", email_logado).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Conta não encontrada.")
    return {"saldo": res.data[0]["saldo"]}


@app.get("/extrato/")
def consultar_extrato(
    email_logado: str = Depends(usuario_logado),
    limite: int = 10,
    offset: int = 0,
):
    """Extrato com paginação. 'limite' = quantos itens; 'offset' = a partir de qual.
    O frontend usa isso no botão 'Ver mais'."""
    limite = max(1, min(limite, 50))  # protege contra valores absurdos
    res = (
        supabase.table("transacoes")
        .select("*")
        .or_(f"email_origem.eq.{email_logado},email_destino.eq.{email_logado}")
        .order("data_hora", desc=True)
        .range(offset, offset + limite - 1)
        .execute()
    )
    return res.data


@app.post("/pix/")
def realizar_pix(transacao: TransferenciaPix, email_logado: str = Depends(usuario_logado)):
    if transacao.valor <= 0:
        raise HTTPException(status_code=400, detail="O valor do PIX deve ser maior que zero.")
    if email_logado == transacao.email_destino:
        raise HTTPException(status_code=400, detail="Você não pode enviar PIX para si mesmo.")

    origem_res = supabase.table("contas").select("senha").eq("email", email_logado).execute()
    if not origem_res.data:
        raise HTTPException(status_code=404, detail="Conta de origem não encontrada.")

    if not bcrypt.checkpw(
        transacao.senha_confirmacao.encode("utf-8"),
        origem_res.data[0]["senha"].encode("utf-8"),
    ):
        raise HTTPException(status_code=401, detail="Senha de transação incorreta. PIX bloqueado.")

    try:
        resultado = supabase.rpc(
            "realizar_pix",
            {
                "p_email_origem": email_logado,
                "p_email_destino": transacao.email_destino,
                "p_valor": str(transacao.valor),
            },
        ).execute()
        novo_saldo = resultado.data
    except Exception as e:
        msg = str(e)
        if "SALDO_INSUFICIENTE" in msg:
            raise HTTPException(status_code=400, detail="Saldo insuficiente.")
        if "DESTINO_NAO_ENCONTRADA" in msg:
            raise HTTPException(status_code=404, detail="Conta de destino não encontrada.")
        raise HTTPException(status_code=500, detail="Erro ao processar o PIX. Tente novamente.")

    # Dados para o comprovante na tela
    return {
        "mensagem": "PIX realizado com sucesso!",
        "novo_saldo": novo_saldo,
        "comprovante": {
            "tipo": "PIX",
            "de": email_logado,
            "para": transacao.email_destino,
            "valor": transacao.valor,
            "data_hora": datetime.now(timezone.utc).isoformat(),
        },
    }


@app.post("/deposito/")
def realizar_deposito(deposito: Deposito, email_logado: str = Depends(usuario_logado)):
    if deposito.valor <= 0:
        raise HTTPException(status_code=400, detail="O valor do depósito deve ser maior que zero.")
    if deposito.valor > 50000:
        raise HTTPException(status_code=400, detail="Depósito máximo por operação: R$ 50.000,00.")

    try:
        resultado = supabase.rpc(
            "realizar_deposito",
            {"p_email": email_logado, "p_valor": str(deposito.valor)},
        ).execute()
        return {"mensagem": "Depósito realizado com sucesso!", "novo_saldo": resultado.data}
    except Exception:
        raise HTTPException(status_code=500, detail="Erro ao processar o depósito.")


# ---------------------------------------------------------------------------
# CONTATOS (favoritos)
# ---------------------------------------------------------------------------
@app.get("/contatos/")
def listar_contatos(email_logado: str = Depends(usuario_logado)):
    res = (
        supabase.table("contatos")
        .select("*")
        .eq("dono_email", email_logado)
        .order("nome")
        .execute()
    )
    return res.data


@app.post("/contatos/", status_code=201)
def adicionar_contato(contato: ContatoCriar, email_logado: str = Depends(usuario_logado)):
    if contato.email_contato == email_logado:
        raise HTTPException(status_code=400, detail="Você não pode adicionar a si mesmo.")

    # Confere se a conta de destino existe
    destino = supabase.table("contas").select("email").eq("email", contato.email_contato).execute()
    if not destino.data:
        raise HTTPException(status_code=404, detail="Não existe conta com este e-mail.")

    # Evita contato duplicado
    ja_existe = (
        supabase.table("contatos")
        .select("id")
        .eq("dono_email", email_logado)
        .eq("email_contato", contato.email_contato)
        .execute()
    )
    if ja_existe.data:
        raise HTTPException(status_code=400, detail="Este contato já está salvo.")

    novo = {
        "dono_email": email_logado,
        "nome": contato.nome,
        "email_contato": contato.email_contato,
    }
    supabase.table("contatos").insert(novo).execute()
    return {"mensagem": "Contato salvo!"}


@app.delete("/contatos/{contato_id}")
def remover_contato(contato_id: int, email_logado: str = Depends(usuario_logado)):
    # Só remove se o contato for do próprio usuário (segurança)
    res = (
        supabase.table("contatos")
        .delete()
        .eq("id", contato_id)
        .eq("dono_email", email_logado)
        .execute()
    )
    return {"mensagem": "Contato removido."}
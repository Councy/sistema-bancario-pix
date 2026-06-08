# 🏦 TechBank — Banco Digital com PIX

API e dashboard de um banco digital com transferências PIX, construído como projeto de portfólio com foco em **boas práticas de back-end, segurança e integridade financeira**.

> ⚠️ Projeto educacional / de portfólio. Não processa dinheiro real.

---

## ✨ Funcionalidades

- **Autenticação com JWT** — login com token assinado; rotas protegidas por dependency de autenticação.
- **Senhas com hash (bcrypt)** — nenhuma senha é armazenada em texto puro.
- **Transferência PIX atômica** — débito, crédito e registro acontecem dentro de uma única transação no banco (tudo ou nada), com travamento de linha para evitar condições de corrida.
- **Depósito** em conta.
- **Extrato** com paginação ("ver mais") e filtro por tipo (entradas / saídas).
- **Contatos / favoritos** de PIX.
- **Atualização em tempo quase real** do saldo e do extrato.
- **Comprovante** de transferência.
- **Testes automatizados** das regras de negócio (pytest).
- **Segurança de banco** com Row Level Security (RLS) no Supabase.

---

## 🛠️ Tecnologias

**Back-end:** Python · FastAPI · Supabase (PostgreSQL) · bcrypt · python-jose (JWT) · pytest
**Front-end:** React · Vite · CSS customizado · lucide-react · react-hot-toast

---

## 🧠 Decisões de engenharia (o "porquê")

Algumas escolhas que valem ser destacadas:

**PIX como transação atômica.** Uma transferência envolve três operações (debitar, creditar, registrar). Se fossem feitas separadamente, uma falha no meio poderia fazer dinheiro "sumir". Por isso, essa lógica vive em uma função no PostgreSQL (`realizar_pix`), executada em uma única transação: ou tudo é aplicado, ou nada é. Um `SELECT ... FOR UPDATE` trava as contas envolvidas para evitar que duas transferências simultâneas corrompam o saldo.

**Dinheiro como `numeric`, não `float`.** Ponto flutuante acumula erros de arredondamento — inaceitável para valores financeiros. As colunas de saldo e valor usam `numeric(15,2)`.

**Identidade vinda do token, não do cliente.** A origem de um PIX é sempre o usuário autenticado (extraído do JWT), nunca um campo enviado pelo navegador. Isso impede que alguém transfira a partir da conta de outra pessoa.

**Segredos fora do código.** Credenciais ficam em variáveis de ambiente (`.env`), nunca versionadas.

---

## 🚀 Como rodar localmente

### Pré-requisitos
- Python 3.10+
- Node.js 18+
- Uma conta no [Supabase](https://supabase.com)

### 1. Banco de dados (Supabase)
No painel do Supabase, abra **SQL Editor** e rode o script de setup (`backend/reset_supabase.sql`) para criar as tabelas e funções. Em seguida, conceda as permissões à API e (opcionalmente) ative o RLS.

### 2. Back-end
```bash
cd backend
python -m venv venv
# Windows: venv\Scripts\activate   |   Linux/Mac: source venv/bin/activate
pip install -r requirements.txt

# Crie o arquivo .env a partir do modelo:
# copie .env.example para .env e preencha os valores
uvicorn main:app --reload
```
API disponível em `http://127.0.0.1:8000` · documentação interativa em `/docs`.

### 3. Front-end
```bash
cd frontend
npm install
npm run dev
```
App disponível em `http://localhost:5173`.

---

## 🧪 Testes

```bash
cd backend
pytest -v
```
Os testes cobrem as regras críticas do PIX (valor inválido, transferência para si mesmo, senha incorreta, saldo insuficiente) sem depender de banco real — usam um "dublê" do Supabase.

---

## 🔐 Segurança

- Senhas com hash bcrypt + salt.
- Autenticação via JWT com expiração.
- Variáveis sensíveis em `.env` (fora do versionamento).
- Row Level Security no banco; a API acessa via service role, e o front-end nunca fala direto com o banco.

---

## 📸 Capturas de tela

> _Adicione aqui prints do app (tela de login, dashboard, comprovante)._

---

## 📂 Estrutura

```
sistema-bancario-pix/
├── backend/
│   ├── main.py              # API FastAPI
│   ├── test_main.py         # testes (pytest)
│   ├── reset_supabase.sql   # criação de tabelas e funções
│   ├── rls.sql              # ativação do RLS
│   ├── requirements.txt
│   └── .env.example
└── frontend/
    ├── src/
    │   ├── App.jsx
    │   └── App.css
    └── package.json
```

---

## 👤 Autor

Desenvolvido por **Kauã Tadeu dos Santos Albano** como projeto de portfólio.
[LinkedIn](https://www.linkedin.com/in/kaua-tadeu/) · [GitHub](https://github.com/Councy)
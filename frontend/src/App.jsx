import { useState, useEffect } from 'react'
import toast, { Toaster } from 'react-hot-toast'
import {
  Eye, EyeOff, LogOut, Send, PlusCircle, Star, Trash2, X,
  ArrowUpRight, ArrowDownLeft, Wallet, CheckCircle2,
} from 'lucide-react'
import './App.css'

const API = 'http://127.0.0.1:8000'

const brl = (valor) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(Number(valor) || 0)

const apiFetch = (url, options = {}) => {
  const token = sessionStorage.getItem('token')
  return fetch(url, {
    ...options,
    headers: {
      ...options.headers,
      'Content-Type': 'application/json',
      Authorization: token ? `Bearer ${token}` : '',
    },
  })
}

// =========================================================================
// COMPONENTES PEQUENOS (modal de confirmação e de comprovante)
// =========================================================================
function ModalConfirmacao({ aberto, valor, destino, onConfirmar, onCancelar, enviando }) {
  if (!aberto) return null
  return (
    <div className="modal-overlay" onClick={onCancelar}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="modal-fechar" onClick={onCancelar}><X size={20} /></button>
        <h3>Confirmar transferência</h3>
        <p className="modal-aviso">PIX é instantâneo e não pode ser desfeito.</p>
        <div className="modal-resumo">
          <div><span>Valor</span><strong>{brl(valor)}</strong></div>
          <div><span>Para</span><strong>{destino}</strong></div>
        </div>
        <div className="modal-acoes">
          <button className="btn-sair" onClick={onCancelar} disabled={enviando}>Cancelar</button>
          <button className="btn-sucesso" onClick={onConfirmar} disabled={enviando}>
            {enviando ? 'Enviando...' : 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  )
}

function ModalComprovante({ comprovante, onFechar }) {
  if (!comprovante) return null
  const data = new Date(comprovante.data_hora).toLocaleString('pt-BR')
  return (
    <div className="modal-overlay" onClick={onFechar}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="comprovante-icone"><CheckCircle2 size={48} /></div>
        <h3 style={{ textAlign: 'center' }}>PIX enviado!</h3>
        <div className="modal-resumo">
          <div><span>Valor</span><strong>{brl(comprovante.valor)}</strong></div>
          <div><span>De</span><strong>{comprovante.de}</strong></div>
          <div><span>Para</span><strong>{comprovante.para}</strong></div>
          <div><span>Data</span><strong>{data}</strong></div>
        </div>
        <button className="btn-primario" style={{ width: '100%' }} onClick={onFechar}>
          Fechar
        </button>
      </div>
    </div>
  )
}

// =========================================================================
// APP PRINCIPAL
// =========================================================================
function App() {
  const [conta, setConta] = useState(null)
  const [isLogin, setIsLogin] = useState(true)

  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [saldoInicial, setSaldoInicial] = useState('')

  const [emailDestino, setEmailDestino] = useState('')
  const [valorPix, setValorPix] = useState('')
  const [senhaPix, setSenhaPix] = useState('')

  const [valorDeposito, setValorDeposito] = useState('')

  const [extrato, setExtrato] = useState([])
  const [filtro, setFiltro] = useState('todos') // todos | entrada | saida
  const [temMais, setTemMais] = useState(true)
  const [notificacao, setNotificacao] = useState('')

  const [contatos, setContatos] = useState([])
  const [nomeContato, setNomeContato] = useState('')
  const [emailContato, setEmailContato] = useState('')

  const [mostrarSaldo, setMostrarSaldo] = useState(true)
  const [autenticando, setAutenticando] = useState(false)
  const [enviandoPix, setEnviandoPix] = useState(false)
  const [depositando, setDepositando] = useState(false)
  const [carregandoSessao, setCarregandoSessao] = useState(true)

  const [modalAberto, setModalAberto] = useState(false)
  const [comprovante, setComprovante] = useState(null)

  // --- Restaura a sessão pelo token (a conta SEMPRE vem do token) ---
  useEffect(() => {
    const restaurar = async () => {
      const token = sessionStorage.getItem('token')
      if (!token) return setCarregandoSessao(false)
      try {
        const res = await apiFetch(`${API}/me`)
        if (res.ok) {
          const eu = await res.json()
          setConta({ nome_titular: eu.nome_titular, email: eu.email, saldo: eu.saldo })
        } else {
          sessionStorage.removeItem('token')
        }
      } catch (e) {
        console.error('Erro ao restaurar sessão:', e)
      } finally {
        setCarregandoSessao(false)
      }
    }
    restaurar()
  }, [])

  // --- Sincronização em tempo real (saldo + extrato + contatos) ---
  useEffect(() => {
    if (!conta) return

    const sincronizar = async () => {
      try {
        const resMe = await apiFetch(`${API}/me`)
        if (resMe.status === 401) return handleSair()
        if (resMe.ok) {
          const dados = await resMe.json()
          setConta((atual) => {
            if (!atual || dados.email !== atual.email) return atual
            if (dados.saldo > atual.saldo) {
              setNotificacao(`PIX recebido: ${brl(dados.saldo - atual.saldo)}`)
              setTimeout(() => setNotificacao(''), 5000)
            }
            return dados.saldo !== atual.saldo ? { ...atual, saldo: dados.saldo } : atual
          })
        }

        const resExtrato = await apiFetch(`${API}/extrato/?limite=10&offset=0`)
        if (resExtrato.ok) {
          const lista = await resExtrato.json()
          setExtrato(lista)
          setTemMais(lista.length === 10)
        }
      } catch (e) {
        console.error('Erro na sincronização:', e)
      }
    }

    const carregarContatos = async () => {
      try {
        const res = await apiFetch(`${API}/contatos/`)
        if (res.ok) setContatos(await res.json())
      } catch (e) { console.error(e) }
    }

    sincronizar()
    carregarContatos()
    const intervalo = setInterval(sincronizar, 3000)
    return () => clearInterval(intervalo)
  }, [conta?.email])

  const carregarMais = async () => {
    try {
      const res = await apiFetch(`${API}/extrato/?limite=10&offset=${extrato.length}`)
      if (res.ok) {
        const novos = await res.json()
        setExtrato((atual) => [...atual, ...novos])
        setTemMais(novos.length === 10)
      }
    } catch (e) { console.error(e) }
  }

  // --- Login / Cadastro ---
  const handleAuth = async (e) => {
    e.preventDefault()
    if (autenticando) return
    setAutenticando(true)

    const url = isLogin ? `${API}/login/` : `${API}/contas/`
    const body = isLogin
      ? { email, senha }
      : { nome_titular: nome, email, senha, saldo_inicial: parseFloat(saldoInicial) }

    try {
      const resposta = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const dados = await resposta.json()
      if (resposta.ok) {
        if (!isLogin) {
          setIsLogin(true)
          toast.success('Conta criada! Faça login para acessar.')
        } else {
          sessionStorage.setItem('token', dados.access_token)
          setConta({ nome_titular: dados.nome_titular, email: dados.email, saldo: dados.saldo })
          toast.success(`Bem-vindo, ${dados.nome_titular.split(' ')[0]}!`)
        }
      } else {
        toast.error(dados.detail || 'Não foi possível concluir.')
      }
    } catch {
      toast.error('Erro de conexão com o servidor.')
    } finally {
      setAutenticando(false)
    }
  }

  // --- PIX (com modal de confirmação) ---
  const abrirConfirmacaoPix = (e) => {
    e.preventDefault()
    const destino = emailDestino.trim()
    if (destino === conta.email) {
      return toast.error('Você não pode enviar PIX para a sua própria conta.')
    }
    const valor = parseFloat(valorPix)
    if (!valor || valor <= 0) return toast.error('Informe um valor válido.')
    if (valor > conta.saldo) return toast.error('Saldo insuficiente para este PIX.')
    if (!senhaPix) return toast.error('Digite sua senha para confirmar.')
    setModalAberto(true)
  }

  const confirmarPix = async () => {
    if (enviandoPix) return
    setEnviandoPix(true)
    try {
      const resposta = await apiFetch(`${API}/pix/`, {
        method: 'POST',
        body: JSON.stringify({
          email_destino: emailDestino.trim(),
          valor: parseFloat(valorPix),
          senha_confirmacao: senhaPix,
        }),
      })
      const dados = await resposta.json()
      if (resposta.ok) {
        setConta((prev) => ({ ...prev, saldo: dados.novo_saldo }))
        setEmailDestino(''); setValorPix(''); setSenhaPix('')
        setModalAberto(false)
        setComprovante(dados.comprovante) // abre o comprovante
        toast.success('PIX enviado com sucesso!')
      } else {
        toast.error(dados.detail || 'Não foi possível enviar o PIX.')
      }
    } catch {
      toast.error('Erro ao processar o PIX.')
    } finally {
      setEnviandoPix(false)
    }
  }

  // --- Depósito ---
  const handleDeposito = async (e) => {
    e.preventDefault()
    if (depositando) return
    const valor = parseFloat(valorDeposito)
    if (!valor || valor <= 0) return toast.error('Informe um valor válido.')
    setDepositando(true)
    try {
      const resposta = await apiFetch(`${API}/deposito/`, {
        method: 'POST',
        body: JSON.stringify({ valor }),
      })
      const dados = await resposta.json()
      if (resposta.ok) {
        setConta((prev) => ({ ...prev, saldo: dados.novo_saldo }))
        setValorDeposito('')
        toast.success(`Depósito de ${brl(valor)} realizado!`)
      } else {
        toast.error(dados.detail || 'Não foi possível depositar.')
      }
    } catch {
      toast.error('Erro ao processar o depósito.')
    } finally {
      setDepositando(false)
    }
  }

  // --- Contatos ---
  const adicionarContato = async (e) => {
    e.preventDefault()
    try {
      const res = await apiFetch(`${API}/contatos/`, {
        method: 'POST',
        body: JSON.stringify({ nome: nomeContato.trim(), email_contato: emailContato.trim() }),
      })
      const dados = await res.json()
      if (res.ok) {
        toast.success('Contato salvo!')
        setNomeContato(''); setEmailContato('')
        const lista = await (await apiFetch(`${API}/contatos/`)).json()
        setContatos(lista)
      } else {
        toast.error(dados.detail || 'Não foi possível salvar.')
      }
    } catch {
      toast.error('Erro ao salvar contato.')
    }
  }

  const removerContato = async (id) => {
    try {
      await apiFetch(`${API}/contatos/${id}`, { method: 'DELETE' })
      setContatos((atual) => atual.filter((c) => c.id !== id))
      toast.success('Contato removido.')
    } catch {
      toast.error('Erro ao remover.')
    }
  }

  const usarContato = (emailC) => {
    setEmailDestino(emailC)
    toast(`Destinatário: ${emailC}`, { icon: '✍️' })
  }

  const handleSair = () => {
    sessionStorage.removeItem('token')
    setConta(null); setSenha(''); setSenhaPix(''); setExtrato([]); setContatos([])
  }

  // Classifica cada transação para exibição e filtro
  const classificar = (tx) => {
    if (tx.tipo === 'DEPOSITO') return 'deposito'
    return tx.email_origem === conta?.email ? 'saida' : 'entrada'
  }

  const extratoFiltrado = extrato.filter((tx) => {
    if (filtro === 'todos') return true
    const cls = classificar(tx)
    if (filtro === 'entrada') return cls === 'entrada' || cls === 'deposito'
    return cls === 'saida'
  })

  return (
    <div className="container">
      <Toaster position="top-center" />
      {notificacao && <div className="notificacao-popup">{notificacao}</div>}

      <ModalConfirmacao
        aberto={modalAberto}
        valor={parseFloat(valorPix) || 0}
        destino={emailDestino}
        onConfirmar={confirmarPix}
        onCancelar={() => setModalAberto(false)}
        enviando={enviandoPix}
      />
      <ModalComprovante comprovante={comprovante} onFechar={() => setComprovante(null)} />

      <header className="header">
        <h1>TechBank</h1>
        <p>Dashboard Financeiro Seguro</p>
      </header>

      {carregandoSessao ? (
        <section className="card auth-card">
          <p style={{ textAlign: 'center' }}>Carregando...</p>
        </section>
      ) : !conta ? (
        <section className="card auth-card">
          <h2>{isLogin ? 'Acessar Conta' : 'Abrir Nova Conta'}</h2>
          <form onSubmit={handleAuth} className="form-grupo">
            {!isLogin && (
              <>
                <label htmlFor="nome">Nome Completo:</label>
                <input id="nome" required type="text" value={nome} onChange={(e) => setNome(e.target.value)} />
              </>
            )}
            <label htmlFor="email">E-mail (Chave PIX):</label>
            <input id="email" required type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <label htmlFor="senha">Senha:</label>
            <input id="senha" required type="password" value={senha} onChange={(e) => setSenha(e.target.value)} minLength="6" />
            {!isLogin && (
              <>
                <label htmlFor="saldoInicial">Depósito Inicial (R$):</label>
                <input id="saldoInicial" required type="number" step="0.01" value={saldoInicial} onChange={(e) => setSaldoInicial(e.target.value)} />
              </>
            )}
            <button type="submit" className="btn-primario" disabled={autenticando}>
              {autenticando ? 'Aguarde...' : isLogin ? 'Entrar' : 'Cadastrar'}
            </button>
          </form>
          <div className="toggle-auth">
            <button type="button" onClick={() => setIsLogin(!isLogin)} className="btn-toggle">
              {isLogin ? 'Criar conta gratuita' : 'Já sou cliente (Fazer login)'}
            </button>
          </div>
        </section>
      ) : (
        <div className="dashboard-grid">
          <div className="coluna-esquerda">
            <section className="card card-conta">
              <div className="header-conta">
                <div>
                  <p className="titular">Olá, <strong>{conta.nome_titular}</strong></p>
                  <span className="chave-badge">PIX: {conta.email}</span>
                </div>
                <button onClick={handleSair} className="btn-sair btn-icone">
                  <LogOut size={16} /> Sair
                </button>
              </div>
              <div className="saldo-box">
                <div className="saldo-topo">
                  <span>Saldo Atual</span>
                  <button className="btn-olho" onClick={() => setMostrarSaldo((v) => !v)} aria-label="Mostrar/ocultar saldo">
                    {mostrarSaldo ? <Eye size={18} /> : <EyeOff size={18} />}
                  </button>
                </div>
                <h3>{mostrarSaldo ? brl(conta.saldo) : 'R$ ••••••'}</h3>
              </div>
            </section>

            <section className="card card-deposito">
              <h2><Wallet size={18} /> Depositar</h2>
              <form onSubmit={handleDeposito} className="form-inline">
                <input type="number" step="0.01" placeholder="Valor (R$)" value={valorDeposito} onChange={(e) => setValorDeposito(e.target.value)} />
                <button type="submit" className="btn-primario btn-icone" disabled={depositando}>
                  <PlusCircle size={16} /> {depositando ? '...' : 'Depositar'}
                </button>
              </form>
            </section>

            <section className="card card-extrato">
              <h2>Histórico de Transações</h2>
              <div className="filtros">
                {['todos', 'entrada', 'saida'].map((f) => (
                  <button key={f} className={`chip ${filtro === f ? 'ativo' : ''}`} onClick={() => setFiltro(f)}>
                    {f === 'todos' ? 'Todos' : f === 'entrada' ? 'Entradas' : 'Saídas'}
                  </button>
                ))}
              </div>
              {extratoFiltrado.length === 0 ? (
                <p className="sem-movimento">Nenhuma movimentação por aqui.</p>
              ) : (
                <>
                  <ul className="lista-extrato">
                    {extratoFiltrado.map((tx) => {
                      const cls = classificar(tx)
                      const entrada = cls === 'entrada' || cls === 'deposito'
                      const titulo = cls === 'deposito' ? 'Depósito' : entrada ? 'PIX Recebido' : 'PIX Enviado'
                      const sub = cls === 'deposito'
                        ? 'Em conta'
                        : entrada ? `De: ${tx.email_origem}` : `Para: ${tx.email_destino}`
                      return (
                        <li key={tx.id} className={`item-extrato ${entrada ? 'entrada' : 'saida'}`}>
                          <div className="tx-info">
                            <strong className="tx-titulo">
                              {entrada ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />} {titulo}
                            </strong>
                            <span>{sub}</span>
                            <small>{new Date(tx.data_hora).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small>
                          </div>
                          <div className="tx-valor">{entrada ? '+ ' : '- '}{brl(tx.valor)}</div>
                        </li>
                      )
                    })}
                  </ul>
                  {temMais && filtro === 'todos' && (
                    <button className="btn-vermais" onClick={carregarMais}>Ver mais</button>
                  )}
                </>
              )}
            </section>
          </div>

          <div className="coluna-direita">
            <section className="card card-pix">
              <h2><Send size={18} /> Transferência PIX</h2>
              <form onSubmit={abrirConfirmacaoPix} className="form-grupo">
                <label htmlFor="emailDestino">E-mail do Destinatário:</label>
                <input id="emailDestino" required type="email" value={emailDestino} onChange={(e) => setEmailDestino(e.target.value)} />
                <label htmlFor="valorPix">Valor (R$):</label>
                <input id="valorPix" required type="number" step="0.01" value={valorPix} onChange={(e) => setValorPix(e.target.value)} />
                <hr className="divisor" />
                <label htmlFor="senhaPix" className="label-seguranca">Senha da Conta (Segurança):</label>
                <input id="senhaPix" required type="password" value={senhaPix} onChange={(e) => setSenhaPix(e.target.value)} placeholder="Confirme sua senha para enviar" />
                <button type="submit" className="btn-sucesso btn-icone">
                  <Send size={16} /> Confirmar e Enviar
                </button>
              </form>
            </section>

            <section className="card card-contatos">
              <h2><Star size={18} /> Contatos</h2>
              {contatos.length === 0 ? (
                <p className="sem-movimento">Salve seus destinatários frequentes.</p>
              ) : (
                <ul className="lista-contatos">
                  {contatos.map((c) => (
                    <li key={c.id} className="item-contato">
                      <button className="contato-usar" onClick={() => usarContato(c.email_contato)}>
                        <strong>{c.nome}</strong>
                        <span>{c.email_contato}</span>
                      </button>
                      <button className="btn-remover" onClick={() => removerContato(c.id)} aria-label="Remover contato">
                        <Trash2 size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={adicionarContato} className="form-inline form-contato">
                <input type="text" placeholder="Apelido" value={nomeContato} onChange={(e) => setNomeContato(e.target.value)} required />
                <input type="email" placeholder="E-mail" value={emailContato} onChange={(e) => setEmailContato(e.target.value)} required />
                <button type="submit" className="btn-primario btn-icone"><PlusCircle size={16} /></button>
              </form>
            </section>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
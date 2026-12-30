// js/app.js
// Interface: abas, KPIs, consolidação, gráficos, tabela, CSV, Excel, notas, anexos, histórico DE/PARA, excluídos, visualização somente leitura, trava por dono e alteração de senha.
// Nenhum dado vindo do banco é inserido via innerHTML: tudo passa por textContent.

let projetosCache = [];
let indicadoresCache = [];
let chartPrazoInstance = null;
let chartCustosInstance = null;
let anoSelecionado = null;
let sequenciaCarga = 0;
let ordenacao = { coluna: 'item_codigo', direcao: 'asc' };
let anexosAtuais = [];
let notasAtuais = [];

const CAMPOS_UPPER = ['f-cliente', 'f-resp', 'f-nome', 'f-nnp', 'f-molde'];
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const UNIDADES = ['MATRIZ', 'FILIAL'];
const CORES_UNIDADE = { MATRIZ: '#2563eb', FILIAL: '#d97706' };
const TOTAL_COLUNAS = 12;

const TITULOS_ABAS = {
  dashboard: 'Geral',
  consolidacao: 'Consolidação & Métricas',
  projetos: 'Gestão de Projetos',
  cadastro: 'Novo Projeto',
  excluidos: 'Projetos Excluídos'
};

const ROTULOS_CAMPOS = {
  unidade: 'Unidade',
  status: 'Status',
  cliente: 'Cliente',
  responsavel_npi: 'Responsável',
  tipo_projeto: 'Tipo',
  nome_projeto: 'Projeto',
  nnp: 'NNP',
  molde_produtos: 'Molde',
  custo_planejado: 'Custo Plan.',
  custo_executado: 'Custo Exec.',
  data_emissao_cronograma: 'Emissão',
  kickoff_planejado: 'Kickoff Plan.',
  kickoff_executado: 'Kickoff Exec.',
  entrega_planejada: 'Entrega Plan.',
  entrega_executada: 'Entrega Exec.',
  notas: 'Notas'
};

document.addEventListener('DOMContentLoaded', () => {
  configurarAbas();
  configurarEventos();
  iniciarAutenticacao();
});

/* ------------------------------------------------------------------ */
/* Utilitários de DOM                                                  */
/* ------------------------------------------------------------------ */

const $ = id => document.getElementById(id);

function el(tag, opcoes = {}, filhos = []) {
  const { classe, texto, ...atributos } = opcoes;
  const node = document.createElement(tag);
  if (classe) node.className = classe;
  if (texto !== undefined && texto !== null) node.textContent = String(texto);
  Object.entries(atributos).forEach(([chave, valor]) => node.setAttribute(chave, valor));
  node.append(...[].concat(filhos).filter(Boolean));
  return node;
}

function mostrarToast(mensagem, tipo = 'info') {
  const estilos = {
    sucesso: ['border-emerald-500', '✓', 'text-emerald-600'],
    erro: ['border-red-500', '✕', 'text-red-600'],
    aviso: ['border-amber-500', '!', 'text-amber-600'],
    info: ['border-blue-500', 'i', 'text-blue-600']
  };
  const [borda, icone, cor] = estilos[tipo] || estilos.info;

  const fechar = el('button', { type: 'button', classe: 'text-slate-400 hover:text-slate-700', texto: '×', 'aria-label': 'Fechar aviso' });
  const toast = el('div', {
    classe: `pointer-events-auto flex items-start gap-3 bg-white border border-slate-200 border-l-4 ${borda} rounded-lg shadow-lg px-4 py-3 text-sm`,
    role: tipo === 'erro' ? 'alert' : 'status'
  }, [
    el('span', { classe: `font-bold ${cor}`, texto: icone, 'aria-hidden': 'true' }),
    el('p', { classe: 'flex-1 text-slate-700', texto: mensagem }),
    fechar
  ]);
  fechar.addEventListener('click', () => toast.remove());
  $('toasts').append(toast);
  setTimeout(() => toast.remove(), tipo === 'erro' ? 9000 : 5000);
}

function confirmar({ titulo, mensagem, textoConfirmar = 'Confirmar' }) {
  const dialogo = $('modal-confirmacao');
  if (dialogo.open) return Promise.resolve(false);

  $('confirmacao-titulo').textContent = titulo;
  $('confirmacao-mensagem').textContent = mensagem;
  $('confirmacao-ok').textContent = textoConfirmar;
  dialogo.returnValue = '';
  dialogo.showModal();

  return new Promise(resolve => {
    dialogo.addEventListener('close', () => resolve(dialogo.returnValue === 'ok'), { once: true });
  });
}

function mensagemErro(err) {
  const msg = String(err?.message || err || '');
  if (!navigator.onLine || /failed to fetch|networkerror|load failed|fetch failed/i.test(msg)) {
    return 'Sem conexão com o servidor. Verifique sua internet e tente novamente.';
  }
  if (err?.code === '42501' || /row-level security|permission denied/i.test(msg)) {
    return 'Seu perfil não tem permissão para esta operação.';
  }
  if (err?.code === '23505') return 'Já existe um registro com esses dados (valor duplicado).';
  if (err?.code === 'PGRST301' || /jwt/i.test(msg)) return 'Sua sessão expirou. Saia e entre novamente.';
  return msg || 'Erro inesperado.';
}

function responsavelDoUsuario() {
  if (!usuarioAtual) return '';
  const nome = String(usuarioAtual.user_metadata?.nome || $('info-usuario')?.textContent || usuarioAtual.email || '').trim();
  const primeiro = nome.split(/[\s.@_-]+/)[0] || '';
  return primeiro.toUpperCase();
}

function ehDonoDoProjeto(p) {
  if (!p) return false;
  const respProjeto = String(p.responsavel_npi ?? '').trim().toUpperCase();
  const respUser = responsavelDoUsuario();
  return Boolean(respProjeto && respUser && respProjeto === respUser);
}

/* ------------------------------------------------------------------ */
/* Abas e eventos                                                      */
/* ------------------------------------------------------------------ */

function configurarAbas() {
  const btns = document.querySelectorAll('.tab-btn');
  const panels = document.querySelectorAll('.tab-panel');
  const tituloPagina = $('titulo-pagina');

  btns.forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      btns.forEach(b => b.setAttribute('aria-selected', String(b === btn)));
      panels.forEach(p => p.classList.toggle('hidden', p.id !== `tab-${target}`));
      if (tituloPagina && TITULOS_ABAS[target]) {
        tituloPagina.textContent = TITULOS_ABAS[target];
      }
      if (target === 'excluidos' && usuarioAtual) {
        carregarExcluidos();
      }
    });
  });
}

function irParaAba(nome) {
  document.querySelector(`.tab-btn[data-tab="${nome}"]`).click();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function configurarEventos() {
  $('filtro-busca').addEventListener('input', renderizarTabela);
  $('filtro-unidade').addEventListener('change', renderizarTabela);
  $('filtro-status').addEventListener('change', renderizarTabela);
  $('filtro-responsavel').addEventListener('change', renderizarTabela);
  $('filtro-data-inicio').addEventListener('change', renderizarTabela);
  $('filtro-data-fim').addEventListener('change', renderizarTabela);
  $('btn-limpar-filtros').addEventListener('click', limparFiltros);
  $('btn-exportar-csv').addEventListener('click', exportarCSV);
  $('btn-exportar-excel').addEventListener('click', exportarExcel);
  $('btn-recarregar').addEventListener('click', carregarTudo);
  $('btn-recarregar-excluidos')?.addEventListener('click', carregarExcluidos);
  $('form-projeto').addEventListener('submit', salvarProjeto);
  $('btn-cancelar-edicao').addEventListener('click', resetarFormulario);
  $('form-projeto').addEventListener('input', atualizarPreviaFormulario);
  $('form-projeto').addEventListener('change', atualizarPreviaFormulario);

  // Caixa alta obrigatória nos campos de identificação
  CAMPOS_UPPER.forEach(id => {
    $(id).addEventListener('input', e => {
      const pos = e.target.selectionStart;
      e.target.value = e.target.value.toUpperCase();
      try { e.target.setSelectionRange(pos, pos); } catch {}
    });
  });

  // Múltiplas notas / observações
  $('btn-add-nota').addEventListener('click', adicionarNota);
  $('f-nota-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      adicionarNota();
    }
  });
  $('lista-notas').addEventListener('click', evento => {
    const btn = evento.target.closest('button[data-remover-nota]');
    if (!btn) return;
    notasAtuais.splice(Number(btn.dataset.removerNota), 1);
    renderizarNotas();
  });

  // Anexos (upload e links)
  $('f-anexo-arquivo').addEventListener('change', enviarArquivosAnexo);
  $('btn-add-link').addEventListener('click', adicionarLinkAnexo);
  $('lista-anexos').addEventListener('click', evento => {
    const btn = evento.target.closest('button[data-remover-anexo]');
    if (!btn) return;
    anexosAtuais.splice(Number(btn.dataset.removerAnexo), 1);
    renderizarAnexos();
  });

  // Alterar própria senha
  const modalSenha = $('modal-senha');
  const fecharModalSenha = () => {
    modalSenha.classList.add('hidden');
    $('form-alterar-senha').reset();
    $('senha-feedback').textContent = '';
  };
  $('btn-abrir-senha')?.addEventListener('click', () => modalSenha.classList.remove('hidden'));
  $('btn-fechar-senha')?.addEventListener('click', fecharModalSenha);
  $('btn-cancelar-senha')?.addEventListener('click', fecharModalSenha);
  $('form-alterar-senha')?.addEventListener('submit', async e => {
    e.preventDefault();
    const nova = $('nova-senha').value;
    const conf = $('confirmar-senha').value;
    const fb = $('senha-feedback');
    const btn = $('btn-salvar-senha');

    if (nova.length < 6) {
      fb.textContent = 'A senha deve ter pelo menos 6 caracteres.';
      fb.className = 'text-xs text-red-600';
      return;
    }
    if (nova !== conf) {
      fb.textContent = 'As senhas não conferem.';
      fb.className = 'text-xs text-red-600';
      return;
    }

    btn.disabled = true;
    fb.textContent = 'Atualizando...';
    fb.className = 'text-xs text-slate-500';

    const { error } = await supabaseClient.auth.updateUser({ password: nova });
    btn.disabled = false;

    if (error) {
      fb.textContent = mensagemErro(error);
      fb.className = 'text-xs text-red-600';
      return;
    }

    fecharModalSenha();
    mostrarToast('Senha alterada com sucesso!', 'sucesso');
  });

  $('tabela-projetos-head').addEventListener('click', evento => {
    const th = evento.target.closest('th[data-sort]');
    if (!th) return;
    const coluna = th.dataset.sort;
    if (ordenacao.coluna === coluna) {
      ordenacao.direcao = ordenacao.direcao === 'asc' ? 'desc' : 'asc';
    } else {
      ordenacao = { coluna, direcao: 'asc' };
    }
    renderizarTabela();
  });

  document.querySelectorAll('.filtro-ano').forEach(select => {
    select.addEventListener('change', () => {
      anoSelecionado = Number(select.value);
      renderizarPorAno();
    });
  });

  $('tabela-projetos-body').addEventListener('click', evento => {
    const botao = evento.target.closest('button[data-acao]');
    if (!botao) return;
    const { acao, id } = botao.dataset;
    if (acao === 'visualizar') visualizarProjeto(id);
    if (acao === 'editar') editarProjeto(id);
    if (acao === 'excluir') excluirProjeto(id);
    if (acao === 'tentar-novamente') carregarTudo();
    if (acao === 'limpar') limparFiltros();
  });

  window.addEventListener('offline', () => {
    definirStatusConexao('erro', 'Sem internet');
    mostrarToast('Você está sem conexão. Alterações não serão salvas.', 'aviso');
  });
  window.addEventListener('online', () => {
    if (usuarioAtual) carregarTudo();
  });

  atualizarPreviaFormulario();
  renderizarNotas();
  renderizarAnexos();
}

/* ------------------------------------------------------------------ */
/* Histórico DE/PARA e Excluídos (Lixeira / Auditoria)                 */
/* ------------------------------------------------------------------ */

async function carregarHistorico(projetoId) {
  const bloco = $('bloco-historico');
  const tbody = $('tabela-historico-body');
  const contagem = $('historico-contagem');

  if (!projetoId) {
    bloco.classList.add('hidden');
    tbody.replaceChildren();
    contagem.textContent = '';
    return;
  }

  bloco.classList.remove('hidden');
  tbody.replaceChildren(el('tr', {}, el('td', { colspan: 5, classe: 'px-3 py-3 text-center text-slate-400', texto: 'Carregando histórico...' })));

  const { data, error } = await consultar(
    supabaseClient
      .from('projetos_historico')
      .select('*')
      .eq('projeto_id', projetoId)
      .order('criado_em', { ascending: false })
  );

  if (error) {
    tbody.replaceChildren(el('tr', {}, el('td', { colspan: 5, classe: 'px-3 py-3 text-center text-red-600', texto: `Erro: ${mensagemErro(error)}` })));
    return;
  }

  const lista = (data || []).filter(h => h.campo !== 'EXCLUSAO');
  contagem.textContent = `${lista.length} registro(s)`;
  if (!lista.length) {
    tbody.replaceChildren(el('tr', {}, el('td', { colspan: 5, classe: 'px-3 py-3 text-center text-slate-400', texto: 'Nenhuma alteração registrada ainda.' })));
    return;
  }

  tbody.replaceChildren(...lista.map(h => {
    const dt = new Date(h.criado_em);
    const dataFmt = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
    return el('tr', { classe: 'hover:bg-slate-50' }, [
      el('td', { classe: 'px-3 py-2 whitespace-nowrap font-mono text-[11px] text-slate-600', texto: dataFmt }),
      el('td', { classe: 'px-3 py-2 text-slate-700', texto: h.usuario_email || '-' }),
      el('td', { classe: 'px-3 py-2 font-semibold text-slate-800', texto: ROTULOS_CAMPOS[h.campo] || h.campo }),
      el('td', { classe: 'px-3 py-2 text-rose-700 bg-rose-50/40 break-words max-w-[14rem]', texto: h.valor_anterior ?? '-' }),
      el('td', { classe: 'px-3 py-2 text-emerald-700 bg-emerald-50/40 break-words max-w-[14rem]', texto: h.valor_novo ?? '-' })
    ]);
  }));
}

function abrirSnapshotExcluido(h) {
  let p = null;
  try {
    p = JSON.parse(h.valor_anterior);
  } catch {
    mostrarToast('Não foi possível ler os dados salvos deste projeto.', 'erro');
    return;
  }
  if (!p || typeof p !== 'object') return;

  resetarFormulario();
  $('edit-id').value = p.id ?? h.projeto_id ?? '';
  $('f-item').value = p.item_codigo ?? '';
  definirSelect('f-unidade', p.unidade);
  definirSelect('f-status', p.status);
  definirSelect('f-tipo', p.tipo_projeto);
  $('f-cliente').value = (p.cliente ?? '').toUpperCase();

  const inputResp = $('f-resp');
  inputResp.value = (p.responsavel_npi ?? '').toUpperCase();
  inputResp.readOnly = true;
  inputResp.classList.add('bg-slate-100', 'text-slate-500', 'cursor-not-allowed');

  $('f-nome').value = (p.nome_projeto ?? h.projeto_nome ?? '').toUpperCase();
  $('f-nnp').value = (p.nnp ?? '').toUpperCase();
  $('f-molde').value = (p.molde_produtos ?? '').toUpperCase();
  $('f-custo-plan').value = p.custo_planejado ?? 0;
  $('f-custo-exec').value = p.custo_executado ?? 0;

  const data = v => (parseDataISO(v) ? String(v).slice(0, 10) : '');
  $('f-dt-emissao').value = data(p.data_emissao_cronograma);
  $('f-dt-k-plan').value = data(p.kickoff_planejado);
  $('f-dt-k-exec').value = data(p.kickoff_executado);
  $('f-dt-e-plan').value = data(p.entrega_planejada);
  $('f-dt-e-exec').value = data(p.entrega_executada);

  notasAtuais = p.notas ? String(p.notas).split(/\r?\n/).map(n => n.trim()).filter(Boolean) : [];
  renderizarNotas();

  anexosAtuais = Array.isArray(p.anexos) ? [...p.anexos] : [];
  renderizarAnexos();

  $('form-titulo').textContent = `Excluído (Somente leitura): ${p.nome_projeto ?? h.projeto_nome ?? ''}`;
  $('btn-cancelar-edicao').classList.remove('hidden');
  $('btn-cancelar-edicao').textContent = 'Voltar e criar novo';

  atualizarPreviaFormulario();
  definirModoLeituraFormulario(true);
  carregarHistorico(h.projeto_id || p.id || null);
  irParaAba('cadastro');
}

async function carregarExcluidos() {
  const tbody = $('tabela-excluidos-body');
  const contagem = $('excluidos-contagem');
  if (!tbody) return;

  tbody.replaceChildren(el('tr', {}, el('td', { colspan: 5, classe: 'px-3 py-8 text-center text-slate-400', texto: 'Carregando projetos excluídos...' })));

  const limite60d = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await consultar(
    supabaseClient
      .from('projetos_historico')
      .select('*')
      .eq('campo', 'EXCLUSAO')
      .gte('criado_em', limite60d)
      .order('criado_em', { ascending: false })
  );

  if (error) {
    tbody.replaceChildren(el('tr', {}, el('td', { colspan: 5, classe: 'px-3 py-8 text-center text-red-600', texto: `Erro: ${mensagemErro(error)}` })));
    return;
  }

  const lista = data || [];
  if (contagem) contagem.textContent = `${lista.length} excluído(s) (últimos 60 dias)`;

  if (!lista.length) {
    tbody.replaceChildren(el('tr', {}, el('td', { colspan: 5, classe: 'px-3 py-8 text-center text-slate-400', texto: 'Nenhum projeto excluído nos últimos 60 dias.' })));
    return;
  }

  tbody.replaceChildren(...lista.map(h => {
    const dt = new Date(h.criado_em);
    const dataFmt = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
    const diasPassados = Math.floor((Date.now() - dt.getTime()) / (24 * 60 * 60 * 1000));
    const diasRestantes = Math.max(0, 60 - diasPassados);

    let resumo = h.valor_anterior || '-';
    let nomeProjeto = h.projeto_nome || '-';
    try {
      const obj = JSON.parse(h.valor_anterior);
      if (obj && typeof obj === 'object') {
        if (!h.projeto_nome && obj.nome_projeto) nomeProjeto = obj.nome_projeto;
        const qtdAnexos = Array.isArray(obj.anexos) ? obj.anexos.length : 0;
        const partes = [
          obj.unidade && `Unidade: ${obj.unidade}`,
          obj.cliente && `Cliente: ${obj.cliente}`,
          obj.responsavel_npi && `Resp.: ${obj.responsavel_npi}`,
          obj.status && `Status: ${obj.status}`,
          `Anexos: ${qtdAnexos}`,
          `Expira em ${diasRestantes} dia(s)`
        ].filter(Boolean);
        if (partes.length) resumo = partes.join(' | ');
      }
    } catch {}

    const btnVer = el('button', {
      type: 'button',
      classe: 'text-[11px] font-bold text-blue-700 hover:bg-blue-50 px-2 py-1 rounded border border-blue-200 whitespace-nowrap',
      texto: 'Visualizar'
    });
    btnVer.addEventListener('click', () => abrirSnapshotExcluido(h));

    return el('tr', { classe: 'hover:bg-slate-50 align-top' }, [
      el('td', { classe: 'px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-slate-600', texto: dataFmt }),
      el('td', { classe: 'px-3 py-2.5 whitespace-nowrap font-mono text-slate-500', texto: h.projeto_id ?? '-' }),
      el('td', { classe: 'px-3 py-2.5 font-bold text-slate-900', texto: nomeProjeto }),
      el('td', { classe: 'px-3 py-2.5 text-slate-700', texto: h.usuario_email || '-' }),
      el('td', { classe: 'px-3 py-2.5 text-slate-600 text-[11px] break-words max-w-[26rem]' }, [
        el('div', { texto: resumo }),
        el('div', { classe: 'mt-1.5' }, btnVer)
      ])
    ]);
  }));
}

/* ------------------------------------------------------------------ */
/* Notas / Observações                                                 */
/* ------------------------------------------------------------------ */

function renderizarNotas() {
  const ul = $('lista-notas');
  if (!notasAtuais.length) {
    ul.replaceChildren(el('li', { classe: 'text-xs text-slate-400', texto: 'Nenhuma observação adicionada.' }));
    return;
  }

  ul.replaceChildren(...notasAtuais.map((nota, idx) =>
    el('li', { classe: 'flex items-start justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm' }, [
      el('span', { classe: 'text-slate-700 whitespace-pre-line break-words flex-1', texto: nota }),
      el('button', {
        type: 'button',
        'data-remover-nota': idx,
        classe: 'text-xs text-red-600 hover:underline shrink-0',
        texto: 'Remover'
      })
    ])
  ));
}

function adicionarNota() {
  const input = $('f-nota-input');
  const texto = input.value.trim();
  if (!texto) return;

  const agora = new Date();
  const dataHora = `${String(agora.getDate()).padStart(2, '0')}/${String(agora.getMonth() + 1).padStart(2, '0')}/${agora.getFullYear()} ${String(agora.getHours()).padStart(2, '0')}:${String(agora.getMinutes()).padStart(2, '0')}`;
  notasAtuais.push(`[${dataHora}] ${texto}`);
  input.value = '';
  renderizarNotas();
}

/* ------------------------------------------------------------------ */
/* Anexos                                                              */
/* ------------------------------------------------------------------ */

function renderizarAnexos() {
  const ul = $('lista-anexos');
  if (!anexosAtuais.length) {
    ul.replaceChildren(el('li', { classe: 'text-xs text-slate-400', texto: 'Nenhum anexo adicionado a este projeto.' }));
    return;
  }

  ul.replaceChildren(...anexosAtuais.map((a, idx) => {
    const icone = a.tipo === 'link' ? 'LINK' : (a.tipo === 'imagem' ? 'IMG' : 'DOC');
    const cor = a.tipo === 'link' ? 'bg-blue-50 text-blue-700' : (a.tipo === 'imagem' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700');

    return el('li', { classe: 'flex items-center justify-between gap-3 bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm' }, [
      el('div', { classe: 'flex items-center gap-2 min-w-0' }, [
        el('span', { classe: `text-[10px] font-bold px-2 py-0.5 rounded ${cor}`, texto: icone }),
        el('a', {
          href: a.url,
          target: '_blank',
          rel: 'noopener noreferrer',
          classe: 'text-blue-700 hover:underline truncate',
          texto: a.nome || a.url
        })
      ]),
      el('button', {
        type: 'button',
        'data-remover-anexo': idx,
        classe: 'text-xs text-red-600 hover:underline shrink-0',
        texto: 'Remover'
      })
    ]);
  }));
}

function adicionarLinkAnexo() {
  const url = $('f-anexo-link').value.trim();
  const titulo = $('f-anexo-link-titulo').value.trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    mostrarToast('Informe uma URL válida iniciando com http:// ou https://', 'aviso');
    return;
  }
  anexosAtuais.push({ tipo: 'link', nome: titulo || url, url });
  $('f-anexo-link').value = '';
  $('f-anexo-link-titulo').value = '';
  renderizarAnexos();
}

async function enviarArquivosAnexo(e) {
  const arquivos = [...(e.target.files || [])];
  if (!arquivos.length) return;

  let enviados = 0;
  for (const arq of arquivos) {
    const nomeLimpo = arq.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const caminho = `${Date.now()}-${nomeLimpo}`;
    const { error } = await supabaseClient.storage.from('npi-anexos').upload(caminho, arq);
    if (error) {
      mostrarToast(`Erro ao enviar "${arq.name}": ${mensagemErro(error)}`, 'erro');
      continue;
    }
    const { data } = supabaseClient.storage.from('npi-anexos').getPublicUrl(caminho);
    const tipo = arq.type.startsWith('image/') ? 'imagem' : 'arquivo';
    anexosAtuais.push({ tipo, nome: arq.name, url: data.publicUrl, caminho });
    enviados++;
  }
  e.target.value = '';
  renderizarAnexos();
  if (enviados > 0) {
    mostrarToast(`${enviados} anexo(s) carregado(s). Clique em Salvar/Atualizar Projeto para confirmar.`, 'sucesso');
  }
}

/* ------------------------------------------------------------------ */
/* Carga de dados                                                      */
/* ------------------------------------------------------------------ */

function definirStatusConexao(tipo, texto) {
  const cores = { ok: 'bg-emerald-500', erro: 'bg-red-500', espera: 'bg-amber-400 animate-pulse', parcial: 'bg-amber-500' };
  $('status-conexao').replaceChildren(
    el('span', { classe: `w-2 h-2 rounded-full ${cores[tipo]}` }),
    el('span', { classe: 'truncate', texto })
  );
}

async function consultar(consulta) {
  try {
    const { data, error } = await consulta;
    return { data, error };
  } catch (error) {
    return { data: null, error };
  }
}

async function carregarTudo() {
  if (!usuarioAtual) return;
  $('btn-abrir-senha')?.classList.remove('hidden');
  const carga = ++sequenciaCarga;
  const botao = $('btn-recarregar');
  botao.disabled = true;
  definirStatusConexao('espera', 'Carregando...');

  const [proj, ind] = await Promise.all([
    consultar(supabaseClient.from('vw_projetos_indicadores').select('*').order('item_codigo', { ascending: true })),
    consultar(supabaseClient.from('indicadores_mensais').select('*').order('ano', { ascending: true }).order('mes_numero', { ascending: true }))
  ]);

  if (carga !== sequenciaCarga) return;
  botao.disabled = false;

  if (proj.error) {
    console.error(proj.error);
    definirStatusConexao('erro', 'Erro de conexão');
    mostrarToast(`Não foi possível carregar os projetos. ${mensagemErro(proj.error)}`, 'erro');
    if (!projetosCache.length) renderizarTabela(mensagemErro(proj.error));
    return;
  }

  projetosCache = proj.data || [];
  if (ind.error) {
    console.error(ind.error);
    mostrarToast(`Indicadores mensais indisponíveis. ${mensagemErro(ind.error)}`, 'aviso');
  } else {
    indicadoresCache = ind.data || [];
  }

  atualizarOpcoesAno();
  atualizarOpcoesResponsavel();
  if (!$('edit-id').value) {
    $('f-item').value = proximoItemCodigo();
    const inputResp = $('f-resp');
    inputResp.value = responsavelDoUsuario();
    inputResp.readOnly = true;
    inputResp.classList.add('bg-slate-100', 'text-slate-500', 'cursor-not-allowed');
  }
  renderizarTabela();
  renderizarPorAno();

  definirStatusConexao(ind.error ? 'parcial' : 'ok', `Conectado (${projetosCache.length} projetos)`);
}

function limparDados() {
  sequenciaCarga++;
  projetosCache = [];
  indicadoresCache = [];
  anoSelecionado = null;

  chartPrazoInstance?.destroy();
  chartCustosInstance?.destroy();
  chartPrazoInstance = chartCustosInstance = null;

  ['tabela-realizacao-body', 'tabela-custos-body', 'tabela-soma-custos-body'].forEach(id => $(id).replaceChildren());
  $('tabela-projetos-body').replaceChildren(linhaMensagem('Faça login para visualizar os projetos.'));
  if ($('tabela-excluidos-body')) {
    $('tabela-excluidos-body').replaceChildren(el('tr', {}, el('td', { colspan: 5, classe: 'text-center py-8 text-slate-400', texto: 'Faça login para visualizar os projetos excluídos.' })));
  }
  if ($('excluidos-contagem')) $('excluidos-contagem').textContent = '';
  $('contagem-filtro').textContent = '';
  $('btn-exportar-csv').disabled = true;
  $('btn-exportar-excel').disabled = true;
  $('btn-recarregar').disabled = false;
  $('btn-abrir-senha')?.classList.add('hidden');
  atualizarKPIs([]);
  $('filtro-busca').value = '';
  $('filtro-unidade').value = '';
  $('filtro-status').value = '';
  $('filtro-responsavel').value = '';
  $('filtro-data-inicio').value = '';
  $('filtro-data-fim').value = '';
  resetarFormulario();
  if ($('modal-confirmacao').open) $('modal-confirmacao').close();
  definirStatusConexao('espera', 'Aguardando login...');
  irParaAba('dashboard');
}

/* ------------------------------------------------------------------ */
/* Seleção de ano                                                      */
/* ------------------------------------------------------------------ */

function atualizarOpcoesAno() {
  const anoAtual = parseDataISO(hojeISO()).ano;
  const comDados = [
    ...indicadoresCache.map(i => Number(i.ano)),
    ...projetosCache.map(p => parseDataISO(p.entrega_executada)?.ano)
  ].filter(Boolean);
  const anos = [...new Set([...comDados, anoAtual])].sort((a, b) => b - a);

  if (!anos.includes(anoSelecionado)) {
    anoSelecionado = comDados.includes(anoAtual) || !comDados.length ? anoAtual : Math.max(...comDados);
  }

  document.querySelectorAll('.filtro-ano').forEach(select => {
    select.replaceChildren(...anos.map(a => el('option', { value: a, texto: a })));
    select.value = String(anoSelecionado);
  });
}

function renderizarPorAno() {
  document.querySelectorAll('.filtro-ano').forEach(s => { s.value = String(anoSelecionado); });
  document.querySelectorAll('.rotulo-ano').forEach(n => { n.textContent = anoSelecionado; });
  const indicadoresAno = indicadoresCache.filter(i => Number(i.ano) === anoSelecionado);
  atualizarKPIs(projetosCache);
  renderizarConsolidacao(projetosCache);
  renderizarGraficos(indicadoresAno);
}

/* ------------------------------------------------------------------ */
/* KPIs                                                                */
/* ------------------------------------------------------------------ */

const statusDe = p => normalizarTexto(p.status);
const unidadeDe = p => normalizarTexto(p.unidade);
const concluidoComRealizacao = p => statusDe(p) === 'CONCLUIDO' && temNumero(p.realizacao_pct);

function serieIndicador(indicadores, unidade, campo) {
  return MESES.map((sigla, idx) => {
    const reg = indicadores.find(i =>
      normalizarTexto(i.unidade) === unidade &&
      (temNumero(i.mes_numero) ? Number(i.mes_numero) === idx + 1 : normalizarTexto(i.mes_sigla) === normalizarTexto(sigla))
    );
    return reg && temNumero(reg[campo]) ? +(Number(reg[campo]) * 100).toFixed(2) : null;
  });
}

function definirBarra(id, pct) {
  $(id).style.width = `${Math.max(0, Math.min(100, pct))}%`;
}

function atualizarTendencia() {
  const indicadoresAno = indicadoresCache.filter(i => Number(i.ano) === anoSelecionado);
  const itens = UNIDADES.map(unidade => {
    const pontos = serieIndicador(indicadoresAno, unidade, 'resultado_prazo')
      .map((valor, mes) => ({ valor, mes }))
      .filter(p => p.valor !== null);
    if (pontos.length < 2) return null;
    const [anterior, ultimo] = pontos.slice(-2);
    const delta = +(ultimo.valor - anterior.valor).toFixed(1);
    const [seta, cor] = delta > 0 ? ['▲', 'bg-emerald-50 text-emerald-700']
      : delta < 0 ? ['▼', 'bg-red-50 text-red-700']
        : ['●', 'bg-slate-100 text-slate-600'];
    return el('span', {
      classe: `px-2 py-0.5 rounded-full text-[10px] font-bold ${cor}`,
      texto: `${seta} ${unidade === 'MATRIZ' ? 'Matriz' : 'Filial'} ${Math.abs(delta).toFixed(1).replace('.', ',')} p.p.`,
      title: `Indicador de prazo: ${MESES[anterior.mes]} → ${MESES[ultimo.mes]}/${anoSelecionado}`
    });
  }).filter(Boolean);

  $('kpi-tendencia').replaceChildren(...itens);
}

function atualizarKPIs(projetos) {
  const total = projetos.length;
  const concluidos = projetos.filter(p => statusDe(p) === 'CONCLUIDO').length;
  const andamento = projetos.filter(p => statusDe(p) === 'EM ANDAMENTO').length;
  const declinados = projetos.filter(p => statusDe(p) === 'DECLINADO').length;

  const mediaRealizacao = mediaCampo(projetos.filter(concluidoComRealizacao), 'realizacao_pct');

  const totalPlan = somarCampo(projetos, 'custo_planejado');
  const totalExec = somarCampo(projetos, 'custo_executado');
  const balanco = calcularBalancoCusto(totalPlan, totalExec);

  $('kpi-total').textContent = total;
  $('kpi-status-detalhe').textContent = total
    ? `${concluidos} concluídos · ${andamento} em andamento · ${declinados} declinados`
    : '-';
  definirBarra('kpi-barra-concluido', total ? (concluidos / total) * 100 : 0);
  definirBarra('kpi-barra-andamento', total ? (andamento / total) * 100 : 0);
  definirBarra('kpi-barra-declinado', total ? (declinados / total) * 100 : 0);

  $('kpi-realizacao').textContent = fmtPct(mediaRealizacao);
  definirBarra('kpi-barra-realizacao', (mediaRealizacao || 0) * 100);
  atualizarTendencia();

  $('kpi-plan').textContent = fmtMoeda(totalPlan);
  const consumo = totalPlan > 0 ? totalExec / totalPlan : null;
  $('kpi-exec').textContent = `Executado: ${fmtMoeda(totalExec)}${consumo === null ? '' : ` (${fmtPct(consumo)})`}`;
  definirBarra('kpi-barra-exec', (consumo || 0) * 100);
  $('kpi-barra-exec').classList.toggle('bg-red-500', balanco < 0);
  $('kpi-barra-exec').classList.toggle('bg-amber-500', balanco >= 0);

  const balancoEl = $('kpi-balanco');
  balancoEl.textContent = fmtMoeda(balanco);
  balancoEl.className = `text-2xl font-extrabold mt-1 num font-mono ${balanco >= 0 ? 'text-emerald-600' : 'text-red-600'}`;

  const selo = $('kpi-selo-balanco');
  const [rotulo, cor] = !totalPlan && !totalExec ? ['Sem dados', 'bg-slate-100 text-slate-600']
    : balanco > 0 ? ['▼ Abaixo do planejado', 'bg-emerald-50 text-emerald-700']
      : balanco < 0 ? ['▲ Estouro', 'bg-red-50 text-red-700']
        : ['No orçamento', 'bg-slate-100 text-slate-600'];
  selo.textContent = rotulo;
  selo.className = `inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${cor}`;
}

/* ------------------------------------------------------------------ */
/* Consolidação                                                        */
/* ------------------------------------------------------------------ */

const celula = (texto, classe = '') => el('td', { classe: `px-3 py-2 ${classe}`, texto });
const celulaNum = (texto, classe = '') => celula(texto, `text-right tabular-nums whitespace-nowrap font-mono ${classe}`);
const linhaTotal = celulas => el('tr', { classe: 'bg-slate-100 font-bold' }, celulas);

function renderizarConsolidacao(projetos) {
  renderizarTabelaRealizacao(projetos);
  renderizarTabelaCustos(projetos);
  renderizarSomaCustos(projetos);
}

function renderizarTabelaRealizacao(projetos) {
  const linha = (rotulo, lista, classeLinha) => el('tr', { classe: classeLinha }, [
    celula(rotulo, 'font-bold'),
    celula(lista.length, 'text-center tabular-nums font-mono'),
    celulaNum(fmtPct(mediaCampo(lista, 'realizacao_pct')), 'font-bold text-blue-700')
  ]);
  const concluidos = projetos.filter(concluidoComRealizacao);

  $('tabela-realizacao-body').replaceChildren(
    ...UNIDADES.map(u => linha(u, concluidos.filter(p => unidadeDe(p) === u), '')),
    linha('Total Geral', concluidos, 'bg-slate-100 font-bold')
  );
}

function renderizarTabelaCustos(projetos) {
  const responsavelDe = p => String(p.responsavel_npi ?? '').trim().toUpperCase() || 'NÃO INFORMADO';
  const responsaveis = [...new Set(projetos.map(responsavelDe))].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  const linha = (rotulo, lista) => {
    const conc = lista.filter(p => statusDe(p) === 'CONCLUIDO');
    const decl = lista.filter(p => statusDe(p) === 'DECLINADO');
    const execConc = somarCampo(conc, 'custo_executado');
    const execDecl = somarCampo(decl, 'custo_executado');
    const progConc = somarCampo(conc, 'custo_planejado');
    const progDecl = somarCampo(decl, 'custo_planejado');
    const somaExec = arredondarMoeda(execConc + execDecl);
    const somaProg = arredondarMoeda(progConc + progDecl);
    const desvio = calcularDesvioPct(somaExec, somaProg);
    const corDesvio = desvio === null || desvio === 0 ? 'text-slate-500' : desvio > 0 ? 'text-red-600' : 'text-emerald-600';

    return el('tr', { classe: 'hover:bg-slate-50' }, [
      celula(rotulo, 'font-semibold'),
      celulaNum(fmtMoeda(execConc)),
      celulaNum(fmtMoeda(execDecl)),
      celulaNum(fmtMoeda(somaExec), 'font-bold'),
      celulaNum(fmtMoeda(progConc)),
      celulaNum(fmtMoeda(progDecl)),
      celulaNum(fmtMoeda(somaProg), 'font-bold'),
      celulaNum(fmtPct(desvio, 2), `font-bold ${corDesvio}`)
    ]);
  };

  const grupo = titulo => el('tr', { classe: 'bg-slate-50' }, [
    el('td', { classe: 'px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500', colspan: 8, texto: titulo })
  ]);

  $('tabela-custos-body').replaceChildren(
    grupo('Por responsável'),
    ...responsaveis.map(r => linha(r, projetos.filter(p => responsavelDe(p) === r))),
    grupo('Por unidade'),
    ...UNIDADES.map(u => linha(u, projetos.filter(p => unidadeDe(p) === u)))
  );
}

function renderizarSomaCustos(projetos) {
  const doAno = projetos.filter(p =>
    statusDe(p) === 'CONCLUIDO' &&
    UNIDADES.includes(unidadeDe(p)) &&
    parseDataISO(p.entrega_executada)?.ano === anoSelecionado
  );
  const somaDe = (unidade, lista) => somarCampo(lista.filter(p => unidadeDe(p) === unidade), 'custo_executado');

  const linhas = MESES.map((sigla, idx) => {
    const doMes = doAno.filter(p => parseDataISO(p.entrega_executada).mes === idx + 1);
    return el('tr', { classe: 'hover:bg-slate-50' }, [
      celula(sigla, 'font-semibold'),
      celulaNum(fmtMoeda(somaDe('MATRIZ', doMes))),
      celulaNum(fmtMoeda(somaDe('FILIAL', doMes))),
      celulaNum(fmtMoeda(somarCampo(doMes, 'custo_executado')), 'font-bold')
    ]);
  });

  linhas.push(linhaTotal([
    celula('Total Geral'),
    celulaNum(fmtMoeda(somaDe('MATRIZ', doAno))),
    celulaNum(fmtMoeda(somaDe('FILIAL', doAno))),
    celulaNum(fmtMoeda(somarCampo(doAno, 'custo_executado')))
  ]));

  $('tabela-soma-custos-body').replaceChildren(...linhas);
}

/* ------------------------------------------------------------------ */
/* Gráficos                                                            */
/* ------------------------------------------------------------------ */

function opcoesGrafico() {
  const fmt = v => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8 } },
      tooltip: {
        backgroundColor: '#0B1938',
        padding: 10,
        usePointStyle: true,
        callbacks: { label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.y === null ? 'sem dado' : fmt(ctx.parsed.y)}` }
      }
    },
    scales: {
      x: { grid: { display: false } },
      y: { beginAtZero: true, suggestedMax: 100, grid: { color: '#e2e8f0' }, ticks: { callback: fmt } }
    }
  };
}

function renderizarGraficos(indicadores) {
  chartPrazoInstance?.destroy();
  chartCustosInstance?.destroy();
  chartPrazoInstance = chartCustosInstance = null;

  if (typeof Chart === 'undefined') {
    mostrarToast('Biblioteca de gráficos não carregada. Recarregue a página.', 'aviso');
    return;
  }

  const montar = (canvasId, campo, tipo) => {
    const datasets = UNIDADES.map(unidade => {
      const cor = CORES_UNIDADE[unidade];
      const base = {
        label: unidade === 'MATRIZ' ? 'Matriz' : 'Filial',
        data: serieIndicador(indicadores, unidade, campo),
        pointStyle: unidade === 'MATRIZ' ? 'circle' : 'rectRot'
      };
      return tipo === 'line'
        ? { ...base, borderColor: cor, backgroundColor: cor, borderWidth: 2.5, tension: 0.25, pointRadius: 4, pointHoverRadius: 6 }
        : { ...base, backgroundColor: cor, borderRadius: 4, maxBarThickness: 18 };
    });
    const vazio = datasets.every(d => d.data.every(v => v === null));
    $(`${canvasId}-vazio`).classList.toggle('hidden', !vazio);
    return new Chart($(canvasId), { type: tipo, data: { labels: MESES, datasets }, options: opcoesGrafico() });
  };

  chartPrazoInstance = montar('chart-prazo', 'resultado_prazo', 'line');
  chartCustosInstance = montar('chart-custos', 'resultado_custos', 'bar');
}

/* ------------------------------------------------------------------ */
/* Gestão de projetos: filtros, ordenação, tabela, CSV e Excel         */
/* ------------------------------------------------------------------ */

function proximoItemCodigo() {
  const max = projetosCache.reduce((maior, p) => {
    const n = Number(p.item_codigo);
    return Number.isFinite(n) && n > maior ? n : maior;
  }, 0);
  return max + 1;
}

function atualizarOpcoesResponsavel() {
  const select = $('filtro-responsavel');
  const atual = select.value;
  const responsaveis = [...new Set(
    projetosCache.map(p => String(p.responsavel_npi ?? '').trim().toUpperCase()).filter(Boolean)
  )].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  select.replaceChildren(
    el('option', { value: '', texto: 'Todos Responsáveis' }),
    ...responsaveis.map(r => el('option', { value: r, texto: r }))
  );
  if (responsaveis.includes(atual)) select.value = atual;
}

function valorParaOrdenacao(p, coluna) {
  if (coluna === 'balanco') return calcularBalancoCusto(p.custo_planejado, p.custo_executado);
  if (['item_codigo', 'custo_planejado', 'custo_executado', 'realizacao_pct'].includes(coluna)) {
    return temNumero(p[coluna]) ? Number(p[coluna]) : null;
  }
  if (coluna === 'entrega_planejada') return parseDataISO(p.entrega_planejada)?.utc ?? null;
  return String(p[coluna] ?? '').trim().toUpperCase() || null;
}

function atualizarIndicadoresOrdenacao() {
  document.querySelectorAll('#tabela-projetos-head th[data-sort]').forEach(th => {
    const ind = th.querySelector('.sort-ind');
    const ativa = th.dataset.sort === ordenacao.coluna;
    ind.textContent = ativa ? (ordenacao.direcao === 'asc' ? '▲' : '▼') : '⇅';
    ind.className = `sort-ind ml-0.5 ${ativa ? 'text-blue-400' : 'text-slate-500'}`;
  });
}

function obterProjetosFiltrados() {
  const busca = normalizarTexto($('filtro-busca').value);
  const unidade = $('filtro-unidade').value;
  const status = $('filtro-status').value;
  const resp = $('filtro-responsavel').value;
  const dtInicio = $('filtro-data-inicio').value;
  const dtFim = $('filtro-data-fim').value;

  const filtrados = projetosCache.filter(p => {
    const texto = normalizarTexto([p.nome_projeto, p.cliente, p.molde_produtos, p.responsavel_npi].filter(Boolean).join(' '));
    const respProj = String(p.responsavel_npi ?? '').trim().toUpperCase();
    const dtEntrega = parseDataISO(p.entrega_planejada) ? String(p.entrega_planejada).slice(0, 10) : '';

    const matchData = (!dtInicio && !dtFim) || (
      dtEntrega &&
      (!dtInicio || dtEntrega >= dtInicio) &&
      (!dtFim || dtEntrega <= dtFim)
    );

    return (!unidade || unidadeDe(p) === unidade) &&
      (!status || statusDe(p) === status) &&
      (!resp || respProj === resp) &&
      matchData &&
      (!busca || texto.includes(busca));
  });

  const mult = ordenacao.direcao === 'asc' ? 1 : -1;
  return filtrados.sort((a, b) => {
    const va = valorParaOrdenacao(a, ordenacao.coluna);
    const vb = valorParaOrdenacao(b, ordenacao.coluna);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * mult;
    return String(va).localeCompare(String(vb), 'pt-BR') * mult;
  });
}

function limparFiltros() {
  $('filtro-busca').value = '';
  $('filtro-unidade').value = '';
  $('filtro-status').value = '';
  $('filtro-responsavel').value = '';
  $('filtro-data-inicio').value = '';
  $('filtro-data-fim').value = '';
  renderizarTabela();
}

function linhaMensagem(titulo, detalhe, acao) {
  return el('tr', {}, el('td', { colspan: TOTAL_COLUNAS, classe: 'text-center py-12 px-4' }, [
    el('p', { classe: 'font-medium text-slate-600', texto: titulo }),
    detalhe && el('p', { classe: 'text-sm text-slate-400 mt-1', texto: detalhe }),
    acao && el('button', {
      type: 'button', 'data-acao': acao.nome, texto: acao.rotulo,
      classe: 'mt-3 text-sm font-medium text-blue-600 hover:underline'
    })
  ]));
}

function badge(texto, cor) {
  return el('span', { classe: `inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ring-1 ring-inset whitespace-nowrap ${cor}`, texto });
}

function badgeStatus(p) {
  const cores = {
    'CONCLUIDO': 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    'DECLINADO': 'bg-red-50 text-red-700 ring-red-200',
    'EM ANDAMENTO': 'bg-blue-50 text-blue-700 ring-blue-200'
  };
  return badge(p.status || '-', cores[statusDe(p)] || 'bg-slate-50 text-slate-600 ring-slate-200');
}

function badgeRealizacao(valor) {
  if (!temNumero(valor)) return el('span', { classe: 'text-slate-400', texto: '-' });
  const n = Number(valor);
  const cor = n >= 1 ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
    : n >= 0.6 ? 'bg-amber-50 text-amber-700 ring-amber-200'
      : 'bg-red-50 text-red-700 ring-red-200';
  return badge(fmtPct(n, 0), cor);
}

function linhaProjeto(p) {
  const balanco = calcularBalancoCusto(p.custo_planejado, p.custo_executado);
  const td = (classe, filhos) => el('td', { classe: `px-2.5 py-2.5 align-middle ${classe}` }, filhos);
  const atraso = statusDe(p) === 'EM ANDAMENTO' && !p.entrega_executada ? diffDias(p.entrega_planejada, hojeISO()) : null;
  const podeGerirEste = ehDonoDoProjeto(p);

  const botao = (acao, rotulo, cor) => el('button', {
    type: 'button', 'data-acao': acao, 'data-id': p.id, texto: rotulo,
    'aria-label': `${rotulo} ${p.nome_projeto || 'projeto'}`,
    classe: `px-2 py-1 rounded text-[11px] font-bold ${cor}`
  });

  return el('tr', { classe: 'group hover:bg-slate-50' }, [
    td('font-bold text-slate-700 tabular-nums font-mono', p.item_codigo ?? '-'),
    td('text-slate-600 font-medium', p.unidade || '-'),
    td('', badgeStatus(p)),
    td('font-semibold max-w-[10rem] break-words', p.cliente || '-'),
    td('min-w-[14rem] max-w-[20rem] break-words', [
      el('button', {
        type: 'button',
        'data-acao': 'visualizar',
        'data-id': p.id,
        classe: 'text-left font-bold text-slate-900 hover:text-blue-700 hover:underline cursor-pointer',
        texto: p.nome_projeto || '-',
        title: 'Clique para visualizar o projeto (somente leitura)'
      }),
      el('div', { classe: 'text-[11px] text-slate-500 font-mono', texto: [`Molde: ${p.molde_produtos || '-'}`, p.tipo_projeto].filter(Boolean).join(' · ') })
    ]),
    td('max-w-[7rem] break-words font-medium', p.responsavel_npi || '-'),
    td('text-right tabular-nums whitespace-nowrap font-mono', fmtMoeda(p.custo_planejado)),
    td('text-right tabular-nums whitespace-nowrap font-mono', fmtMoeda(p.custo_executado)),
    td(`text-right tabular-nums whitespace-nowrap font-mono font-bold ${balanco >= 0 ? 'text-emerald-600' : 'text-red-600'}`, fmtMoeda(balanco)),
    td('text-center tabular-nums whitespace-nowrap font-mono', [
      el('div', { texto: fmtDataBR(p.entrega_planejada) }),
      atraso > 0 && el('div', { classe: 'text-[10px] font-bold text-red-600', texto: `${atraso} d atraso` })
    ]),
    td('text-center', badgeRealizacao(p.realizacao_pct)),
    td('text-center whitespace-nowrap', [
      pode('editar') && podeGerirEste && botao('editar', 'Editar', 'text-blue-700 hover:bg-blue-50'),
      pode('excluir') && podeGerirEste && botao('excluir', 'Excluir', 'text-red-600 hover:bg-red-50'),
      !podeGerirEste && el('span', { classe: 'text-[10px] font-semibold uppercase text-slate-400', texto: 'Somente leitura' })
    ])
  ]);
}

function renderizarTabela(erro) {
  const tbody = $('tabela-projetos-body');
  if (typeof erro === 'string') {
    tbody.replaceChildren(linhaMensagem('Não foi possível carregar os projetos.', erro, { nome: 'tentar-novamente', rotulo: 'Tentar novamente' }));
    return;
  }

  atualizarIndicadoresOrdenacao();
  const filtrados = obterProjetosFiltrados();
  const filtrando = Boolean(
    $('filtro-busca').value.trim() ||
    $('filtro-unidade').value ||
    $('filtro-status').value ||
    $('filtro-responsavel').value ||
    $('filtro-data-inicio').value ||
    $('filtro-data-fim').value
  );

  $('contagem-filtro').textContent = filtrando
    ? `${filtrados.length} de ${projetosCache.length} projetos`
    : `${projetosCache.length} projetos`;
  $('btn-limpar-filtros').classList.toggle('hidden', !filtrando);
  $('btn-exportar-csv').disabled = !filtrados.length;
  $('btn-exportar-excel').disabled = !filtrados.length;

  if (!filtrados.length) {
    tbody.replaceChildren(filtrando
      ? linhaMensagem('Nenhum projeto corresponde aos filtros.', 'Ajuste a busca ou limpe os filtros.', { nome: 'limpar', rotulo: 'Limpar filtros' })
      : linhaMensagem('Nenhum projeto cadastrado ainda.', 'Use a aba "Novo Projeto" para começar.'));
    return;
  }

  tbody.replaceChildren(...filtrados.map(linhaProjeto));
}

function celulaCSV(valor) {
  let texto;
  if (typeof valor === 'number') {
    texto = String(valor).replace('.', ',');
  } else {
    texto = String(valor ?? '');
    if (/^[\t\r ]*[=+\-@]/.test(texto)) texto = `'${texto}`;
  }
  return `"${texto.replace(/"/g, '""')}"`;
}

function exportarCSV() {
  const lista = obterProjetosFiltrados();
  if (!usuarioAtual || !lista.length) {
    mostrarToast('Não há projetos para exportar com os filtros atuais.', 'aviso');
    return;
  }

  const data = v => (v ? fmtDataBR(v) : '');
  const colunas = [
    ['Item', p => p.item_codigo],
    ['Unidade', p => p.unidade],
    ['Status', p => p.status],
    ['Cliente', p => p.cliente],
    ['Projeto', p => p.nome_projeto],
    ['Molde/Produto', p => p.molde_produtos],
    ['Tipo', p => p.tipo_projeto],
    ['Responsável NPI', p => p.responsavel_npi],
    ['Custo Planejado (R$)', p => toNumero(p.custo_planejado)],
    ['Custo Executado (R$)', p => toNumero(p.custo_executado)],
    ['Balanço (R$)', p => calcularBalancoCusto(p.custo_planejado, p.custo_executado)],
    ['Entrega Planejada', p => data(p.entrega_planejada)],
    ['Entrega Executada', p => data(p.entrega_executada)],
    ['Realização (%)', p => (temNumero(p.realizacao_pct) ? +(Number(p.realizacao_pct) * 100).toFixed(2) : '')]
  ];

  const linhas = [
    colunas.map(([titulo]) => celulaCSV(titulo)).join(';'),
    ...lista.map(p => colunas.map(([, obter]) => celulaCSV(obter(p))).join(';'))
  ];

  const blob = new Blob(['\uFEFF' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: `npi-projetos-${hojeISO()}.csv` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  mostrarToast(`${lista.length} projeto(s) exportado(s).`, 'sucesso');
}

async function exportarExcel() {
  const lista = obterProjetosFiltrados();
  if (!usuarioAtual || !lista.length) {
    mostrarToast('Não há projetos para exportar.', 'aviso');
    return;
  }
  if (typeof ExcelJS === 'undefined') {
    mostrarToast('Biblioteca ExcelJS não carregada. Recarregue a página.', 'erro');
    return;
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'NPI Control';
  wb.created = new Date();

  const ws = wb.addWorksheet('Projetos NPI', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }
    }
  });

  ws.mergeCells('A1:L1');
  const titulo = ws.getCell('A1');
  titulo.value = 'NPI CONTROL - GESTÃO DE NOVOS PRODUTOS (FASE 01)';
  titulo.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titulo.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1938' } };
  titulo.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 28;

  ws.mergeCells('A2:L2');
  const subtitulo = ws.getCell('A2');
  subtitulo.value = `Gerado em ${fmtDataBR(hojeISO())} · ${lista.length} projeto(s) · Por: ${usuarioAtual.email}`;
  subtitulo.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
  subtitulo.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  subtitulo.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 18;
  ws.getRow(3).height = 8;

  const colunas = [
    { header: 'ITEM', width: 7, align: 'center' },
    { header: 'UNIDADE', width: 10, align: 'center' },
    { header: 'STATUS', width: 15, align: 'center' },
    { header: 'CLIENTE', width: 15, align: 'left' },
    { header: 'PROJETO', width: 32, align: 'left' },
    { header: 'MOLDE / PRODUTO', width: 18, align: 'left' },
    { header: 'RESP. NPI', width: 14, align: 'left' },
    { header: 'PLANEJADO (R$)', width: 16, align: 'right' },
    { header: 'EXECUTADO (R$)', width: 16, align: 'right' },
    { header: 'BALANÇO (R$)', width: 16, align: 'right' },
    { header: 'ENTREGA PLAN.', width: 14, align: 'center' },
    { header: 'REALIZ. (%)', width: 12, align: 'center' }
  ];

  const headerRow = ws.getRow(4);
  headerRow.height = 24;
  colunas.forEach((col, i) => {
    const cell = headerRow.getCell(i + 1);
    cell.value = col.header;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
    cell.alignment = { vertical: 'middle', horizontal: col.align, wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF1D4ED8' } },
      bottom: { style: 'medium', color: { argb: 'FF0B1938' } },
      left: { style: 'thin', color: { argb: 'FF1D4ED8' } },
      right: { style: 'thin', color: { argb: 'FF1D4ED8' } }
    };
    ws.getColumn(i + 1).width = col.width;
  });

  const bordaFina = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
  };

  lista.forEach((p, idx) => {
    const rowNum = 5 + idx;
    const row = ws.getRow(rowNum);
    const balanco = calcularBalancoCusto(p.custo_planejado, p.custo_executado);
    const dtPlan = parseDataISO(p.entrega_planejada);

    const valores = [
      temNumero(p.item_codigo) ? Number(p.item_codigo) : '',
      p.unidade || '',
      p.status || '',
      p.cliente || '',
      p.nome_projeto || '',
      p.molde_produtos || '',
      p.responsavel_npi || '',
      toNumero(p.custo_planejado),
      toNumero(p.custo_executado),
      balanco,
      dtPlan ? new Date(dtPlan.ano, dtPlan.mes - 1, dtPlan.dia) : '',
      temNumero(p.realizacao_pct) ? Number(p.realizacao_pct) : ''
    ];

    valores.forEach((val, i) => {
      const cell = row.getCell(i + 1);
      cell.value = val;
      cell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF0F172A' } };
      cell.alignment = { vertical: 'middle', horizontal: colunas[i].align, wrapText: i === 4 || i === 5 };
      cell.border = bordaFina;
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      if (i === 7 || i === 8 || i === 9) cell.numFmt = 'R$ #,##0.00';
      if (i === 9) cell.font = { ...cell.font, bold: true, color: { argb: balanco >= 0 ? 'FF059669' : 'FFDC2626' } };
      if (i === 10 && val instanceof Date) cell.numFmt = 'dd/mm/yyyy';
      if (i === 11 && typeof val === 'number') cell.numFmt = '0%';
    });
  });

  const ultimaDados = 4 + lista.length;
  const totalRowNum = ultimaDados + 1;
  const totalRow = ws.getRow(totalRowNum);
  totalRow.height = 22;

  ws.mergeCells(`A${totalRowNum}:G${totalRowNum}`);
  const lblTotal = totalRow.getCell(1);
  lblTotal.value = 'TOTAIS';
  lblTotal.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
  lblTotal.alignment = { vertical: 'middle', horizontal: 'right' };

  [8, 9, 10].forEach(colIdx => {
    const colLetra = ws.getColumn(colIdx).letter;
    const cell = totalRow.getCell(colIdx);
    cell.value = { formula: `SUM(${colLetra}5:${colLetra}${ultimaDados})` };
    cell.numFmt = 'R$ #,##0.00';
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'right' };
  });

  const mediaReal = totalRow.getCell(12);
  mediaReal.value = { formula: `IFERROR(AVERAGE(L5:L${ultimaDados}),0)` };
  mediaReal.numFmt = '0.0%';
  mediaReal.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1D4ED8' } };
  mediaReal.alignment = { vertical: 'middle', horizontal: 'center' };

  for (let i = 1; i <= 12; i++) {
    const c = totalRow.getCell(i);
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    c.border = { top: { style: 'medium', color: { argb: 'FF0B1938' } }, bottom: { style: 'double', color: { argb: 'FF0B1938' } } };
  }

  ws.pageSetup.printTitlesRow = '1:4';

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: `NPI-Control-${hojeISO()}.xlsx` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  mostrarToast(`Excel exportado com ${lista.length} projeto(s).`, 'sucesso');
}

/* ------------------------------------------------------------------ */
/* Formulário e modo somente leitura                                   */
/* ------------------------------------------------------------------ */

function definirModoLeituraFormulario(somenteLeitura) {
  const form = $('form-projeto');
  form.querySelectorAll('input, select, textarea').forEach(campo => {
    if (campo.id === 'edit-id' || campo.id === 'f-item' || campo.id === 'f-resp') return;
    campo.disabled = somenteLeitura;
    campo.classList.toggle('bg-slate-100', somenteLeitura);
    campo.classList.toggle('text-slate-600', somenteLeitura);
    campo.classList.toggle('cursor-not-allowed', somenteLeitura);
  });

  ['btn-salvar', 'btn-add-nota', 'btn-add-link', 'f-anexo-arquivo'].forEach(id => {
    const node = $(id);
    if (node) node.classList.toggle('hidden', somenteLeitura);
  });

  form.querySelectorAll('button[data-remover-nota], button[data-remover-anexo]').forEach(btn => {
    btn.classList.toggle('hidden', somenteLeitura);
  });
}

function atualizarPreviaFormulario() {
  const plan = $('f-custo-plan').value;
  const exec = $('f-custo-exec').value;
  const balanco = calcularBalancoCusto(plan, exec);
  const desvio = calcularDesvioPct(exec, plan);
  const semDados = !toNumero(plan) && !toNumero(exec);

  const [texto, cor] = semDados ? ['Informe os custos para ver o balanço.', 'border-slate-200 bg-slate-50 text-slate-500']
    : balanco > 0 ? [`Economia de ${fmtMoeda(balanco)}`, 'border-emerald-200 bg-emerald-50 text-emerald-700']
      : balanco < 0 ? [`Estouro de ${fmtMoeda(-balanco)}`, 'border-red-200 bg-red-50 text-red-700']
        : ['Exatamente no orçamento', 'border-slate-200 bg-slate-50 text-slate-700'];

  $('previa-balanco').textContent = desvio === null || semDados ? texto : `${texto} (${desvio > 0 ? '+' : ''}${fmtPct(desvio)} sobre o planejado)`;
  $('previa-custo').className = `rounded border px-4 py-2.5 ${cor}`;

  const atraso = diffDias($('f-dt-e-plan').value, $('f-dt-e-exec').value);
  const concluido = $('f-status').value === 'CONCLUIDO';
  let prazo;
  if (atraso !== null) {
    const situacao = atraso > 0 ? `${atraso} dia(s) de atraso` : atraso < 0 ? `${-atraso} dia(s) adiantado` : 'no prazo';
    prazo = `${situacao} · realização prevista ${fmtPct(calcularRealizacaoPct(atraso), 0)}`;
  } else if (concluido) {
    prazo = 'Projeto concluído sem as duas datas de entrega: ficará fora da realização.';
  } else {
    prazo = 'Informe as entregas planejada e executada.';
  }
  $('previa-prazo').textContent = prazo;
}

function definirSelect(id, valor) {
  const select = $(id);
  select.querySelectorAll('option[data-extra]').forEach(o => o.remove());
  const existente = [...select.options].find(o => normalizarTexto(o.value) === normalizarTexto(valor));
  if (!existente) select.append(el('option', { value: valor ?? '', texto: valor || '(não informado)', 'data-extra': '1' }));
  select.value = existente ? existente.value : (valor ?? '');
}

function lerNumero(id) {
  const valor = $(id).value;
  return temNumero(valor) ? Number(valor) : 0;
}

async function salvarProjeto(e) {
  e.preventDefault();
  const feedback = $('form-feedback');
  const botao = $('btn-salvar');
  const id = $('edit-id').value;

  if (!pode(id ? 'editar' : 'criar')) {
    mostrarToast('Seu perfil não tem permissão para salvar projetos.', 'erro');
    return;
  }

  if (id) {
    const atual = projetosCache.find(p => String(p.id) === String(id));
    if (atual && !ehDonoDoProjeto(atual)) {
      mostrarToast('Apenas o responsável pelo projeto pode editá-lo.', 'erro');
      return;
    }
  }

  const texto = campo => $(campo).value.trim();
  const itemAuto = id ? Number($('f-item').value) : proximoItemCodigo();
  const respFinal = id
    ? (texto('f-resp').toUpperCase() || responsavelDoUsuario() || null)
    : (responsavelDoUsuario() || null);

  const payload = {
    item_codigo: itemAuto,
    unidade: $('f-unidade').value,
    status: $('f-status').value,
    cliente: texto('f-cliente').toUpperCase(),
    responsavel_npi: respFinal,
    tipo_projeto: $('f-tipo').value || null,
    nome_projeto: texto('f-nome').toUpperCase(),
    nnp: texto('f-nnp').toUpperCase() || null,
    molde_produtos: texto('f-molde').toUpperCase() || null,
    custo_planejado: arredondarMoeda(lerNumero('f-custo-plan')),
    custo_executado: arredondarMoeda(lerNumero('f-custo-exec')),
    data_emissao_cronograma: $('f-dt-emissao').value || null,
    kickoff_planejado: $('f-dt-k-plan').value || null,
    kickoff_executado: $('f-dt-k-exec').value || null,
    entrega_planejada: $('f-dt-e-plan').value || null,
    entrega_executada: $('f-dt-e-exec').value || null,
    notas: notasAtuais.length ? notasAtuais.join('\n') : null,
    anexos: anexosAtuais
  };

  if (!payload.cliente || !payload.nome_projeto) {
    feedback.textContent = 'Preencha o cliente e o nome do projeto.';
    feedback.className = 'text-sm text-red-600';
    return;
  }

  botao.disabled = true;
  feedback.textContent = 'Salvando...';
  feedback.className = 'text-sm text-slate-500';

  try {
    const tabela = supabaseClient.from('projetos_engenharia');
    const { data, error } = id
      ? await tabela.update(payload).eq('id', id).select('id')
      : await tabela.insert([payload]).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Nada foi salvo. Seu perfil pode não ter permissão ou o projeto foi removido.');

    resetarFormulario();
    mostrarToast(id ? 'Projeto atualizado com sucesso!' : 'Projeto cadastrado com sucesso!', 'sucesso');
    await carregarTudo();
  } catch (err) {
    console.error(err);
    feedback.textContent = `Erro ao salvar: ${mensagemErro(err)}`;
    feedback.className = 'text-sm text-red-600';
    mostrarToast(`Erro ao salvar. ${mensagemErro(err)}`, 'erro');
  } finally {
    botao.disabled = false;
  }
}

async function visualizarProjeto(id) {
  await abrirProjetoNoFormulario(id, true);
}

async function editarProjeto(id) {
  if (!pode('editar')) return;
  await abrirProjetoNoFormulario(id, false);
}

async function abrirProjetoNoFormulario(id, somenteLeitura) {
  const { data: p, error } = await consultar(
    supabaseClient.from('projetos_engenharia').select('*').eq('id', id).maybeSingle()
  );
  if (!usuarioAtual) return;
  if (error || !p) {
    mostrarToast(`Não foi possível abrir o projeto. ${error ? mensagemErro(error) : 'Ele pode ter sido removido.'}`, 'erro');
    return;
  }

  const modoLeituraFinal = somenteLeitura || !ehDonoDoProjeto(p);

  resetarFormulario();
  $('edit-id').value = p.id;
  $('f-item').value = p.item_codigo ?? '';
  definirSelect('f-unidade', p.unidade);
  definirSelect('f-status', p.status);
  definirSelect('f-tipo', p.tipo_projeto);
  $('f-cliente').value = (p.cliente ?? '').toUpperCase();

  const inputResp = $('f-resp');
  inputResp.value = (p.responsavel_npi ?? '').toUpperCase();
  inputResp.readOnly = true;
  inputResp.classList.add('bg-slate-100', 'text-slate-500', 'cursor-not-allowed');

  $('f-nome').value = (p.nome_projeto ?? '').toUpperCase();
  $('f-nnp').value = (p.nnp ?? '').toUpperCase();
  $('f-molde').value = (p.molde_produtos ?? '').toUpperCase();
  $('f-custo-plan').value = p.custo_planejado ?? 0;
  $('f-custo-exec').value = p.custo_executado ?? 0;
  const data = v => (parseDataISO(v) ? String(v).slice(0, 10) : '');
  $('f-dt-emissao').value = data(p.data_emissao_cronograma);
  $('f-dt-k-plan').value = data(p.kickoff_planejado);
  $('f-dt-k-exec').value = data(p.kickoff_executado);
  $('f-dt-e-plan').value = data(p.entrega_planejada);
  $('f-dt-e-exec').value = data(p.entrega_executada);

  notasAtuais = p.notas ? String(p.notas).split(/\r?\n/).map(n => n.trim()).filter(Boolean) : [];
  renderizarNotas();

  anexosAtuais = Array.isArray(p.anexos) ? [...p.anexos] : [];
  renderizarAnexos();

  $('form-titulo').textContent = modoLeituraFinal
    ? `Visualizando (Somente leitura): ${p.nome_projeto ?? ''}`
    : `Editando: ${p.nome_projeto ?? ''}`;
  $('btn-cancelar-edicao').classList.remove('hidden');
  $('btn-cancelar-edicao').textContent = modoLeituraFinal ? 'Voltar e criar novo' : 'Cancelar edição e criar novo';
  $('btn-salvar').textContent = 'Atualizar Projeto';

  atualizarPreviaFormulario();
  definirModoLeituraFormulario(modoLeituraFinal);
  carregarHistorico(p.id);
  irParaAba('cadastro');
}

function resetarFormulario() {
  definirModoLeituraFormulario(false);
  $('form-projeto').reset();
  $('form-projeto').querySelectorAll('option[data-extra]').forEach(o => o.remove());
  $('edit-id').value = '';
  $('f-item').value = proximoItemCodigo();

  const inputResp = $('f-resp');
  inputResp.value = responsavelDoUsuario();
  inputResp.readOnly = true;
  inputResp.classList.add('bg-slate-100', 'text-slate-500', 'cursor-not-allowed');

  $('form-titulo').textContent = 'Cadastrar Novo Projeto';
  $('btn-cancelar-edicao').classList.add('hidden');
  $('btn-cancelar-edicao').textContent = 'Cancelar edição e criar novo';
  $('btn-salvar').textContent = 'Salvar Projeto';
  $('form-feedback').textContent = '';
  notasAtuais = [];
  renderizarNotas();
  anexosAtuais = [];
  renderizarAnexos();
  carregarHistorico(null);
  atualizarPreviaFormulario();
}

async function excluirProjeto(id) {
  if (!pode('excluir')) {
    mostrarToast('Seu perfil não permite excluir projetos.', 'erro');
    return;
  }
  const projeto = projetosCache.find(p => String(p.id) === String(id));
  if (!projeto) return;

  if (!ehDonoDoProjeto(projeto)) {
    mostrarToast('Apenas o responsável pelo projeto pode excluí-lo.', 'erro');
    return;
  }

  const ok = await confirmar({
    titulo: 'Excluir projeto?',
    mensagem: `"${projeto.nome_projeto}" será removido permanentemente. Essa ação não pode ser desfeita.`,
    textoConfirmar: 'Excluir'
  });
  if (!ok || !pode('excluir')) return;

  try {
    const { data, error } = await supabaseClient.from('projetos_engenharia').delete().eq('id', id).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Nada foi excluído. Seu perfil pode não ter permissão ou o projeto já foi removido.');

    if ($('edit-id').value === String(id)) resetarFormulario();
    mostrarToast('Projeto excluído.', 'sucesso');
    await carregarTudo();
  } catch (err) {
    console.error(err);
    mostrarToast(`Erro ao excluir. ${mensagemErro(err)}`, 'erro');
  }
}

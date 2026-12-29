// js/app.js
// Interface: abas, KPIs, consolidação, gráficos, tabela, CSV e formulário.
// Nenhum dado vindo do banco é inserido via innerHTML: tudo passa por textContent.

let projetosCache = [];
let indicadoresCache = [];
let chartPrazoInstance = null;
let chartCustosInstance = null;
let anoSelecionado = null;
let sequenciaCarga = 0;

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const UNIDADES = ['MATRIZ', 'FILIAL'];
const CORES_UNIDADE = { MATRIZ: '#2563eb', FILIAL: '#d97706' };
const TOTAL_COLUNAS = 12;

document.addEventListener('DOMContentLoaded', () => {
  configurarAbas();
  configurarEventos();
  iniciarAutenticacao();
});

/* ------------------------------------------------------------------ */
/* Utilitários de DOM                                                  */
/* ------------------------------------------------------------------ */

const $ = id => document.getElementById(id);

/** Cria um elemento. Textos (inclusive filhos string) nunca são interpretados como HTML. */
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

/** Modal de confirmação. Resolve true somente se o usuário confirmar. */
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

/* ------------------------------------------------------------------ */
/* Abas e eventos                                                      */
/* ------------------------------------------------------------------ */

function configurarAbas() {
  const btns = document.querySelectorAll('.tab-btn');
  const panels = document.querySelectorAll('.tab-panel');

  btns.forEach(btn => {
    btn.addEventListener('click', () => {
      btns.forEach(b => {
        const ativa = b === btn;
        b.classList.toggle('border-blue-600', ativa);
        b.classList.toggle('text-blue-700', ativa);
        b.classList.toggle('border-transparent', !ativa);
        b.classList.toggle('text-slate-500', !ativa);
        b.setAttribute('aria-selected', String(ativa));
      });
      panels.forEach(p => p.classList.toggle('hidden', p.id !== `tab-${btn.dataset.tab}`));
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
  $('btn-limpar-filtros').addEventListener('click', limparFiltros);
  $('btn-exportar-csv').addEventListener('click', exportarCSV);
  $('btn-recarregar').addEventListener('click', carregarTudo);
  $('form-projeto').addEventListener('submit', salvarProjeto);
  $('btn-cancelar-edicao').addEventListener('click', resetarFormulario);
  $('form-projeto').addEventListener('input', atualizarPreviaFormulario);
  $('form-projeto').addEventListener('change', atualizarPreviaFormulario);

  document.querySelectorAll('.filtro-ano').forEach(select => {
    select.addEventListener('change', () => {
      anoSelecionado = Number(select.value);
      renderizarPorAno();
    });
  });

  // Delegação: nenhum onclick montado com dados do banco.
  $('tabela-projetos-body').addEventListener('click', evento => {
    const botao = evento.target.closest('button[data-acao]');
    if (!botao) return;
    const { acao, id } = botao.dataset;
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
}

/* ------------------------------------------------------------------ */
/* Carga de dados                                                      */
/* ------------------------------------------------------------------ */

function definirStatusConexao(tipo, texto) {
  const cores = { ok: 'bg-emerald-500', erro: 'bg-red-500', espera: 'bg-amber-400 animate-pulse', parcial: 'bg-amber-500' };
  $('status-conexao').replaceChildren(
    el('span', { classe: `w-2 h-2 rounded-full ${cores[tipo]}` }),
    el('span', { texto })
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
  const carga = ++sequenciaCarga;
  const botao = $('btn-recarregar');
  botao.disabled = true;
  definirStatusConexao('espera', 'Carregando...');

  // Consultas independentes: a falha dos indicadores não derruba a lista de projetos.
  const [proj, ind] = await Promise.all([
    consultar(supabaseClient.from('vw_projetos_indicadores').select('*').order('item_codigo', { ascending: true })),
    consultar(supabaseClient.from('indicadores_mensais').select('*').order('ano', { ascending: true }).order('mes_numero', { ascending: true }))
  ]);

  if (carga !== sequenciaCarga) return; // resposta antiga (houve nova carga ou logout)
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
  renderizarTabela();
  renderizarPorAno();

  definirStatusConexao(ind.error ? 'parcial' : 'ok', `Conectado (${projetosCache.length} projetos)`);
}

/** Remove da tela e da memória os dados do usuário anterior. */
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
  $('contagem-filtro').textContent = '';
  $('btn-exportar-csv').disabled = true;
  $('btn-recarregar').disabled = false;
  atualizarKPIs([]);
  $('filtro-busca').value = '';
  $('filtro-unidade').value = '';
  $('filtro-status').value = '';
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
    // Ano atual se já houver dados nele; senão, o mais recente com dados (virada de ano).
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
      classe: `px-2 py-0.5 rounded-full text-xs font-medium ${cor}`,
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

  // Mesma base da TABELA REALIZAÇÃO: apenas concluídos com realização calculada.
  const mediaRealizacao = mediaCampo(projetos.filter(concluidoComRealizacao), 'realizacao_pct');

  const totalPlan = somarCampo(projetos, 'custo_planejado');
  const totalExec = somarCampo(projetos, 'custo_executado');
  const balanco = calcularBalancoCusto(totalPlan, totalExec);

  $('kpi-total').textContent = total;
  $('kpi-status-detalhe').textContent = total
    ? `${concluidos} concluídos · ${andamento} em andamento · ${declinados} declinados`
    : '—';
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
  $('kpi-barra-exec').classList.toggle('bg-blue-500', balanco >= 0);

  const balancoEl = $('kpi-balanco');
  balancoEl.textContent = fmtMoeda(balanco);
  balancoEl.className = `text-2xl font-bold tabular-nums ${balanco >= 0 ? 'text-emerald-600' : 'text-red-600'}`;

  const selo = $('kpi-selo-balanco');
  const [rotulo, cor] = !totalPlan && !totalExec ? ['Sem dados', 'bg-slate-100 text-slate-600']
    : balanco > 0 ? ['▼ Abaixo do planejado', 'bg-emerald-50 text-emerald-700']
      : balanco < 0 ? ['▲ Estouro', 'bg-red-50 text-red-700']
        : ['No orçamento', 'bg-slate-100 text-slate-600'];
  selo.textContent = rotulo;
  selo.className = `inline-block px-2 py-0.5 rounded-full text-xs font-medium ${cor}`;
}

/* ------------------------------------------------------------------ */
/* Consolidação                                                        */
/* ------------------------------------------------------------------ */

const celula = (texto, classe = '') => el('td', { classe: `px-4 py-2 ${classe}`, texto });
const celulaNum = (texto, classe = '') => celula(texto, `text-right tabular-nums whitespace-nowrap ${classe}`);
const linhaTotal = celulas => el('tr', { classe: 'bg-slate-100 font-semibold' }, celulas);

function renderizarConsolidacao(projetos) {
  renderizarTabelaRealizacao(projetos);
  renderizarTabelaCustos(projetos);
  renderizarSomaCustos(projetos);
}

// 1. TABELA REALIZAÇÃO
function renderizarTabelaRealizacao(projetos) {
  const linha = (rotulo, lista, classeLinha) => el('tr', { classe: classeLinha }, [
    celula(rotulo, 'font-medium'),
    celula(lista.length, 'text-center tabular-nums'),
    celulaNum(fmtPct(mediaCampo(lista, 'realizacao_pct')), 'font-semibold text-blue-700')
  ]);
  const concluidos = projetos.filter(concluidoComRealizacao);

  $('tabela-realizacao-body').replaceChildren(
    ...UNIDADES.map(u => linha(u, concluidos.filter(p => unidadeDe(p) === u), '')),
    linha('Total Geral', concluidos, 'bg-slate-100 font-semibold')
  );
}

// 2. TABELA CUSTOS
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
      celula(rotulo, 'font-medium'),
      celulaNum(fmtMoeda(execConc)),
      celulaNum(fmtMoeda(execDecl)),
      celulaNum(fmtMoeda(somaExec), 'font-semibold'),
      celulaNum(fmtMoeda(progConc)),
      celulaNum(fmtMoeda(progDecl)),
      celulaNum(fmtMoeda(somaProg), 'font-semibold'),
      celulaNum(fmtPct(desvio, 2), `font-medium ${corDesvio}`)
    ]);
  };

  const grupo = titulo => el('tr', { classe: 'bg-slate-50' }, [
    el('td', { classe: 'px-4 py-1.5 text-xs font-semibold uppercase text-slate-500', colspan: 8, texto: titulo })
  ]);

  $('tabela-custos-body').replaceChildren(
    grupo('Por responsável'),
    ...responsaveis.map(r => linha(r, projetos.filter(p => responsavelDe(p) === r))),
    grupo('Por unidade'),
    ...UNIDADES.map(u => linha(u, projetos.filter(p => unidadeDe(p) === u)))
  );
}

// 3. SOMA DE CUSTOS (somente o ano selecionado)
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
      celula(sigla, 'font-medium'),
      celulaNum(fmtMoeda(somaDe('MATRIZ', doMes))),
      celulaNum(fmtMoeda(somaDe('FILIAL', doMes))),
      celulaNum(fmtMoeda(somarCampo(doMes, 'custo_executado')), 'font-semibold')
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
        backgroundColor: '#0f172a',
        padding: 10,
        usePointStyle: true,
        callbacks: { label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.y === null ? 'sem dado' : fmt(ctx.parsed.y)}` }
      }
    },
    scales: {
      x: { grid: { display: false } },
      // suggestedMax (e não max): resultados acima de 100% continuam visíveis.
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
/* Gestão de projetos: filtros, tabela e CSV                           */
/* ------------------------------------------------------------------ */

function obterProjetosFiltrados() {
  const busca = normalizarTexto($('filtro-busca').value);
  const unidade = $('filtro-unidade').value;
  const status = $('filtro-status').value;

  return projetosCache.filter(p => {
    const texto = normalizarTexto([p.nome_projeto, p.cliente, p.molde_produtos, p.responsavel_npi].filter(Boolean).join(' '));
    return (!unidade || unidadeDe(p) === unidade) &&
      (!status || statusDe(p) === status) &&
      (!busca || texto.includes(busca));
  });
}

function limparFiltros() {
  $('filtro-busca').value = '';
  $('filtro-unidade').value = '';
  $('filtro-status').value = '';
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
  return el('span', { classe: `inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ring-1 ring-inset whitespace-nowrap ${cor}`, texto });
}

function badgeStatus(p) {
  const cores = {
    'CONCLUIDO': 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    'DECLINADO': 'bg-red-50 text-red-700 ring-red-200',
    'EM ANDAMENTO': 'bg-blue-50 text-blue-700 ring-blue-200'
  };
  return badge(p.status || '—', cores[statusDe(p)] || 'bg-slate-50 text-slate-600 ring-slate-200');
}

function badgeRealizacao(valor) {
  if (!temNumero(valor)) return el('span', { classe: 'text-slate-400', texto: '—' });
  const n = Number(valor);
  const cor = n >= 1 ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
    : n >= 0.6 ? 'bg-amber-50 text-amber-700 ring-amber-200'
      : 'bg-red-50 text-red-700 ring-red-200';
  return badge(fmtPct(n, 0), cor);
}

function linhaProjeto(p) {
  const balanco = calcularBalancoCusto(p.custo_planejado, p.custo_executado);
  const td = (classe, filhos) => el('td', { classe: `px-3 py-3 align-middle ${classe}` }, filhos);
  const atraso = statusDe(p) === 'EM ANDAMENTO' && !p.entrega_executada ? diffDias(p.entrega_planejada, hojeISO()) : null;

  const botao = (acao, rotulo, cor) => el('button', {
    type: 'button', 'data-acao': acao, 'data-id': p.id, texto: rotulo,
    'aria-label': `${rotulo} ${p.nome_projeto || 'projeto'}`,
    classe: `px-2 py-1 rounded-md text-xs font-medium ${cor}`
  });

  return el('tr', { classe: 'group hover:bg-slate-50' }, [
    td('font-medium text-slate-700 tabular-nums', p.item_codigo ?? '—'),
    td('text-slate-600', p.unidade || '—'),
    td('', badgeStatus(p)),
    td('font-medium max-w-[11rem] break-words', p.cliente || '—'),
    td('min-w-[15rem] max-w-[22rem] break-words', [
      el('div', { classe: 'font-medium text-slate-900', texto: p.nome_projeto || '—' }),
      el('div', { classe: 'text-xs text-slate-500', texto: [`Molde: ${p.molde_produtos || '—'}`, p.tipo_projeto].filter(Boolean).join(' · ') })
    ]),
    td('max-w-[8rem] break-words', p.responsavel_npi || '—'),
    td('text-right tabular-nums whitespace-nowrap', fmtMoeda(p.custo_planejado)),
    td('text-right tabular-nums whitespace-nowrap', fmtMoeda(p.custo_executado)),
    td(`text-right tabular-nums whitespace-nowrap font-medium ${balanco >= 0 ? 'text-emerald-600' : 'text-red-600'}`, fmtMoeda(balanco)),
    td('text-center tabular-nums whitespace-nowrap', [
      el('div', { texto: fmtDataBR(p.entrega_planejada) }),
      atraso > 0 && el('div', { classe: 'text-xs font-medium text-red-600', texto: `${atraso} d em atraso` })
    ]),
    td('text-center', badgeRealizacao(p.realizacao_pct)),
    td('text-center whitespace-nowrap sticky right-0 bg-white group-hover:bg-slate-50 border-l border-slate-100', [
      pode('editar') && botao('editar', 'Editar', 'text-blue-700 hover:bg-blue-50'),
      pode('excluir') && botao('excluir', 'Excluir', 'text-red-600 hover:bg-red-50')
    ])
  ]);
}

function renderizarTabela(erro) {
  const tbody = $('tabela-projetos-body');
  // Listeners de "input"/"change" passam um Event; só uma string indica erro de carga.
  if (typeof erro === 'string') {
    tbody.replaceChildren(linhaMensagem('Não foi possível carregar os projetos.', erro, { nome: 'tentar-novamente', rotulo: 'Tentar novamente' }));
    return;
  }

  const filtrados = obterProjetosFiltrados();
  const filtrando = Boolean($('filtro-busca').value.trim() || $('filtro-unidade').value || $('filtro-status').value);

  $('contagem-filtro').textContent = filtrando
    ? `${filtrados.length} de ${projetosCache.length} projetos`
    : `${projetosCache.length} projetos`;
  $('btn-limpar-filtros').classList.toggle('hidden', !filtrando);
  $('btn-exportar-csv').disabled = !filtrados.length;

  if (!filtrados.length) {
    tbody.replaceChildren(filtrando
      ? linhaMensagem('Nenhum projeto corresponde aos filtros.', 'Ajuste a busca ou limpe os filtros.', { nome: 'limpar', rotulo: 'Limpar filtros' })
      : linhaMensagem('Nenhum projeto cadastrado ainda.', 'Use a aba "+ Novo Projeto" para começar.'));
    return;
  }

  tbody.replaceChildren(...filtrados.map(linhaProjeto));
}

/**
 * Escapa uma célula CSV. Textos iniciados por = + - @ recebem apóstrofo para que o Excel
 * não os execute como fórmula. Números são formatados com vírgula decimal (pt-BR).
 */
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

  // BOM para o Excel reconhecer UTF-8 (acentos).
  const blob = new Blob(['\uFEFF' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: `npi-projetos-${hojeISO()}.csv` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  mostrarToast(`${lista.length} projeto(s) exportado(s).`, 'sucesso');
}

/* ------------------------------------------------------------------ */
/* Formulário                                                          */
/* ------------------------------------------------------------------ */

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
  $('previa-custo').className = `rounded-lg border px-4 py-3 ${cor}`;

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

/** Seleciona o valor; se o banco tiver um valor fora da lista, preserva-o como opção. */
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

  const texto = campo => $(campo).value.trim();
  const payload = {
    item_codigo: $('f-item').value ? Number($('f-item').value) : null,
    unidade: $('f-unidade').value,
    status: $('f-status').value,
    cliente: texto('f-cliente').toUpperCase(),
    responsavel_npi: texto('f-resp').toUpperCase() || null,
    tipo_projeto: $('f-tipo').value || null,
    nome_projeto: texto('f-nome').toUpperCase(),
    nnp: texto('f-nnp') || null,
    molde_produtos: texto('f-molde') || null,
    custo_planejado: arredondarMoeda(lerNumero('f-custo-plan')),
    custo_executado: arredondarMoeda(lerNumero('f-custo-exec')),
    data_emissao_cronograma: $('f-dt-emissao').value || null,
    kickoff_planejado: $('f-dt-k-plan').value || null,
    kickoff_executado: $('f-dt-k-exec').value || null,
    entrega_planejada: $('f-dt-e-plan').value || null,
    entrega_executada: $('f-dt-e-exec').value || null,
    notas: texto('f-notas') || null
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
    // Com RLS, um UPDATE bloqueado não gera erro: apenas não altera nenhuma linha.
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

async function editarProjeto(id) {
  if (!pode('editar')) return;

  // Lê da tabela base: a view pode não expor todas as colunas do formulário,
  // e salvar com campos vazios apagaria dados.
  const { data: p, error } = await consultar(
    supabaseClient.from('projetos_engenharia').select('*').eq('id', id).maybeSingle()
  );
  if (!usuarioAtual) return;
  if (error || !p) {
    mostrarToast(`Não foi possível abrir o projeto. ${error ? mensagemErro(error) : 'Ele pode ter sido removido.'}`, 'erro');
    return;
  }

  resetarFormulario();
  $('edit-id').value = p.id;
  $('f-item').value = p.item_codigo ?? '';
  definirSelect('f-unidade', p.unidade);
  definirSelect('f-status', p.status);
  definirSelect('f-tipo', p.tipo_projeto);
  $('f-cliente').value = p.cliente ?? '';
  $('f-resp').value = p.responsavel_npi ?? '';
  $('f-nome').value = p.nome_projeto ?? '';
  $('f-nnp').value = p.nnp ?? '';
  $('f-molde').value = p.molde_produtos ?? '';
  $('f-custo-plan').value = p.custo_planejado ?? 0;
  $('f-custo-exec').value = p.custo_executado ?? 0;
  const data = v => (parseDataISO(v) ? String(v).slice(0, 10) : '');
  $('f-dt-emissao').value = data(p.data_emissao_cronograma);
  $('f-dt-k-plan').value = data(p.kickoff_planejado);
  $('f-dt-k-exec').value = data(p.kickoff_executado);
  $('f-dt-e-plan').value = data(p.entrega_planejada);
  $('f-dt-e-exec').value = data(p.entrega_executada);
  $('f-notas').value = p.notas ?? '';

  $('form-titulo').textContent = `Editando: ${p.nome_projeto ?? ''}`;
  $('btn-cancelar-edicao').classList.remove('hidden');
  $('btn-salvar').textContent = 'Atualizar Projeto';
  atualizarPreviaFormulario();
  irParaAba('cadastro');
}

function resetarFormulario() {
  $('form-projeto').reset();
  $('form-projeto').querySelectorAll('option[data-extra]').forEach(o => o.remove());
  $('edit-id').value = '';
  $('form-titulo').textContent = 'Cadastrar Novo Projeto';
  $('btn-cancelar-edicao').classList.add('hidden');
  $('btn-salvar').textContent = 'Salvar Projeto';
  $('form-feedback').textContent = '';
  atualizarPreviaFormulario();
}

async function excluirProjeto(id) {
  if (!pode('excluir')) {
    mostrarToast('Seu perfil não permite excluir projetos.', 'erro');
    return;
  }
  const projeto = projetosCache.find(p => String(p.id) === String(id));
  if (!projeto) return;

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

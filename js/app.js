// js/app.js
let projetosCache = [];
let chartPrazoInstance = null;
let chartCustosInstance = null;

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

document.addEventListener('DOMContentLoaded', () => {
  configurarAbas();
  configurarEventos();
  carregarTudo();
});

function configurarAbas() {
  const btns = document.querySelectorAll('.tab-btn');
  const panels = document.querySelectorAll('.tab-panel');

  btns.forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      btns.forEach(b => {
        b.classList.remove('border-blue-600', 'text-blue-600');
        b.classList.add('border-transparent', 'text-slate-500');
      });
      btn.classList.add('border-blue-600', 'text-blue-600');
      btn.classList.remove('border-transparent', 'text-slate-500');

      panels.forEach(p => p.classList.add('hidden'));
      document.getElementById(`tab-${target}`).classList.remove('hidden');
    });
  });
}

function irParaAba(nome) {
  document.querySelector(`.tab-btn[data-tab="${nome}"]`).click();
}

function configurarEventos() {
  document.getElementById('filtro-busca').addEventListener('input', renderizarTabela);
  document.getElementById('filtro-unidade').addEventListener('change', renderizarTabela);
  document.getElementById('filtro-status').addEventListener('change', renderizarTabela);
  document.getElementById('btn-recarregar').addEventListener('click', carregarTudo);
  document.getElementById('form-projeto').addEventListener('submit', salvarProjeto);
  document.getElementById('btn-cancelar-edicao').addEventListener('click', resetarFormulario);
}

async function carregarTudo() {
  const statusEl = document.getElementById('status-conexao');
  try {
    const [{ data: projetos, error: errProj }, { data: indicadores, error: errInd }] = await Promise.all([
      supabaseClient.from('vw_projetos_indicadores').select('*').order('item_codigo', { ascending: true }),
      supabaseClient.from('indicadores_mensais').select('*').eq('ano', 2026).order('mes_numero', { ascending: true })
    ]);

    if (errProj) throw errProj;
    if (errInd) throw errInd;

    projetosCache = projetos || [];
    atualizarKPIs(projetosCache);
    renderizarTabela();
    renderizarConsolidacao(projetosCache);
    renderizarGraficos(indicadores || []);

    statusEl.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500"></span> Conectado (${projetosCache.length} projetos)`;
  } catch (err) {
    console.error(err);
    statusEl.innerHTML = `<span class="w-2 h-2 rounded-full bg-red-500"></span> Erro de conexão`;
  }
}

function atualizarKPIs(projetos) {
  const total = projetos.length;
  const concluidos = projetos.filter(p => p.status === 'CONCLUIDO').length;
  const andamento = projetos.filter(p => p.status === 'EM ANDAMENTO').length;

  const comRealizacao = projetos.filter(p => p.realizacao_pct !== null && p.realizacao_pct !== undefined);
  const mediaRealizacao = comRealizacao.length
    ? comRealizacao.reduce((acc, p) => acc + Number(p.realizacao_pct), 0) / comRealizacao.length
    : null;

  const totalPlan = projetos.reduce((acc, p) => acc + (Number(p.custo_planejado) || 0), 0);
  const totalExec = projetos.reduce((acc, p) => acc + (Number(p.custo_executado) || 0), 0);
  const balanco = calcularBalancoCusto(totalPlan, totalExec);

  document.getElementById('kpi-total').textContent = total;
  document.getElementById('kpi-status-detalhe').textContent = `${concluidos} concluídos · ${andamento} em andamento`;
  document.getElementById('kpi-realizacao').textContent = fmtPct(mediaRealizacao);
  document.getElementById('kpi-plan').textContent = fmtMoeda(totalPlan);
  document.getElementById('kpi-exec').textContent = `Executado: ${fmtMoeda(totalExec)}`;

  const balancoEl = document.getElementById('kpi-balanco');
  balancoEl.textContent = fmtMoeda(balanco);
  balancoEl.className = `text-2xl font-bold mt-1 ${balanco >= 0 ? 'text-emerald-600' : 'text-red-600'}`;
}

function renderizarConsolidacao(projetos) {
  // 1. TABELA REALIZAÇÃO (média dos projetos concluídos com realização válida por unidade)
  const unidades = ['MATRIZ', 'FILIAL'];
  const tbRealizacao = document.getElementById('tabela-realizacao-body');
  let htmlReal = unidades.map(u => {
    const lista = projetos.filter(p => p.unidade === u && p.status === 'CONCLUIDO' && p.realizacao_pct !== null && p.realizacao_pct !== undefined);
    const media = lista.length ? lista.reduce((s, p) => s + Number(p.realizacao_pct), 0) / lista.length : null;
    return `
      <tr>
        <td class="px-4 py-2 font-medium">${u}</td>
        <td class="px-4 py-2 text-center">${lista.length}</td>
        <td class="px-4 py-2 text-right font-semibold text-blue-600">${fmtPct(media)}</td>
      </tr>
    `;
  }).join('');

  const todosConcluidos = projetos.filter(p => p.status === 'CONCLUIDO' && p.realizacao_pct !== null && p.realizacao_pct !== undefined);
  const mediaGeral = todosConcluidos.length ? todosConcluidos.reduce((s, p) => s + Number(p.realizacao_pct), 0) / todosConcluidos.length : null;
  htmlReal += `
    <tr class="bg-slate-50 font-semibold">
      <td class="px-4 py-2">Total Geral</td>
      <td class="px-4 py-2 text-center">${todosConcluidos.length}</td>
      <td class="px-4 py-2 text-right text-blue-700">${fmtPct(mediaGeral)}</td>
    </tr>
  `;
  tbRealizacao.innerHTML = htmlReal;

  // 2. TABELA CUSTOS (por responsável NPI e por unidade)
  const responsaveis = [...new Set(projetos.map(p => (p.responsavel_npi || 'NÃO INFORMADO').toUpperCase()))].sort();
  const grupos = [...responsaveis.map(r => ({ label: r, filtro: p => (p.responsavel_npi || 'NÃO INFORMADO').toUpperCase() === r, destaque: false })),
                  ...unidades.map(u => ({ label: u, filtro: p => p.unidade === u, destaque: true }))];

  const tbCustos = document.getElementById('tabela-custos-body');
  tbCustos.innerHTML = grupos.map(g => {
    const lista = projetos.filter(g.filtro);
    const execConc = lista.filter(p => p.status === 'CONCLUIDO').reduce((s, p) => s + (Number(p.custo_executado) || 0), 0);
    const execDecl = lista.filter(p => p.status === 'DECLINADO').reduce((s, p) => s + (Number(p.custo_executado) || 0), 0);
    const somaExec = execConc + execDecl;

    const progConc = lista.filter(p => p.status === 'CONCLUIDO').reduce((s, p) => s + (Number(p.custo_planejado) || 0), 0);
    const progDecl = lista.filter(p => p.status === 'DECLINADO').reduce((s, p) => s + (Number(p.custo_planejado) || 0), 0);
    const somaProg = progConc + progDecl;

    const balancoPct = somaProg > 0 ? (somaExec - somaProg) / somaProg : null;

    return `
      <tr class="${g.destaque ? 'bg-slate-50 font-semibold' : ''}">
        <td class="px-3 py-2">${g.label}</td>
        <td class="px-3 py-2 text-right">${fmtMoeda(execConc)}</td>
        <td class="px-3 py-2 text-right">${fmtMoeda(execDecl)}</td>
        <td class="px-3 py-2 text-right font-semibold">${fmtMoeda(somaExec)}</td>
        <td class="px-3 py-2 text-right">${fmtMoeda(progConc)}</td>
        <td class="px-3 py-2 text-right">${fmtMoeda(progDecl)}</td>
        <td class="px-3 py-2 text-right font-semibold">${fmtMoeda(somaProg)}</td>
        <td class="px-3 py-2 text-right ${balancoPct !== null && balancoPct > 0 ? 'text-red-600' : 'text-emerald-600'}">${fmtPct(balancoPct, 2)}</td>
      </tr>
    `;
  }).join('');

  // 3. SOMA DE CUSTOS (executados de projetos concluídos por mês de entrega executada)
  const concluidosComData = projetos.filter(p => p.status === 'CONCLUIDO' && p.entrega_executada);
  let totalMatriz = 0;
  let totalFilial = 0;

  let htmlSoma = MESES.map((sigla, idx) => {
    const mesNum = idx + 1;
    const mMatriz = concluidosComData
      .filter(p => p.unidade === 'MATRIZ' && Number(p.entrega_executada.split('-')[1]) === mesNum)
      .reduce((s, p) => s + (Number(p.custo_executado) || 0), 0);
    const mFilial = concluidosComData
      .filter(p => p.unidade === 'FILIAL' && Number(p.entrega_executada.split('-')[1]) === mesNum)
      .reduce((s, p) => s + (Number(p.custo_executado) || 0), 0);
    totalMatriz += mMatriz;
    totalFilial += mFilial;

    return `
      <tr>
        <td class="px-4 py-2 font-medium">${sigla}</td>
        <td class="px-4 py-2 text-right">${fmtMoeda(mMatriz)}</td>
        <td class="px-4 py-2 text-right">${fmtMoeda(mFilial)}</td>
        <td class="px-4 py-2 text-right font-semibold">${fmtMoeda(mMatriz + mFilial)}</td>
      </tr>
    `;
  }).join('');

  htmlSoma += `
    <tr class="bg-slate-50 font-semibold">
      <td class="px-4 py-2">Total Geral</td>
      <td class="px-4 py-2 text-right">${fmtMoeda(totalMatriz)}</td>
      <td class="px-4 py-2 text-right">${fmtMoeda(totalFilial)}</td>
      <td class="px-4 py-2 text-right">${fmtMoeda(totalMatriz + totalFilial)}</td>
    </tr>
  `;
  document.getElementById('tabela-soma-custos-body').innerHTML = htmlSoma;
}

function renderizarGraficos(indicadores) {
  const getSerie = (unidade, campo) => MESES.map(m => {
    const reg = indicadores.find(i => i.mes_sigla === m && i.unidade === unidade);
    return reg && reg[campo] !== null ? +(Number(reg[campo]) * 100).toFixed(2) : null;
  });

  if (chartPrazoInstance) chartPrazoInstance.destroy();
  chartPrazoInstance = new Chart(document.getElementById('chart-prazo'), {
    type: 'line',
    data: {
      labels: MESES,
      datasets: [
        { label: 'Matriz (%)', data: getSerie('MATRIZ', 'resultado_prazo'), borderColor: '#2563eb', backgroundColor: '#2563eb20', tension: 0.3 },
        { label: 'Filial (%)', data: getSerie('FILIAL', 'resultado_prazo'), borderColor: '#10b981', backgroundColor: '#10b98120', tension: 0.3 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: { y: { min: 0, max: 105, ticks: { callback: v => `${v}%` } } }
    }
  });

  if (chartCustosInstance) chartCustosInstance.destroy();
  chartCustosInstance = new Chart(document.getElementById('chart-custos'), {
    type: 'bar',
    data: {
      labels: MESES,
      datasets: [
        { label: 'Matriz (%)', data: getSerie('MATRIZ', 'resultado_custos'), backgroundColor: '#3b82f6' },
        { label: 'Filial (%)', data: getSerie('FILIAL', 'resultado_custos'), backgroundColor: '#10b981' }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: { y: { min: 0, max: 105, ticks: { callback: v => `${v}%` } } }
    }
  });
}

function renderizarTabela() {
  const busca = document.getElementById('filtro-busca').value.toLowerCase().trim();
  const unidade = document.getElementById('filtro-unidade').value;
  const status = document.getElementById('filtro-status').value;

  const filtrados = projetosCache.filter(p => {
    const matchUnidade = !unidade || p.unidade === unidade;
    const matchStatus = !status || p.status === status;
    const texto = `${p.nome_projeto} ${p.cliente} ${p.molde_produtos || ''} ${p.responsavel_npi || ''}`.toLowerCase();
    const matchBusca = !busca || texto.includes(busca);
    return matchUnidade && matchStatus && matchBusca;
  });

  const tbody = document.getElementById('tabela-projetos-body');
  if (!filtrados.length) {
    tbody.innerHTML = `<tr><td colspan="12" class="text-center py-6 text-slate-400">Nenhum projeto encontrado.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtrados.map(p => {
    const balanco = calcularBalancoCusto(p.custo_planejado, p.custo_executado);
    const badgeStatus = p.status === 'CONCLUIDO'
      ? 'bg-emerald-100 text-emerald-700'
      : p.status === 'DECLINADO'
        ? 'bg-red-100 text-red-700'
        : 'bg-blue-100 text-blue-700';

    return `
      <tr class="hover:bg-slate-50">
        <td class="px-4 py-3 font-medium text-slate-700">${p.item_codigo ?? '—'}</td>
        <td class="px-4 py-3">${p.unidade}</td>
        <td class="px-4 py-3"><span class="px-2 py-0.5 rounded-full text-xs font-medium ${badgeStatus}">${p.status}</span></td>
        <td class="px-4 py-3 font-medium">${p.cliente}</td>
        <td class="px-4 py-3">
          <div class="font-medium text-slate-900">${p.nome_projeto}</div>
          <div class="text-xs text-slate-500">Molde: ${p.molde_produtos || '—'} · ${p.tipo_projeto || ''}</div>
        </td>
        <td class="px-4 py-3">${p.responsavel_npi || '—'}</td>
        <td class="px-4 py-3 text-right">${fmtMoeda(p.custo_planejado)}</td>
        <td class="px-4 py-3 text-right">${fmtMoeda(p.custo_executado)}</td>
        <td class="px-4 py-3 text-right font-medium ${balanco >= 0 ? 'text-emerald-600' : 'text-red-600'}">${fmtMoeda(balanco)}</td>
        <td class="px-4 py-3 text-center">${fmtDataBR(p.entrega_planejada)}</td>
        <td class="px-4 py-3 text-center font-semibold">${fmtPct(p.realizacao_pct, 0)}</td>
        <td class="px-4 py-3 text-center whitespace-nowrap">
          <button onclick="editarProjeto(${p.id})" class="text-blue-600 hover:underline text-xs mr-2">Editar</button>
          <button onclick="excluirProjeto(${p.id}, '${p.nome_projeto.replace(/'/g, '')}')" class="text-red-600 hover:underline text-xs">Excluir</button>
        </td>
      </tr>
    `;
  }).join('');
}

async function salvarProjeto(e) {
  e.preventDefault();
  const feedback = document.getElementById('form-feedback');
  const id = document.getElementById('edit-id').value;

  const payload = {
    item_codigo: document.getElementById('f-item').value ? Number(document.getElementById('f-item').value) : null,
    unidade: document.getElementById('f-unidade').value,
    status: document.getElementById('f-status').value,
    cliente: document.getElementById('f-cliente').value.trim().toUpperCase(),
    responsavel_npi: document.getElementById('f-resp').value.trim().toUpperCase() || null,
    tipo_projeto: document.getElementById('f-tipo').value,
    nome_projeto: document.getElementById('f-nome').value.trim().toUpperCase(),
    nnp: document.getElementById('f-nnp').value.trim() || null,
    molde_produtos: document.getElementById('f-molde').value.trim() || null,
    custo_planejado: Number(document.getElementById('f-custo-plan').value) || 0,
    custo_executado: Number(document.getElementById('f-custo-exec').value) || 0,
    data_emissao_cronograma: document.getElementById('f-dt-emissao').value || null,
    kickoff_planejado: document.getElementById('f-dt-k-plan').value || null,
    kickoff_executado: document.getElementById('f-dt-k-exec').value || null,
    entrega_planejada: document.getElementById('f-dt-e-plan').value || null,
    entrega_executada: document.getElementById('f-dt-e-exec').value || null,
    notas: document.getElementById('f-notas').value.trim() || null
  };

  feedback.textContent = 'Salvando...';
  feedback.className = 'text-sm text-slate-500';

  try {
    let error;
    if (id) {
      ({ error } = await supabaseClient.from('projetos_engenharia').update(payload).eq('id', id));
    } else {
      ({ error } = await supabaseClient.from('projetos_engenharia').insert([payload]));
    }
    if (error) throw error;

    feedback.textContent = id ? 'Projeto atualizado com sucesso!' : 'Projeto cadastrado com sucesso!';
    feedback.className = 'text-sm text-emerald-600 font-medium';
    resetarFormulario();
    await carregarTudo();
  } catch (err) {
    console.error(err);
    feedback.textContent = `Erro ao salvar: ${err.message}`;
    feedback.className = 'text-sm text-red-600';
  }
}

function editarProjeto(id) {
  const p = projetosCache.find(item => item.id === id);
  if (!p) return;

  document.getElementById('edit-id').value = p.id;
  document.getElementById('f-item').value = p.item_codigo ?? '';
  document.getElementById('f-unidade').value = p.unidade;
  document.getElementById('f-status').value = p.status;
  document.getElementById('f-cliente').value = p.cliente;
  document.getElementById('f-resp').value = p.responsavel_npi ?? '';
  document.getElementById('f-tipo').value = p.tipo_projeto ?? 'NOVO PRODUTO';
  document.getElementById('f-nome').value = p.nome_projeto;
  document.getElementById('f-nnp').value = p.nnp ?? '';
  document.getElementById('f-molde').value = p.molde_produtos ?? '';
  document.getElementById('f-custo-plan').value = p.custo_planejado ?? 0;
  document.getElementById('f-custo-exec').value = p.custo_executado ?? 0;
  document.getElementById('f-dt-emissao').value = p.data_emissao_cronograma ?? '';
  document.getElementById('f-dt-k-plan').value = p.kickoff_planejado ?? '';
  document.getElementById('f-dt-k-exec').value = p.kickoff_executado ?? '';
  document.getElementById('f-dt-e-plan').value = p.entrega_planejada ?? '';
  document.getElementById('f-dt-e-exec').value = p.entrega_executada ?? '';
  document.getElementById('f-notas').value = p.notas ?? '';

  document.getElementById('form-titulo').textContent = `Editando: ${p.nome_projeto}`;
  document.getElementById('btn-cancelar-edicao').classList.remove('hidden');
  document.getElementById('btn-salvar').textContent = 'Atualizar Projeto';
  irParaAba('cadastro');
}

function resetarFormulario() {
  document.getElementById('form-projeto').reset();
  document.getElementById('edit-id').value = '';
  document.getElementById('form-titulo').textContent = 'Cadastrar Novo Projeto';
  document.getElementById('btn-cancelar-edicao').classList.add('hidden');
  document.getElementById('btn-salvar').textContent = 'Salvar Projeto';
}

async function excluirProjeto(id, nome) {
  if (!confirm(`Deseja realmente excluir o projeto "${nome}"?`)) return;
  try {
    const { error } = await supabaseClient.from('projetos_engenharia').delete().eq('id', id);
    if (error) throw error;
    await carregarTudo();
  } catch (err) {
    alert(`Erro ao excluir: ${err.message}`);
  }
}

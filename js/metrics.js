// js/metrics.js
// Funções puras de cálculo e formatação (sem acesso ao DOM ou ao Supabase).

const MS_POR_DIA = 1000 * 60 * 60 * 24;

/**
 * Indica se o valor representa um número utilizável.
 * null, undefined, '' e NaN NÃO são tratados como zero.
 */
function temNumero(valor) {
  if (valor === null || valor === undefined) return false;
  if (typeof valor === 'string' && valor.trim() === '') return false;
  return Number.isFinite(Number(valor));
}

/** Converte para número; valores ausentes ou inválidos viram 0 (uso em somas). */
function toNumero(valor) {
  return temNumero(valor) ? Number(valor) : 0;
}

/** Arredonda para centavos, evitando resíduos de ponto flutuante (ex.: 0.1 + 0.2). */
function arredondarMoeda(valor) {
  const centavos = Math.round(toNumero(valor) * 100);
  return centavos === 0 ? 0 : centavos / 100; // evita -0
}

/** Soma um campo monetário de uma lista, acumulando em centavos. */
function somarCampo(lista, campo) {
  return lista.reduce((acc, item) => acc + Math.round(toNumero(item[campo]) * 100), 0) / 100;
}

/** Média de um campo, ignorando ausentes. Retorna null se não houver dados. */
function mediaCampo(lista, campo) {
  const validos = lista.filter(item => temNumero(item[campo]));
  if (!validos.length) return null;
  return validos.reduce((acc, item) => acc + Number(item[campo]), 0) / validos.length;
}

/** Normaliza textos de domínio: sem acentos, sem espaços nas pontas, em maiúsculas. */
function normalizarTexto(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

/**
 * Calcula a porcentagem de realização conforme aba METRICAS da planilha:
 * <= 0 dias: 100% (1.0)
 * <= 10 dias: 80% (0.8)
 * <= 20 dias: 60% (0.6)
 * <= 30 dias: 40% (0.4)
 * > 30 dias: 30% (0.3 - mínimo)
 */
function calcularRealizacaoPct(diasAtraso) {
  if (!temNumero(diasAtraso)) return null;
  const dias = Number(diasAtraso);
  if (dias <= 0) return 1.0;
  if (dias <= 10) return 0.8;
  if (dias <= 20) return 0.6;
  if (dias <= 30) return 0.4;
  return 0.3;
}

/**
 * Interpreta "YYYY-MM-DD" (com ou sem horário depois) como data de calendário.
 * Não depende do fuso do navegador. Retorna null para datas inexistentes.
 */
function parseDataISO(dataStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(String(dataStr ?? ''));
  if (!m) return null;
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const utc = Date.UTC(ano, mes - 1, dia);
  const d = new Date(utc);
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return { ano, mes, dia, utc };
}

/**
 * Diferença em dias corridos entre duas datas (YYYY-MM-DD): (dataFim - dataInicio).
 */
function diffDias(dataInicioStr, dataFimStr) {
  const d1 = parseDataISO(dataInicioStr);
  const d2 = parseDataISO(dataFimStr);
  if (!d1 || !d2) return null;
  return (d2.utc - d1.utc) / MS_POR_DIA;
}

/** Data de hoje (YYYY-MM-DD) no fuso local do usuário. toISOString() usaria UTC. */
function hojeISO() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/**
 * Balanço financeiro (Planejado - Executado).
 * Positivo = economia; Negativo = estouro.
 */
function calcularBalancoCusto(planejado, executado) {
  return arredondarMoeda(toNumero(planejado) - toNumero(executado));
}

/**
 * Desvio relativo (Executado - Programado) / Programado, usado na TABELA CUSTOS.
 * Positivo = estouro; Negativo = economia. null quando não há programado.
 */
function calcularDesvioPct(executado, programado) {
  const prog = arredondarMoeda(programado);
  if (prog <= 0) return null;
  return arredondarMoeda(toNumero(executado) - prog) / prog;
}

/**
 * Formatadores utilitários
 */
const FORMATADOR_MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function fmtMoeda(valor) {
  return FORMATADOR_MOEDA.format(arredondarMoeda(valor));
}

function fmtPct(valor, casas = 1) {
  if (!temNumero(valor)) return '—';
  let texto = (Number(valor) * 100).toFixed(casas);
  if (Number(texto) === 0) texto = (0).toFixed(casas); // evita "-0,00%"
  return `${texto.replace('.', ',')}%`;
}

function fmtDataBR(dataStr) {
  const d = parseDataISO(dataStr);
  if (!d) return '—';
  return `${String(d.dia).padStart(2, '0')}/${String(d.mes).padStart(2, '0')}/${d.ano}`;
}

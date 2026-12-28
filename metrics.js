// js/metrics.js

/**
 * Calcula a porcentagem de realização conforme aba METRICAS da planilha:
 * <= 0 dias: 100% (1.0)
 * <= 10 dias: 80% (0.8)
 * <= 20 dias: 60% (0.6)
 * <= 30 dias: 40% (0.4)
 * > 30 dias: 30% (0.3 - mínimo)
 */
function calcularRealizacaoPct(diasAtraso) {
  if (diasAtraso === null || diasAtraso === undefined || Number.isNaN(diasAtraso)) {
    return null;
  }
  if (diasAtraso <= 0) return 1.0;
  if (diasAtraso <= 10) return 0.8;
  if (diasAtraso <= 20) return 0.6;
  if (diasAtraso <= 30) return 0.4;
  return 0.3;
}

/**
 * Calcula a diferença em dias corridos entre duas datas (YYYY-MM-DD).
 * Retorna (dataFim - dataInicio).
 */
function diffDias(dataInicioStr, dataFimStr) {
  if (!dataInicioStr || !dataFimStr) return null;
  const d1 = new Date(`${dataInicioStr}T00:00:00`);
  const d2 = new Date(`${dataFimStr}T00:00:00`);
  return Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
}

/**
 * Balanço financeiro (Planejado - Executado).
 * Positivo = economia; Negativo = estouro.
 */
function calcularBalancoCusto(planejado, executado) {
  return (Number(planejado) || 0) - (Number(executado) || 0);
}

/**
 * Formatadores utilitários
 */
function fmtMoeda(valor) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(valor) || 0);
}

function fmtPct(valor, casas = 1) {
  if (valor === null || valor === undefined) return '—';
  return `${(Number(valor) * 100).toFixed(casas).replace('.', ',')}%`;
}

function fmtDataBR(dataStr) {
  if (!dataStr) return '—';
  const [ano, mes, dia] = dataStr.split('-');
  return `${dia}/${mes}/${ano}`;
}
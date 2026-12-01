import { calcularIndicadores } from './features/painel/indicadores.js';
const hoje = new Date();
const d = (n) => new Date(hoje.getTime() - n * 86400000).toISOString();
const casos = [
  { id: 1, status: 'pronto', created_date: d(3), updated_date: d(2) },
  { id: 2, status: 'pronto', protocolada: true, protocolada_em: d(1), created_date: d(5), updated_date: d(1) },
  { id: 3, status: 'gerado', created_date: d(1) },
  { id: 4, status: 'gerado', protocolada: true, protocolada_em: d(40), created_date: d(45) },
];
const i = calcularIndicadores(casos, '30d');
console.log({ naFila: i.naFila, revisadas: i.revisadas, protocoladas: i.protocoladas, taxa: i.taxaRevisao, var: i.variacaoProtocoladas, funil: i.funil.map((f) => `${f.rotulo}:${f.valor}`), spark: i.serie.map((s) => s.protocoladas).join(',') });

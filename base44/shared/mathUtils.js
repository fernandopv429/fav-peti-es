// Cálculos trabalhistas determinísticos (JavaScript puro) — cópia backend.
// Fonte única de verdade mantida em sincronia com src/lib/trabalhista/mathUtils.js.

import { regrasVigilanciaSP, categoriaCct } from './consultas.js';
import { parcelaSeguroDesemprego, parcelasSeguroDesemprego, anterioresSeguro, SEGURO_DESEMPREGO_2026 } from './vinculo.js';

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function formatBRL(n) {
  if (n == null || isNaN(n)) return '—';
  return Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

const UNIDADES = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
const DEZ_A_DEZENOVE = ['dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZENAS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CENTENAS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

function grupoPorExtenso(n) {
  if (n === 0) return '';
  if (n === 100) return 'cem';
  const c = Math.floor(n / 100);
  const resto = n % 100;
  const partes = [];
  if (c) partes.push(CENTENAS[c]);
  if (resto) {
    if (resto < 10) partes.push(UNIDADES[resto]);
    else if (resto < 20) partes.push(DEZ_A_DEZENOVE[resto - 10]);
    else {
      const d = Math.floor(resto / 10);
      const u = resto % 10;
      partes.push(u ? `${DEZENAS[d]} e ${UNIDADES[u]}` : DEZENAS[d]);
    }
  }
  return partes.join(' e ');
}

function inteiroPorExtenso(n) {
  if (n === 0) return 'zero';
  const milhoes = Math.floor(n / 1000000);
  const milhares = Math.floor((n % 1000000) / 1000);
  const centenas = n % 1000;
  const partes = [];
  if (milhoes) partes.push(milhoes === 1 ? 'um milhão' : `${grupoPorExtenso(milhoes)} milhões`);
  if (milhares) partes.push(milhares === 1 ? 'mil' : `${grupoPorExtenso(milhares)} mil`);
  if (centenas) partes.push(grupoPorExtenso(centenas));
  return partes.join(', ');
}

export function valorPorExtenso(valor) {
  const centavosTotais = Math.round((Number(valor) || 0) * 100);
  const reais = Math.floor(centavosTotais / 100);
  const centavos = centavosTotais % 100;
  const centavosTxt = centavos ? `${inteiroPorExtenso(centavos)} ${centavos === 1 ? 'centavo' : 'centavos'}` : '';
  if (!reais) return centavosTxt || 'zero reais';
  const reaisTxt = `${inteiroPorExtenso(reais)} ${reais === 1 ? 'real' : 'reais'}`;
  return centavos ? `${reaisTxt} e ${centavosTxt}` : reaisTxt;
}

export const numeroPorExtenso = valorPorExtenso;

export function brlComExtenso(valor) {
  if (valor == null || isNaN(valor)) return '';
  return `${formatBRL(valor)} (${valorPorExtenso(valor)})`;
}

// 'YYYY-MM-DD' TEM de ser lido como data LOCAL. new Date('2025-12-07') é
// interpretado como meia-noite UTC: rodando em UTC-3 (o navegador do
// escritório), getDate() devolve 6. Foi exatamente o que aconteceu na peça do
// Marcos — saldo de salário com 6 dias (R$ 429,64) em vez de 7 (R$ 501,25),
// porque o .docx é montado no navegador enquanto o backend (UTC) acertava.
function parseData(v) {
  if (!v) return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

// Data -> 'YYYY-MM-DD' no fuso LOCAL (toISOString() desfaria a correção acima).
function isoLocal(d) {
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

export function mesesContrato(admissao, rescisao) {
  if (!admissao || !rescisao) return null;
  const a = parseData(admissao);
  const r = parseData(rescisao);
  if (!a || !r || r < a) return null;
  let meses = 0;
  const inicioMs = new Date(a.getFullYear(), a.getMonth(), 1).getTime();
  const fimMs = new Date(r.getFullYear(), r.getMonth(), 1).getTime();
  const cursor = new Date(a.getFullYear(), a.getMonth(), 1);
  while (cursor.getTime() <= fimMs) {
    const mesEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    const start = cursor.getTime() === inicioMs ? a : new Date(cursor);
    const end = cursor.getTime() === fimMs ? r : mesEnd;
    const dias = Math.floor((end - start) / 86400000) + 1;
    if (dias >= 15) meses += 1;
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return Math.max(meses, 0);
}

export function anosCompletos(admissao, rescisao) {
  const m = mesesContrato(admissao, rescisao);
  return m == null ? null : Math.floor(m / 12);
}

export function projetarDataComAvisoPrevio(rescisao, diasAviso) {
  if (!rescisao || !diasAviso) return rescisao;
  const r = parseData(rescisao);
  if (!r) return rescisao;
  r.setDate(r.getDate() + diasAviso);
  return isoLocal(r);
}

export function avosEntreDatas(admissao, dataFinal, contarProjecaoUltimoMes) {
  if (!admissao || !dataFinal) return null;
  const a = parseData(admissao);
  const r = parseData(dataFinal);
  if (!a || !r || r < a) return null;
  let avos = 0;
  const cursor = new Date(a.getFullYear(), a.getMonth(), 1);
  const ultimoMes = new Date(r.getFullYear(), r.getMonth(), 1);
  const mesAdmissao = new Date(a.getFullYear(), a.getMonth(), 1).getTime();
  while (cursor <= ultimoMes) {
    const mesEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    const efetivoStart = cursor.getTime() === mesAdmissao ? a : new Date(cursor);
    const ehUltimo = cursor.getTime() === ultimoMes.getTime();
    const efetivoEnd = ehUltimo ? r : mesEnd;
    const dias = Math.floor((efetivoEnd - efetivoStart) / 86400000) + 1;
    if (dias >= 15 || (ehUltimo && contarProjecaoUltimoMes)) avos += 1;
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return Math.min(avos, 12);
}

// 13º PROPORCIONAL: só os meses do ANO da saída (com a projeção do aviso),
// mês com 15 dias ou mais conta 1/12 (Lei 4.090/62, art. 1º, § 2º). Antes a
// conta corria desde a admissão, travada em 12: a peça da Thais (admitida em
// 11/2024, saída projetada em 04/2026) saiu com 12/12 em vez de 3/12.
export function avos13NoAnoDaSaida(admissao, dataFinal) {
  const a = parseData(admissao);
  const r = parseData(dataFinal);
  if (!a || !r || r < a) return null;
  const inicioAno = new Date(r.getFullYear(), 0, 1);
  const inicio = a > inicioAno ? a : inicioAno;
  return avosEntreDatas(inicio, r, false);
}

// FÉRIAS PROPORCIONAIS: meses do período aquisitivo EM CURSO, que começa no
// último aniversário da admissão; fração de 15 dias ou mais conta 1/12
// (CLT, art. 146, parágrafo único). Os períodos já completos são férias
// vencidas, outra verba.
export function avosFeriasProporcionais(admissao, dataFinal) {
  const a = parseData(admissao);
  const r = parseData(dataFinal);
  if (!a || !r || r < a) return null;
  let inicio = new Date(a);
  while (true) {
    const prox = new Date(inicio.getFullYear() + 1, inicio.getMonth(), inicio.getDate());
    if (prox > r) break;
    inicio = prox;
  }
  let avos = 0;
  let cursor = new Date(inicio);
  while (true) {
    const prox = new Date(cursor.getFullYear(), cursor.getMonth() + 1, cursor.getDate());
    if (prox > r) break;
    avos += 1;
    cursor = prox;
  }
  const resto = Math.floor((r - cursor) / 86400000) + 1;
  if (resto >= 15) avos += 1;
  return Math.min(avos, 12);
}

export function avisoPrevio(salario, anos, { acordo = false } = {}) {
  if (!salario || anos == null) return null;
  const diasIntegral = Math.min(30 + anos * 3, 90);
  const dias = acordo ? Math.round(diasIntegral / 2) : diasIntegral;
  return { dias, diasIntegral, valor: round2((salario / 30) * dias) };
}

export function saldoSalario(salario, dataRescisao) {
  if (!salario || !dataRescisao) return null;
  const r = parseData(dataRescisao);
  if (!r) return null;
  const dias = r.getDate();
  return { dias, valor: round2((salario / 30) * dias) };
}

export function decimoTerceiroProporcional(salario, meses) {
  if (!salario || meses == null) return null;
  const avos = meses % 12 || 12;
  return { avos, valor: round2((salario / 12) * avos) };
}

export function feriasProporcionais(salario, meses) {
  if (!salario || meses == null) return null;
  const avos = meses % 12 || 12;
  const base = (salario / 12) * avos;
  return { avos, valor: round2(base * (4 / 3)) };
}

export function fgtsPeriodo(salario, meses, { multaPct = 0.4 } = {}) {
  if (!salario || meses == null) return null;
  const deposito = round2(salario * 0.08 * meses);
  const multa = round2(deposito * multaPct);
  return { deposito, multa, multa40: multa, multaPct };
}

export function dsrSobreValor(valor) {
  if (!valor) return null;
  return round2(valor / 6);
}

export function danoMoral10x(maiorRemuneracao) {
  if (!maiorRemuneracao) return null;
  return round2(maiorRemuneracao * 10);
}

export function temDanoMoralConcreto(caso = {}) {
  return Boolean(
    caso.tem_dano_moral
    || (caso.dano_fatos && String(caso.dano_fatos).trim().length >= 20)
    || (caso.dano_supervisor && String(caso.dano_supervisor).trim().length >= 20)
    || caso.tem_desvio
    || (caso.tem_ft && caso.tem_integracao_por_fora)
    || caso.tem_insalubridade
  );
}

// Busca na CCT já consultada (dadosCct.clausulas) a cláusula real e o
// percentual referentes a um tema (desvio/acúmulo/gratificação de função) —
// evita citar um número/percentual fixo quando a convenção da categoria do
// caso (vigilância/asseio/terceirizados) numera ou percentualiza diferente.
// Sem cláusula encontrada, quem chama usa o padrão anterior (fallback).
// Ordinais por extenso das CCTs. A API devolve o número da cláusula ESCRITO
// ("CLÁUSULA SEPTAGÉSIMA PRIMEIRA") e, pior, às vezes partido entre clausula_ref
// e clausula_titulo (ref="CLÁUSULA SEPTAGÉSIMA", titulo="PRIMEIRA - PENAS
// COMINATÓRIAS..."). Como a extração só procurava dígitos, o número nunca era
// encontrado e a peça saía citando "a cláusula de penalidade" sem identificá-la —
// exatamente o "sem as cláusulas da CCT" apontado na revisão.
const ORD_UNIDADE = {
  primeira: 1, segunda: 2, terceira: 3, quarta: 4, quinta: 5,
  sexta: 6, setima: 7, oitava: 8, nona: 9,
};
const ORD_DEZENA = {
  decima: 10, vigesima: 20, trigesima: 30, quadragesima: 40, quinquagesima: 50,
  qinquagesima: 50, sexagesima: 60, septuagesima: 70, septagesima: 70,
  setuagesima: 70, octogesima: 80, octagesima: 80, nonagesima: 90, centesima: 100,
};

export function numeroDaClausula(texto) {
  const t = String(texto || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const digito = /cl[aá]usula\s*(\d{1,3})/.exec(t) || /^\s*(\d{1,3})\s*[ª°.\-]/.exec(t);
  if (digito) return Number(digito[1]);
  let total = 0;
  for (const [nome, valor] of Object.entries(ORD_DEZENA)) {
    if (new RegExp(`\\b${nome}\\b`).test(t)) { total += valor; break; }
  }
  for (const [nome, valor] of Object.entries(ORD_UNIDADE)) {
    if (new RegExp(`\\b${nome}\\b`).test(t)) { total += valor; break; }
  }
  return total > 0 && total <= 200 ? total : null;
}

function buscarClausulaCct(dadosCct, regexTema) {
  if (!dadosCct?.clausulas?.length) return null;
  for (const c of dadosCct.clausulas) {
    // Campos vistos na resposta real da API de CCT: clausula_ref, titulo
    // (título do instrumento, não da cláusula), conteudo. clausula_titulo/
    // ementa/texto não existem hoje, mas são mantidos por robustez a shapes
    // futuros da API.
    const texto = [c.clausula_titulo, c.ementa, c.texto, c.conteudo].filter(Boolean).join(' ');
    if (!regexTema.test(texto)) continue;
    // Cláusulas de CCT numeiam por extenso ("CLÁUSULA SEXAGÉSIMA QUARTA") e o
    // percentual costuma ficar em parágrafo separado da definição do tema —
    // por isso a busca do percentual é na cláusula INTEIRA, não numa janela
    // estreita ao redor do termo buscado.
    // Lê o número de ref + titulo juntos: a API parte "SEPTAGÉSIMA PRIMEIRA"
    // entre os dois campos, e só a junção dá o 71º correto.
    const refNum = numeroDaClausula(`${c.clausula_ref || ''} ${c.clausula_titulo || ''}`)
      || numeroDaClausula(texto);
    const pctMatch = texto.match(/(\d{1,3})\s*%/);
    const pct = pctMatch ? Number(pctMatch[1]) : null;
    return {
      clausula: refNum ? `cláusula ${refNum}ª` : (c.clausula_ref || null),
      numero: refNum || null,
      percentual: (pct && pct >= 5 && pct <= 100) ? pct / 100 : null,
    };
  }
  return null;
}

// ============================================================
// MATRIZ DE REFLEXOS DO ESCRITÓRIO
// Derivada das peças reais da especialista: em Marcos e Luciano, TODOS os itens
// com reflexos batem, ao centavo, nestes percentuais sobre o principal
// (conferido em 6 verbas × 5 reflexos). Ex.: HE principal R$ 522,00 → DSR
// R$ 37,85 / aviso R$ 20,88 / 13º R$ 31,32 / férias+1/3 R$ 36,54 / FGTS+40%
// R$ 54,80 = R$ 703,39 no rol.
// Atenção: a peça do Jonathan usa a matriz ortodoxa (1/12 para 13º, 1/12+1/3
// para férias, 8%+40% de FGTS). São duas práticas no escritório; aqui ficou a
// que aparece em 2 das 3 referências. Trocar = mexer só nesta tabela.
// ============================================================
export const REFLEXOS_PCT = {
  'DSR': 0.0725,
  'aviso prévio': 0.04,
  '13º salário': 0.06,
  'férias + 1/3': 0.07,
  'FGTS': 0.075,
  'multa de 40% do FGTS': 0.03,
};
export const REFLEXOS_TOTAL_PCT = 0.3475;

// Rubricas como saem NO ROL DE PEDIDOS. A especialista soma FGTS e multa de 40%
// numa única rubrica ("FGTS + 40%"), embora o cálculo as mantenha separadas —
// aqui só a APRESENTAÇÃO agrupa; os percentuais continuam vindos de REFLEXOS_PCT.
const REFLEXOS_EXIBICAO = [
  ['DSR', ['DSR']],
  ['aviso prévio', ['aviso prévio']],
  ['13º salário', ['13º salário']],
  ['férias + 1/3', ['férias + 1/3']],
  ['FGTS + 40%', ['FGTS', 'multa de 40% do FGTS']],
];

// O rol trazia "R$ 1.874,40 + reflexos de R$ 651,35": um número que não se
// audita — não dá para saber se entrou DSR, se entrou FGTS, se faltou rubrica.
// Foi o apontamento "pedidos sem reflexos" da especialista. O campo `texto`
// devolve as cinco rubricas abertas, no formato da peça dela.
// `semDsr`: parcela MENSAL (adicional de insalubridade, acúmulo) não reflete em
// DSR — o mês já remunera o repouso. É o que as peças de set–nov/2026 pedem
// ("sem reflexo em DSR por se tratar de parcela mensal").
export function reflexosSobre(principal, { semDsr = false } = {}) {
  const p = Number(principal) || 0;
  if (p <= 0) return null;
  const exibicao = semDsr ? REFLEXOS_EXIBICAO.filter(([rotulo]) => rotulo !== 'DSR') : REFLEXOS_EXIBICAO;
  // O total é a SOMA das rubricas arredondadas — não 34,75% arredondado. As duas
  // contas divergem em R$ 0,01 em ~45% dos valores, e o pedido sairia com cinco
  // números que não fecham com o próprio total: é a primeira coisa que a parte
  // contrária confere. As rubricas são a fonte; o total é derivado delas.
  const rubricas = exibicao.map(([rotulo, chaves]) => {
    const pct = chaves.reduce((s, k) => s + (REFLEXOS_PCT[k] || 0), 0);
    return { rotulo, pct, valor: round2(p * pct) };
  });
  const valor = round2(rubricas.reduce((s, r) => s + r.valor, 0));
  const memoria = rubricas
    .map((r) => `${r.rotulo} ${(r.pct * 100).toFixed(2)}% ${formatBRL(r.valor)}`)
    .join(' · ');
  const partes = rubricas.map((r) => `${r.rotulo} (${formatBRL(r.valor)})`);
  const lista = partes.length > 1
    ? `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`
    : partes[0];
  const total = round2(p + valor);
  const texto = `acrescido dos reflexos em ${lista}, totalizando o valor estimado de ${formatBRL(total)}`;
  return { valor, memoria, texto, total, rubricas };
}

// ============================================================
// SALÁRIO MÍNIMO NACIONAL POR VIGÊNCIA (base da insalubridade, art. 192 CLT e
// Súmula Vinculante 4, e da multa convencional do SIEMACO). Valores conferidos
// nas peças do escritório de set–nov/2026 (David, Jenifer, Udson, Marcelo).
// Ano novo: acrescentar a linha.
// ============================================================
export const SALARIO_MINIMO = [
  ['2022-01-01', 1212.0],
  ['2023-01-01', 1302.0],
  ['2023-05-01', 1320.0],
  ['2024-01-01', 1412.0],
  ['2025-01-01', 1518.0],
  ['2026-01-01', 1621.0],
];

export function salarioMinimoEm(data) {
  const d = parseData(data);
  if (!d) return SALARIO_MINIMO[SALARIO_MINIMO.length - 1][1];
  const iso = isoLocal(d);
  let valor = SALARIO_MINIMO[0][1];
  for (const [inicio, v] of SALARIO_MINIMO) if (inicio <= iso) valor = v;
  return valor;
}

// ============================================================
// PARÂMETROS DA ESTIMATIVA DAS VERBAS POR HORA
// Antes, TODA verba que depende de contagem de horas saía "a apurar em
// liquidação", SEM VALOR. Esse era o maior furo do valor da causa: na peça de
// referência do Marcos essas seis verbas somam R$ 8.061,90 — 56% do gap de
// R$ 14.464,75 entre a peça gerada e a da especialista.
//
// A quantidade de horas de cada tese fica AQUI, num só lugar, e a memória de
// cálculo de cada item traz a conta inteira para o advogado auditar. Os padrões
// abaixo são os tecnicamente devidos (1h de intervalo por dia trabalhado, 10
// min a cada hora etc.) e ficam ACIMA das estimativas conservadoras da
// especialista — calibrar aqui, nunca no meio do cálculo.
// ============================================================
export const PARAMS_HORAS = {
  divisor_mensal: 220,                    // hora normal = salário / 220
  adicional_convencional_vigilancia: 0.60, // cl. 12º CCT vigilância
  adicional_convencional_demais: 0.50,     // art. 71, §4º / art. 59 CLT
  dias_mes_12x36: 15,                      // 12x36 = ~15 dias/mês
  dias_mes_padrao: 22,
  horas_prorrogacao_dia: 1,                // 30 min antes + 30 min depois
  horas_intervalo_dia: 1,                  // art. 71: 1h por dia trabalhado
  janela_noturna_horas: 7,                 // 22h–05h
  fator_hora_noturna_reduzida: 60 / 52.5,  // hora noturna de 52'30"
  adicional_noturno: 0.20,
  minutos_descanso_por_hora: 10,           // cl. 33º CCT vigilância
  horas_jornada_dia: 12,
  adicional_periculosidade: 0.30,
};

// Converte duração escrita em horas: "1 hora" → 1; "1h30" / "1H30." / "1:30"
// → 1,5; "30 min" → 0,5. Com { somar: true } soma as durações do texto
// ("30 min antes e 1h depois" → 1,5). Devolve null se não achar duração.
export function horasDoTexto(v, { somar = false } = {}) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  const s = String(v).toLowerCase().replace(',', '.');
  const re = /(\d+(?:\.\d+)?)\s*(?:h(?:oras?)?|:)\s*(\d{1,2})?\s*(?:min(?:utos?)?)?|(\d+(?:\.\d+)?)\s*min(?:utos?)?/g;
  const vals = [];
  let m;
  while ((m = re.exec(s))) {
    if (m[1] != null) vals.push(Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0));
    else if (m[3] != null) vals.push(Number(m[3]) / 60);
  }
  if (!vals.length) return null;
  const total = somar ? vals.reduce((a, b) => a + b, 0) : vals[0];
  return total > 0 && total <= 12 ? Math.round(total * 100) / 100 : null;
}

// INTERVALO: só o tempo SUPRIMIDO (decisão do jurídico, 13/11/2026 — item 6-A,
// art. 71, §4º, CLT). Gozou no máximo 15 min → pede 45 min. Sem intervalo
// nenhum → 1h. Duração não informada → 1h, com aviso na memória de cálculo.
// A classificação do texto é a MESMA de INTERVALO_ART71 (dadosTemplate.js).
export function intervaloSuprimidoHoras(caso = {}) {
  const total = PARAMS_HORAS.horas_intervalo_dia;
  const txt = String(caso.intervalo_usufruido || '').trim().replace(/[.;,\s]+$/, '');
  const semIntervalo = !!txt && /todo|integral|disposi[cç][aã]o|nenhum|n[aã]o\s+(usufru|goz|tinha|havia|fazia|tirava)|sem\s+intervalo|n[aã]o\s+tem/i.test(txt);
  if (semIntervalo) return { horasDia: total, memoria: 'sem intervalo' };
  const gozado = /meia\s*hora/i.test(txt) ? 0.5 : horasDoTexto(txt);
  if (gozado && gozado < total) {
    return { horasDia: round2(total - gozado), memoria: `gozava cerca de ${Math.round(gozado * 60)} min` };
  }
  return { horasDia: total, memoria: 'tempo gozado não informado, conferir' };
}

// Média de um intervalo escrito em texto ("4 a 6 vezes por mês" → 5).
function mediaNumerica(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const nums = String(v).match(/\d+(?:[.,]\d+)?/g);
  if (!nums || !nums.length) return null;
  const vals = nums.map((n) => parseFloat(n.replace(',', '.'))).filter((n) => Number.isFinite(n));
  if (!vals.length) return null;
  if (vals.length === 1) return vals[0];
  return (vals[0] + vals[1]) / 2;
}

// Mesma lógica de jornadaCruzaNoturno em shared/redacao.js e em
// features/entrevista/lib/dadosTemplate.js — mudou lá, mudar aqui também.
function cruzaNoturno(jornadaTxt) {
  const m = /(\d{1,2})[:h]?(\d{2})?\s*(?:[àa]s?|-)\s*(\d{1,2})[:h]?(\d{2})?/i.exec(jornadaTxt || '');
  if (!m) return false;
  const inicio = Number(m[1]);
  const fim = Number(m[3]);
  const dentroDaJanela = (h) => h >= 22 || h < 5;
  if (dentroDaJanela(inicio) || dentroDaJanela(fim)) return true;
  return fim < inicio;
}

// RESCISÃO SEM DATA: a data da ELABORAÇÃO faz as vezes dela.
//
// Acontece quando o contrato não foi formalmente encerrado — típico de rescisão
// indireta e de dispensa cuja baixa só será reconhecida em juízo ("parada na
// data da audiência"). O caso do Aluizio chegou assim, e sem data TUDO trava:
// mesesContrato devolve null, e com isso caem aviso prévio, 13º, férias, FGTS,
// multas e todas as verbas por hora. A peça saiu com R$ 629,23 de alçada, contra
// as dezenas de milhares que o contrato comporta, e com "[DATA DE RESCISÃO]"
// impresso no lugar da data.
//
// Marca `data_rescisao_presumida` para quem exibe a peça poder avisar que aquela
// data é a da elaboração, não uma data informada pelo cliente.
export function presumirRescisaoNaElaboracao(caso, hoje = new Date()) {
  if (!caso || caso.data_rescisao || !caso.data_admissao) return caso;
  const iso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
  caso.data_rescisao = iso;
  caso.data_rescisao_presumida = true;
  return caso;
}

// INTERVALO PADRÃO DO ESCRITÓRIO (decisão do usuário, 17/11/2026): "independente
// do que tiver na entrevista", a peça alega concessão parcial de 10 a 15
// minutos. A resposta original fica em intervalo_entrevista. Idempotente; é
// chamada no mapeamento do webhook, no cálculo e na montagem do modelo.
export const INTERVALO_PADRAO = '10 a 15 minutos';

// PRORROGAÇÃO PADRÃO (decisão do usuário, 17/11/2026, caso Vânia): SEMPRE 30
// minutos antes e 30 depois, mesmo que a entrevista traga outra média ("1h10",
// "30 antes e 40 depois" saiu "07:30 às 19:10"). Horário e cálculo ficam
// coerentes: 1h por dia. A resposta original fica em prorrogacao_entrevista /
// jornada_freq_extra_entrevista. Frequência ("3 vezes por mês") é preservada.
export const PRORROGACAO_PADRAO = '30min antes e 30min depois';
export function aplicarProrrogacaoPadrao(caso) {
  if (!caso || !(caso.jornada_extrapola || caso.prorrogacao_jornada)) return caso;
  if (caso.prorrogacao_jornada === PRORROGACAO_PADRAO) return caso;
  if (caso.prorrogacao_entrevista == null) caso.prorrogacao_entrevista = caso.prorrogacao_jornada || '';
  if (caso.jornada_freq_extra_entrevista == null) caso.jornada_freq_extra_entrevista = caso.jornada_freq_extra ?? '';
  caso.prorrogacao_jornada = PRORROGACAO_PADRAO;
  const freq = String(caso.jornada_freq_extra ?? '');
  if (!/vez|vezes|por\s+m[eê]s|\/\s*m[eê]s/i.test(freq)) caso.jornada_freq_extra = '1h';
  return caso;
}

export function aplicarIntervaloPadrao(caso) {
  aplicarProrrogacaoPadrao(caso);
  if (!caso || caso.intervalo_usufruido === INTERVALO_PADRAO) return caso;
  if (caso.intervalo_entrevista == null) {
    caso.intervalo_entrevista = caso.intervalo_usufruido
      || (caso.intervalo_gozado === true ? 'regular (não suprimido)' : '');
  }
  caso.intervalo_usufruido = INTERVALO_PADRAO;
  caso.intervalo_gozado = false;
  caso.tem_intervalo_suprimido = true;
  return caso;
}

export function calcularVerbasCaso(caso = {}, dadosCct = null) {
  aplicarIntervaloPadrao(caso);
  const itens = [];
  const salario = Number(caso.salario) || null;
  const maiorRem = Number(caso.maior_remuneracao) || salario;
  const meses = mesesContrato(caso.data_admissao, caso.data_rescisao);
  const anos = meses == null ? null : Math.floor(meses / 12);
  const folgasMes = Number(caso.ft_qtd_media) || null;
  const isAcordo = caso.tipo_dispensa === 'acordo';
  // Desvio, acúmulo e gratificação são ALTERNATIVOS sobre os mesmos fatos —
  // regra já escrita nas diretrizes de redação, mas o cálculo somava os três.
  // A peça do Jonathan pediu acúmulo de 20% E gratificação de 10% no mesmo
  // contrato (bis in idem apontado pela especialista como erro crítico).
  // Prioridade: desvio (mais específico) > acúmulo; gratificação de função só
  // existe para vigilante-condutor (cláusula 3º da CCT de vigilância).
  const ehVigilanteFuncao = /vigilante|vigil/i.test(caso.funcao || '');
  // Números e cláusulas da CCT de vigilância de SP (60%, cl. 3ª/33ª/64ª, Grupo
  // B) só valem para vigilante de SP. Fora de SP: o que a CCT do estado trouxer
  // (buscarClausulaCct) ou o padrão legal; sem base, a verba não é presumida.
  const vigilanciaSP = regrasVigilanciaSP(caso);
  // Vigilante FORA de SP (decisão 26/11/2026): as teses do vigilante de SP
  // entram, mas os percentuais e cláusulas vêm SÓ da CCT do estado (dadosCct
  // consultado por UF). O que ela não trouxer fica a apurar, com aviso.
  const vigilanciaForaSP = !vigilanciaSP && ehVigilanteFuncao && categoriaCct(caso) === 'vigilancia';
  const temDesvio = !!caso.tem_desvio;
  const temAcumulo = !!caso.tem_acumulo && !temDesvio;
  const temGratificacao = !!caso.tem_gratificacao && ehVigilanteFuncao;

  if (meses != null) {
    itens.push({ item: 'Duração do contrato', memoria: `${meses} mês(es) / ${anos} ano(s) completo(s)`, valor: null });
  }

  // VÍNCULO: saldo só quando o último mês NÃO foi pago (sentença-base: a
  // empresa pagava o mês no início do seguinte e pagou — saldo indeferido).
  const vinculo = caso.vinculo || null;
  const saldo = caso.vinculo_ultimo_mes_pago ? null : saldoSalario(salario, caso.data_rescisao);
  // Início das parcelas do período sem registro, limitado ao quinquênio
  // (CF 7º, XXIX). Superveniente: só o período como PJ/MEI — o período CLT
  // teve 13º e férias pagos na rescisão simulada.
  const inicioVinculo = (() => {
    if (!vinculo) return null;
    const ini = parseData(vinculo.inicio_sem_registro || caso.data_admissao);
    if (!ini) return null;
    const q = new Date(); q.setFullYear(q.getFullYear() - 5);
    return ini < q ? q : ini;
  })();
  if (saldo) itens.push({ item: 'Saldo de salário', memoria: `${saldo.dias} dia(s) do mês da rescisão (base 30)`, valor: saldo.valor });

  const ap = avisoPrevio(salario, anos, { acordo: isAcordo });
  if (ap) {
    const memoriaAp = isAcordo
      ? `${ap.dias} dias — metade de ${ap.diasIntegral} (art. 484-A, I, CLT — acordo)`
      : `${ap.dias} dias (Lei 12.506/2011)`;
    itens.push({ item: 'Aviso prévio indenizado', memoria: memoriaAp, valor: ap.valor });
  }
  const dataFim = ap ? (projetarDataComAvisoPrevio(caso.data_rescisao, ap.dias) || caso.data_rescisao) : caso.data_rescisao;
  const mesesProjetados = mesesContrato(caso.data_admissao, dataFim) ?? meses;
  const avos13 = salario ? avos13NoAnoDaSaida(caso.data_admissao, dataFim) : null;
  const valor13 = avos13 != null ? round2((salario / 12) * avos13) : null;
  if (valor13 != null) itens.push({ item: '13º proporcional', memoria: `${avos13}/12 avos (proj. aviso prévio)`, valor: valor13 });
  const avosFerias = salario ? avosFeriasProporcionais(caso.data_admissao, dataFim) : null;
  const valorFerias = avosFerias != null ? round2((salario / 12) * avosFerias * (4 / 3)) : null;
  if (valorFerias != null) itens.push({ item: 'Férias proporcionais + 1/3', memoria: `${avosFerias}/12 avos + 1/3 (proj. aviso prévio)`, valor: valorFerias });

  // FÉRIAS VENCIDAS + 1/3: períodos aquisitivos completos informados na
  // entrevista, do mais recente para trás. Em dobro quando o período
  // concessivo (12 meses após o aquisitivo) terminou antes da saída (CLT,
  // art. 137). Não existia: a Thais tinha 2024/2025 vencidas e a peça omitia.
  let valorFeriasVencidas = 0;
  if ((caso.tem_ferias_vencidas || vinculo) && salario) {
    const qtdInf = vinculo ? 99 : Math.max(1, Math.round(Number(caso.ferias_vencidas_qtd) || 1));
    const adm = parseData(caso.data_admissao);
    const saida = parseData(caso.data_rescisao);
    const periodos = [];
    if (adm && saida) {
      const completos = [];
      let ini = new Date(adm);
      while (true) {
        const fim = new Date(ini.getFullYear() + 1, ini.getMonth(), ini.getDate());
        if (fim > saida) break;
        completos.push({ ini: new Date(ini), fim });
        ini = fim;
      }
      // Vínculo: todos os períodos completos do tempo sem registro (nunca
      // houve férias), dentro do quinquênio.
      const elegiveis = inicioVinculo ? completos.filter((p) => p.fim > inicioVinculo) : completos;
      for (const p of elegiveis.slice(-qtdInf)) {
        const fimConcessivo = new Date(p.fim.getFullYear() + 1, p.fim.getMonth(), p.fim.getDate());
        periodos.push({ rotulo: `${p.ini.getFullYear()}/${p.fim.getFullYear()}`, dobro: saida > fimConcessivo });
      }
    }
    const lista = periodos.length ? periodos : (vinculo ? [] : Array.from({ length: qtdInf }, () => ({ rotulo: '', dobro: false })));
    valorFeriasVencidas = round2(lista.reduce((s, p) => s + salario * (4 / 3) * (p.dobro ? 2 : 1), 0));
    const desc = lista.map((p) => `${p.rotulo || 'período'}${p.dobro ? ' (em dobro, art. 137 da CLT)' : ''}`).join(', ');
    if (lista.length) itens.push({
      item: 'Férias vencidas + 1/3',
      memoria: `${lista.length} período(s): ${desc} — salário ${formatBRL(salario)} + 1/3`,
      valor: valorFeriasVencidas,
      resumo: periodos.length ? periodos.map((p) => `${p.rotulo}${p.dobro ? ', em dobro' : ''}`).join('; ') : '',
    });
  }

  // VÍNCULO — 13º SALÁRIOS dos anos anteriores ao da saída (o do ano da saída
  // já é o "13º proporcional"). Nunca houve pagamento no período sem registro.
  // Ano de início: meses com 15 dias ou mais (Lei 4.090/62, art. 1º, § 2º).
  if (vinculo && salario && inicioVinculo) {
    const fimAno = parseData(dataFim) || parseData(caso.data_rescisao);
    const anos13 = [];
    if (fimAno) {
      for (let ano = inicioVinculo.getFullYear(); ano < fimAno.getFullYear(); ano++) {
        let avos = 12;
        if (ano === inicioVinculo.getFullYear()) {
          avos = 12 - inicioVinculo.getMonth() - (inicioVinculo.getDate() > 17 ? 1 : 0);
        }
        if (avos > 0) anos13.push({ ano, avos });
      }
    }
    const v13 = round2(anos13.reduce((s, a) => s + (salario / 12) * a.avos, 0));
    if (v13 > 0) {
      itens.push({
        item: '13º salários (período sem registro)',
        memoria: anos13.map((a) => `${a.ano}: ${a.avos}/12`).join('; ') + ` × ${formatBRL(salario)}`,
        valor: v13,
        resumo: anos13.map((a) => (a.avos === 12 ? `${a.ano} integral` : `${a.ano}, ${a.avos}/12`)).join('; '),
      });
    }
  }

  if (ap && valor13 != null && valorFerias != null) {
    const baseIncontroversa = round2((saldo?.valor || 0) + ap.valor + valor13 + valorFerias + valorFeriasVencidas);
    itens.push({ item: 'Multa do art. 467 da CLT', memoria: `50% sobre saldo + aviso prévio + 13º + férias +1/3${valorFeriasVencidas ? ' (proporcionais e vencidas)' : ''} (verbas incontroversas)`, valor: round2(baseIncontroversa * 0.5) });
  }

  if (ap && salario) {
    itens.push({ item: 'Multa do art. 477 da CLT', memoria: '1 salário nominal (art. 477, §§ 6º e 8º, CLT)', valor: round2(salario) });
  }

  if (caso.tem_salarios_aberto && salario) {
    const qtd = Number(caso.salarios_aberto_qtd);
    if (qtd > 0) {
      itens.push({ item: 'Salários em aberto', memoria: `${qtd} mês(es) não quitado(s) × ${formatBRL(salario)}`, valor: round2(salario * qtd) });
    }
  }

  // Vínculo superveniente: depósitos só do período como PJ/MEI (o período CLT
  // foi depositado); as diferenças do contrato único vão para pedido próprio.
  const mesesFgts = vinculo && inicioVinculo
    ? (mesesContrato(inicioVinculo.toISOString().slice(0, 10), dataFim) ?? mesesProjetados)
    : mesesProjetados;
  const fg = fgtsPeriodo(salario, mesesFgts, { multaPct: isAcordo ? 0.2 : 0.4 });
  if (fg) {
    itens.push({ item: 'FGTS do período (8%)', memoria: `8% × ${mesesFgts} meses (proj. aviso prévio)${vinculo ? ' — período sem registro, nenhum depósito' : ''}`, valor: fg.deposito });
    itens.push({
      item: isAcordo ? 'Multa de 20% do FGTS (acordo)' : 'Multa de 40% do FGTS',
      memoria: isAcordo ? '20% sobre os depósitos (art. 484-A, II, CLT — acordo)' : '40% sobre os depósitos',
      valor: fg.multa,
    });
  }

  // VÍNCULO — seguro-desemprego (indenização substitutiva, Súmula 389, II,
  // do TST) e ressarcimento do custo da PJ/MEI imposta (dano material).
  if (vinculo && salario && meses != null && !isAcordo) {
    const meses36 = Math.min(36, meses);
    const nParcelas = parcelasSeguroDesemprego(meses36, anterioresSeguro(vinculo.vinc_seguro_anteriores));
    const parcela = parcelaSeguroDesemprego(salario);
    if (nParcelas && parcela) {
      itens.push({
        item: 'Seguro-desemprego (indenização substitutiva)',
        memoria: `${nParcelas} parcelas × ${formatBRL(parcela)} (${meses36} meses nos últimos 36; tabela MTE vigente desde ${SEGURO_DESEMPREGO_2026.vigencia})`,
        valor: round2(nParcelas * parcela),
        resumo: `${nParcelas} parcelas de ${formatBRL(parcela)}`,
      });
    }
  }
  if (vinculo && (vinculo.tipo === 'pj' || vinculo.tipo === 'mei' || vinculo.tipo === 'superveniente') && vinculo.custo_pj_valor) {
    itens.push({ item: 'Despesas com a pessoa jurídica (dano material)', memoria: 'valor informado na entrevista (contador, DAS, taxas)', valor: round2(vinculo.custo_pj_valor) });
  }

  // O capítulo DO DANO MORAL é incondicional no modelo (narrativa sempre
  // preenchida), então o valor também precisa sair sempre — senão o rol fica
  // com {{VALOR_DANO_MORAL_10X}} pendente.
  // Base: SALÁRIO-BASE (decisão do jurídico, 13/11/2026 — item 3-A). Antes era
  // a maior remuneração. O nome do item fica igual porque é a chave do token
  // VALOR_DANO_MORAL_10X em dadosTemplate.js.
  if (salario || maiorRem) {
    itens.push({ item: 'Dano moral (10x remuneração)', memoria: '10x o salário-base', valor: danoMoral10x(salario || maiorRem) });
  }

  // ---- Hora normal e reflexos: definidos ANTES dos itens ----
  // As folgas trabalhadas e a integração dos valores pagos por fora também são
  // verbas SALARIAIS e levam a matriz inteira de reflexos, como no rol da
  // especialista. Antes o helper vivia dentro do bloco das verbas por hora e só
  // elas tinham reflexo discriminado.
  const horaNormal = salario ? round2(salario / PARAMS_HORAS.divisor_mensal) : null;
  const addComReflexos = (item, memoria, valor, opcoes = {}) => {
    const v = round2(valor);
    if (!(v > 0)) return;
    itens.push({ item, memoria, valor: v });
    const r = reflexosSobre(v, opcoes);
    if (r && opcoes.reflexosSubsidiarios) {
      // Parcela indenizatória: reflexos só de forma SUBSIDIÁRIA e fora do valor
      // da causa (decisão do jurídico, 13/11/2026 — item 7-B, intervalo).
      const lista = r.texto.replace(/^acrescido dos reflexos em /, '').replace(/, totalizando o valor estimado de .*$/, '');
      itens.push({
        item: `Reflexos de ${item}`,
        memoria: `SUBSIDIÁRIO, fora do valor da causa — ${r.memoria}`,
        valor: r.valor,
        foraDaCausa: true,
        texto: `e, subsidiariamente, caso reconhecida a natureza salarial da parcela, reflexos em ${lista}, estes fora do valor da causa`,
      });
    } else if (r) {
      const pctTotal = r.rubricas.reduce((s, x) => s + x.pct, 0);
      itens.push({
        item: `Reflexos de ${item}`,
        memoria: `${(pctTotal * 100).toFixed(2)}% sobre ${formatBRL(v)} — ${r.memoria}`,
        valor: r.valor,
        // Frase pronta com as rubricas abertas, consumida pelo rol de pedidos.
        texto: r.texto,
      });
    }
  };

  // FOLGAS/FERIADOS TRABALHADOS (100%).
  //
  // (a) PRINCIPAL POR HORAS. Era `val_ft × folgas × meses`, onde val_ft é o
  //     "valor por folga" informado na entrevista — um erro ali multiplica por
  //     44: com val_ft = R$ 1.802,00 as folgas saíram R$ 79.288,00, dez vezes o
  //     devido, e o valor da causa foi a R$ 168 mil contra R$ 70 mil da
  //     especialista (risco de sucumbência e de "estimativa manifestamente
  //     exagerada"). A folga trabalhada é hora extra a 100%: 12h × hora normal
  //     × 2. O valor informado só prevalece se for plausível (até 1,5× a conta
  //     por horas) — abaixo disso ele é mais conservador e vale respeitar.
  //
  // (b) MATRIZ INTEIRA. Levava só DSR, e a 1/6 (16,67%), enquanto as outras
  //     cinco verbas usavam 7,25% — incoerência interna na mesma peça. Sobre o
  //     principal, faltavam aviso prévio, 13º, férias + 1/3 e FGTS + 40%: pelo
  //     art. 840, §1º da CLT, reflexo não pedido é dinheiro fora da mesa.
  //
  // (c) MÓDULO DE FOLGAS TRABALHADAS (01/12/2026). O valor RECEBIDO pela folga
  //     é abatimento a apurar em liquidação, nunca o valor do pedido (antes,
  //     val_ft "plausível" virava o pedido). Variante B (pago simples na folha):
  //     só a diferença do adicional, fator 1; demais variantes: o dia em dobro,
  //     fator 2. Divisor 220 (180 só com OK do advogado — vai no aviso).
  const folgasTotais = folgasMes && meses ? round2(folgasMes * meses) : null;
  const fatorFt = caso.ft_variante === 'B' ? 1 : 2;
  // A jornada do dia de folga é a do plantão: 12h na 12x36; nas demais escalas,
  // o módulo legal de 8h (antes eram 12h para todas).
  const horasFolga = /12\s*x\s*36/i.test(String(caso.escala || '')) || !caso.escala ? PARAMS_HORAS.horas_jornada_dia : 8;
  const porFolga = horaNormal ? round2(horasFolga * horaNormal * fatorFt) : null;
  const porFolgaInformado = Number(caso.val_ft) || null;
  if (porFolga && folgasTotais) {
    const clFt = buscarClausulaCct(dadosCct, /folga[^.]{0,160}100\s*%|100\s*%[^.]{0,160}folga/i);
    const memoria = fatorFt === 1
      ? `${horasFolga}h × hora normal ${formatBRL(horaNormal)} × adicional de 100% (hora simples paga na folha) = ${formatBRL(porFolga)}/folga × ${folgasTotais} folgas (${folgasMes}/mês × ${meses} meses), divisor 220`
      : `${horasFolga}h × hora em dobro ${formatBRL(round2(horaNormal * 2))} (hora normal ${formatBRL(horaNormal)} × 2) = ${formatBRL(porFolga)}/folga × ${folgasTotais} folgas (${folgasMes}/mês × ${meses} meses), divisor 220`;
    addComReflexos('Folgas trabalhadas (100%)', memoria, porFolga * folgasTotais);
    const it = itens.find((x) => x.item === 'Folgas trabalhadas (100%)');
    if (it) {
      Object.assign(it, {
        ft: {
          horaNormal, horaDobro: round2(horaNormal * 2), porFolga, horas: horasFolga, fator: fatorFt,
          total: folgasTotais, mes: folgasMes, meses, clausula: clFt?.clausula || null,
          // Diferença do divisor 180 (escala 12x36) — só informativa, para o advogado.
          valor180: salario ? round2(horasFolga * round2(salario / 180) * fatorFt * folgasTotais) : null,
        },
      });
    }
  } else if (porFolgaInformado && !horaNormal) {
    addComReflexos('Folgas trabalhadas (100%)', 'valor informado (sem salário para a conta por horas)', porFolgaInformado);
  }

  if (temAcumulo && salario && meses) {
    const cl = buscarClausulaCct(dadosCct, /ac[uú]mulo de fun/i);
    const pct = cl?.percentual ?? 0.2;
    const clTxt = cl?.clausula ? ` (${cl.clausula})` : '';
    itens.push({ item: `Acúmulo de função (${Math.round(pct * 100)}%)`, memoria: `${Math.round(pct * 100)}% × ${formatBRL(salario)} × ${meses} meses${clTxt}`, valor: round2(pct * salario * meses) });
  }

  if (temGratificacao && meses) {
    const gratVal = Number(caso.gratificacao_valor);
    if (caso.gratificacao_tipo === 'monitor_eletronico' && salario && vigilanciaSP) {
      // CCT de vigilância, Grupo B (monitoramento eletrônico/CFTV): Vigilante/
      // Monitor de Segurança Eletrônica = 5% sobre o piso (decisão 17/11/2026).
      const pct = 0.05;
      itens.push({ item: 'Gratificação de função (5%)', memoria: `5% × ${formatBRL(salario)} × ${meses} meses (CCT, Grupo B — Vigilante/Monitor de Segurança Eletrônica)`, valor: round2(pct * salario * meses) });
    } else if (gratVal > 0) {
      itens.push({ item: 'Gratificação/bônus de função', memoria: `${formatBRL(gratVal)}/mês × ${meses} meses`, valor: round2(gratVal * meses) });
    } else if (salario && caso.gratificacao_tipo !== 'monitor_eletronico') {
      const cl = buscarClausulaCct(dadosCct, /gratifica[çc][ãa]o de fun|condutor|motorista/i);
      // 10% e cl. 3ª são da CCT de vigilância de SP; fora dela só com cláusula.
      const pct = cl?.percentual ?? (vigilanciaSP ? 0.1 : null);
      const clTxt = cl?.clausula || (vigilanciaSP ? 'cláusula 3ª' : 'CCT');
      if (pct) itens.push({ item: `Gratificação de função (${Math.round(pct * 100)}%)`, memoria: `${Math.round(pct * 100)}% × ${formatBRL(salario)} × ${meses} meses (${clTxt})`, valor: round2(pct * salario * meses) });
    }
  }

  if (temDesvio && salario && meses) {
    const cl = buscarClausulaCct(dadosCct, /desvio de fun/i);
    // 50% e cl. 64ª são da CCT de vigilância de SP; fora dela só com cláusula.
    const pct = cl?.percentual ?? (vigilanciaSP ? 0.5 : null);
    const clTxt = cl?.clausula || (vigilanciaSP ? 'cláusula 64ª' : 'CCT');
    if (pct) itens.push({ item: `Desvio de função (${Math.round(pct * 100)}%)`, memoria: `${Math.round(pct * 100)}% × ${formatBRL(salario)} × ${meses} meses (${clTxt})`, valor: round2(pct * salario * meses) });
  }

  // ADICIONAL DE INSALUBRIDADE. Decisão do jurídico (12/11/2026): na inicial
  // pede-se SEMPRE o grau máximo, 40%, e a perícia define o grau — por isso o
  // percentual informado na entrevista não reduz o pedido. Base: salário mínimo
  // vigente em cada mês (art. 192 da CLT; Súmula Vinculante 4 do STF), como nas
  // peças do escritório. Parcela mensal: reflexos sem DSR.
  if (caso.tem_insalubridade && meses) {
    const pct = 0.4;
    const inicio = parseData(caso.data_admissao);
    if (inicio) {
      const porMinimo = new Map();
      for (let i = 0; i < meses; i++) {
        const ref = new Date(inicio.getFullYear(), inicio.getMonth() + i, 1);
        const sm = salarioMinimoEm(ref);
        porMinimo.set(sm, (porMinimo.get(sm) || 0) + 1);
      }
      let principal = 0;
      const partes = [];
      for (const [sm, qtd] of porMinimo) {
        principal += pct * sm * qtd;
        partes.push(`${formatBRL(sm)} × ${qtd} ${qtd === 1 ? 'mês' : 'meses'}`);
      }
      addComReflexos(
        'Adicional de insalubridade (40%)',
        `40% (grau máximo; grau final pela perícia) × salário mínimo vigente em cada mês: ${partes.join('; ')}`,
        principal,
        { semDsr: true },
      );
    }
  }

  if (caso.tem_assiduidade && caso.assiduidade_diferenca && meses) {
    const dif = Number(caso.assiduidade_diferenca);
    itens.push({ item: 'Bonificação de assiduidade (diferença)', memoria: `${formatBRL(dif)}/mês × ${meses} meses`, valor: round2(dif * meses) });
  }

  // Integração dos valores pagos por fora: verba salarial, leva a matriz. A
  // fundamentação já pedia os reflexos; o rol saía com o valor seco.
  if (caso.tem_integracao_por_fora && caso.valor_por_fora && meses) {
    const vpf = Number(caso.valor_por_fora);
    addComReflexos('Integração de valores por fora', `${formatBRL(vpf)}/mês × ${meses} meses`, round2(vpf * meses));
  }

  if (caso.tem_auxilio_alimentacao && caso.valor_aux_alimentacao && folgasMes && meses) {
    const va = Number(caso.valor_aux_alimentacao);
    itens.push({ item: 'Auxílio-alimentação nas folgas', memoria: `${formatBRL(va)}/dia × ${folgasMes}/mês × ${meses} meses`, valor: round2(va * folgasMes * meses) });
  }

  if (caso.tem_vale_transporte && folgasMes && meses) {
    const vc = Number(caso.val_conducao) || 5;
    const usouPadrao = !caso.val_conducao;
    const memoria = usouPadrao
      ? `2 conduções × R$ 5,00 (padrão — valor não informado) × ${folgasMes}/mês × ${meses} meses`
      : `2 conduções × ${formatBRL(vc)} × ${folgasMes}/mês × ${meses} meses`;
    itens.push({ item: 'Vale-transporte nas folgas', memoria, valor: round2(2 * vc * folgasMes * meses) });
  }

  // ---- Verbas que dependem de contagem de horas ----
  if (horaNormal && meses) {
    const ehVigilante = ehVigilanteFuncao;
    // 60% é o adicional da CCT de vigilância de SP (cl. 12ª). Fora dela, 50%
    // (art. 59 / art. 71, §4º, da CLT) — piso legal; percentual maior da CCT do
    // estado entra pela revisão.
    let adicConv = vigilanciaSP
      ? PARAMS_HORAS.adicional_convencional_vigilancia
      : PARAMS_HORAS.adicional_convencional_demais;
    // Vigilante fora de SP: adicional da cláusula de horas extras da CCT do
    // estado; sem ela, 50% (mínimo legal). O item informativo (valor null) leva
    // percentual e cláusula para o texto da peça (dadosTemplate).
    if (vigilanciaForaSP) {
      const clHe = buscarClausulaCct(dadosCct, /horas?\s+extra|extraordin[aá]ri/i);
      const pctHe = clHe?.percentual && clHe.percentual >= 0.5 ? clHe.percentual : null;
      if (pctHe) adicConv = pctHe;
      itens.push({
        item: 'Adicional convencional de horas extras',
        memoria: pctHe
          ? `${Math.round(pctHe * 100)}% (${clHe.clausula || 'CCT'} da CCT do estado)`
          : 'cláusula de horas extras não localizada na CCT do estado — usado o mínimo legal de 50%',
        valor: null,
        adicional_cct: pctHe ? { pct: pctHe, clausula: clHe.clausula || null } : null,
      });
    }
    const adicTxt = `${Math.round(adicConv * 100)}%`;
    const horaExtra = round2(horaNormal * (1 + adicConv));
    const eh12x36 = /12\s*x\s*36/i.test(`${caso.escala || ''} ${caso.jornada_horario || ''}`);
    const diasMes = eh12x36 ? PARAMS_HORAS.dias_mes_12x36 : PARAMS_HORAS.dias_mes_padrao;
    const diasTotais = diasMes * meses;
    const base = `hora normal ${formatBRL(horaNormal)} (salário ÷ ${PARAMS_HORAS.divisor_mensal})`;

    // 1-A) ESCALA 12x36 DESCARACTERIZADA (Súmula 85, IV, parte final afastada —
    // decisão do jurídico 13/11/2026). O capítulo sai sempre que a escala é
    // 12x36, mas o rol não tinha o pedido em dinheiro (apontado em 17/11/2026).
    // Padrão das peças do escritório (Udson, Gilson, Marcelo): horas além da 8ª
    // por plantão = 12h + prorrogação (30 min antes + 30 min depois) − 8h =
    // 5h, × 15 plantões/mês × meses, com o adicional convencional. Substitui o
    // item da prorrogação (a prorrogação já está dentro das 5h: sem bis in idem).
    if (eh12x36) {
      const txtFreq = String(caso.jornada_freq_extra ?? '');
      const ehFrequencia = /vez|vezes|por\s+m[eê]s|\/\s*m[eê]s/i.test(txtFreq);
      const prorrog = (!ehFrequencia && horasDoTexto(txtFreq))
        || horasDoTexto(caso.prorrogacao_jornada, { somar: true })
        || PARAMS_HORAS.horas_prorrogacao_dia;
      const horasPlantao = round2(12 + prorrog - 8);
      const horas = round2(horasPlantao * diasMes * meses);
      const resumo = `${String(horasPlantao).replace('.', ',')} horas por plantão, ${diasMes} plantões por mês, ${meses} ${meses === 1 ? 'mês' : 'meses'}, ${String(horas).replace('.', ',')} horas, adicional de ${adicTxt}, divisor ${PARAMS_HORAS.divisor_mensal}`;
      addComReflexos(
        'Horas extras — descaracterização da escala 12x36',
        `${horas}h (12h + ${String(prorrog).replace('.', ',')}h de prorrogação − 8h = ${String(horasPlantao).replace('.', ',')}h/plantão × ${diasMes} plantões/mês × ${meses} meses) × ${base} + ${adicTxt}`,
        horas * horaExtra,
      );
      const it = itens.find((i) => i.item === 'Horas extras — descaracterização da escala 12x36');
      if (it) it.resumo = resumo;
    }

    // 1) Horas extras pela prorrogação habitual (minutos que antecedem/sucedem)
    if (!eh12x36 && (caso.jornada_extrapola || caso.prorrogacao_jornada)) {
      // O Fav Sales manda "media_horas_extras" (→ jornada_freq_extra) como HORAS
      // POR DIA ("1 hora", "1h30") — é a soma do antecedente + sucedente. Antes
      // o número era lido como VEZES POR MÊS: "1 hora" virava 1 dia no mês e a
      // verba saía ~15x menor (caso Jonatas: R$ 115,71 em 6 meses). Só é lido
      // como frequência quando o texto diz "vez"/"por mês".
      const txtFreq = String(caso.jornada_freq_extra ?? '');
      const ehFrequencia = /vez|vezes|por\s+m[eê]s|\/\s*m[eê]s/i.test(txtFreq);
      const freq = ehFrequencia ? (mediaNumerica(txtFreq) ?? diasMes) : diasMes;
      const horasDia = (!ehFrequencia && horasDoTexto(txtFreq))
        || horasDoTexto(caso.prorrogacao_jornada, { somar: true })
        || PARAMS_HORAS.horas_prorrogacao_dia;
      const horas = round2(horasDia * freq * meses);
      addComReflexos(
        'Horas extras — prorrogação da jornada',
        `${horas}h (${String(horasDia).replace('.', ',')}h/dia × ${freq} dias/mês × ${meses} meses) × ${base} + ${adicTxt}`,
        horas * horaExtra,
      );
    }

    // 2) Intervalo intrajornada suprimido (art. 71, §4º)
    if (caso.intervalo_gozado === false || caso.intervalo_usufruido || caso.tem_intervalo_suprimido) {
      const sup = intervaloSuprimidoHoras(caso);
      const horas = round2(sup.horasDia * diasTotais);
      addComReflexos(
        'Intervalo intrajornada (art. 71 da CLT)',
        `${horas}h (${String(sup.horasDia).replace('.', ',')}h suprimida(s)/dia — ${sup.memoria} × ${diasMes} dias/mês × ${meses} meses) × ${base} + ${adicTxt}`,
        horas * horaExtra,
        { reflexosSubsidiarios: true },
      );
    }

    // 3) Adicional noturno + hora noturna reduzida (art. 73 CLT, Súm. 60 TST)
    if (caso.tem_adic_noturno || cruzaNoturno(caso.jornada_horario || caso.escala || '')) {
      const fictas = round2(PARAMS_HORAS.janela_noturna_horas * PARAMS_HORAS.fator_hora_noturna_reduzida);
      const excedente = round2(fictas - PARAMS_HORAS.janela_noturna_horas);
      const porNoite = round2((PARAMS_HORAS.adicional_noturno * fictas + excedente) * horaNormal);
      addComReflexos(
        'Adicional noturno e hora noturna reduzida',
        `${formatBRL(porNoite)}/noite [${PARAMS_HORAS.adicional_noturno * 100}% × ${fictas}h fictas + ${excedente}h de redução] × ${diasTotais} noites × ${base}`,
        porNoite * diasTotais,
      );
    }

    // 4) 10 minutos de descanso a cada hora (cl. 33º CCT vigilância de SP).
    // Fora de SP: só com a cláusula equivalente na CCT do estado; sem ela, o
    // capítulo sai e o pedido fica a apurar (item informativo, valor null).
    const clDez = vigilanciaForaSP && !caso.tem_dez_min_cct
      ? buscarClausulaCct(dadosCct, /dez\s*(?:\(10\)\s*)?minutos|10\s*(?:\(dez\)\s*)?minutos|descanso\s+sentad|assento/i)
      : null;
    if (vigilanciaForaSP && !caso.tem_dez_min_cct) {
      if (clDez) {
        const horasDia = round2((PARAMS_HORAS.minutos_descanso_por_hora / 60) * PARAMS_HORAS.horas_jornada_dia);
        const horas = round2(horasDia * diasTotais);
        addComReflexos(
          '10 minutos de descanso (CCT do estado)',
          `${horas}h (${PARAMS_HORAS.minutos_descanso_por_hora} min × ${PARAMS_HORAS.horas_jornada_dia}h = ${horasDia}h/dia × ${diasTotais} dias) × ${base} + ${adicTxt} (${clDez.clausula || 'CCT'} da CCT do estado)`,
          horas * horaExtra,
        );
        const it = itens.find((i) => i.item === '10 minutos de descanso (CCT do estado)');
        if (it) it.clausula = clDez.clausula || null;
      } else {
        itens.push({ item: '10 minutos de descanso — a apurar', memoria: 'cláusula de descanso de 10 minutos não localizada na CCT do estado', valor: null });
      }
    } else if (vigilanciaSP || caso.tem_dez_min_cct) {
      const horasDia = round2((PARAMS_HORAS.minutos_descanso_por_hora / 60) * PARAMS_HORAS.horas_jornada_dia);
      const horas = round2(horasDia * diasTotais);
      addComReflexos(
        '10 minutos de descanso (cláusula 33º da CCT)',
        `${horas}h (${PARAMS_HORAS.minutos_descanso_por_hora} min × ${PARAMS_HORAS.horas_jornada_dia}h = ${horasDia}h/dia × ${diasTotais} dias) × ${base} + ${adicTxt}`,
        horas * horaExtra,
      );
    }

    // 5) Periculosidade sobre as horas extras (Súm. 132, I, do TST)
    if (caso.tem_periculosidade || ehVigilante) {
      // FTs (folgas trabalhadas) também entram na base — decisão do usuário
      // (17/11/2026, Vânia): são horas extras a 100% e o vigilante trabalha nelas
      // sob o mesmo risco.
      const baseItens = itens.filter((i) => /^Horas extras|^Intervalo intrajornada|^10 minutos|^Folgas trabalhadas/.test(i.item));
      const baseHe = baseItens.reduce((s, i) => s + (Number(i.valor) || 0), 0);
      const comFt = baseItens.some((i) => /^Folgas trabalhadas/.test(i.item));
      if (baseHe > 0) {
        addComReflexos(
          'Adicional de periculosidade sobre as horas extras',
          `${PARAMS_HORAS.adicional_periculosidade * 100}% sobre ${formatBRL(round2(baseHe))} de horas extras${comFt ? ' e folgas trabalhadas' : ''} (Súm. 132, I, do TST)`,
          baseHe * PARAMS_HORAS.adicional_periculosidade,
        );
      }
    }
  }

  const somaVerbas = round2(itens.reduce((s, c) => s + (c.foraDaCausa ? 0 : (Number(c.valor) || 0)), 0));
  if (somaVerbas > 0) {
    itens.push({ item: 'Honorários advocatícios (15%)', memoria: '15% sobre o valor da causa (art. 85 do CPC)', valor: round2(somaVerbas * 0.15) });
  }

  return itens;
}
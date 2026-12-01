// MÓDULO DE VÍNCULO EMPREGATÍCIO (v2 do escritório, 30/11/2026; implantado em
// 01/12/2026). Trabalho sem registro em CTPS, no todo ou em parte: PJ, MEI,
// sem documento algum, ou contrato CLT convertido em PJ/MEI (superveniente).
//
// Origem: inicial + sentença de pejotização (TRT2, 27/11/2026). O vínculo foi
// ganho com PROVA DOCUMENTAL (contrato PJ contra a empresa, seleção pelo RH,
// pagamento fixo no CPF, crachá, aprovações do gestor) — por isso o capítulo é
// escrito fato a fato, só com o que o cliente contou na entrevista (item 15 do
// Fav Sales). Decisão do Luis (01/12/2026): dano moral e multa do 467 entram
// SEMPRE em caso de vínculo; o sistema só avisa a baixa probabilidade.

const vazio = (v) => v == null || String(v).trim() === '' || /^[-–—.]+$/.test(String(v).trim());

function dataIso(s) {
  if (!s) return null;
  const t = String(s).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
const parseD = (s) => { const i = dataIso(s); return i ? new Date(`${i}T12:00:00`) : null; };

function valorBRL(s) {
  if (s == null) return null;
  const raw = String(s).replace(/[^\d.,]/g, '');
  if (!raw) return null;
  const v = parseFloat(raw.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** Tipo do submódulo a partir da forma de contratação da entrevista. */
export function tipoVinculo(forma) {
  const f = String(forma || '');
  if (/^Era CLT|CLT.*(virou|convert)/i.test(f)) return 'superveniente';
  if (/^MEI/i.test(f)) return 'mei';
  if (/^PJ|CNPJ/i.test(f)) return 'pj';
  return 'sem_registro';
}

/**
 * Lê o bloco VINCULO do webhook (Fav Sales, item 15) e grava caso.vinculo.
 * Também fixa a data de admissão pelas regras do módulo (passo 2):
 * - superveniente: contrato único desde a admissão CLT;
 * - contrato escrito com início posterior e SEM prova de trabalho anterior:
 *   vale a data do contrato (na sentença-base o juiz descartou a data alegada).
 */
export function mapearVinculo(d = {}, caso = {}) {
  const v = d.VINCULO;
  if (!v || typeof v !== 'object') return caso;
  const tipo = tipoVinculo(v.vinc_forma);
  const vin = { ...v, tipo, parcial: /parte/i.test(String(v.vinc_registro || d.VINC_REGISTRO || '')) };
  vin.custo_pj_valor = valorBRL(v.vinc_custo_pj_valor);
  vin.valor_encerramento = valorBRL(v.vinc_valor_encerramento);
  const notas = [];

  if (tipo === 'superveniente' && dataIso(v.vinc_clt_admissao)) {
    vin.admissao_alegada = caso.data_admissao || null;
    caso.data_admissao = dataIso(v.vinc_clt_admissao);
    vin.inicio_sem_registro = dataIso(v.vinc_clt_retorno) || dataIso(v.vinc_clt_rescisao);
  } else {
    const contrato = parseD(v.vinc_inicio_contrato);
    const alegada = parseD(caso.data_admissao);
    if (contrato && (!alegada || contrato > alegada)) {
      if (vazio(v.vinc_prova_inicio) || !alegada) {
        vin.admissao_alegada = caso.data_admissao || null;
        if (alegada) notas.push(`Admissão fixada em ${v.vinc_inicio_contrato} (início do contrato escrito): o cliente alegou ${vin.admissao_alegada} sem prova de trabalho anterior. Se houver prova, corrija a data.`);
        caso.data_admissao = dataIso(v.vinc_inicio_contrato);
      } else {
        notas.push(`Admissão alegada anterior ao contrato escrito (${v.vinc_inicio_contrato}), com a prova: "${v.vinc_prova_inicio}". Confira: sem prova robusta o juiz tende a adotar a data do contrato.`);
      }
    }
    vin.inicio_sem_registro = caso.data_admissao;
  }
  vin.notas = notas;
  caso.vinculo = vin;
  // Saldo de salário só quando o último mês NÃO foi pago (sentença-base:
  // empresa pagava no mês seguinte e pagou — saldo indeferido).
  if (/^sim/i.test(String(v.vinc_ultimo_mes_pago || ''))) caso.vinculo_ultimo_mes_pago = true;
  return caso;
}

// ---------------------------------------------------------------------------
// SEGURO-DESEMPREGO — indenização substitutiva (Súmula 389, II, do TST).
// Tabela MTE vigente para benefícios a partir de 11/01/2026 (gov.br, publicada
// em 12/01/2026; reajuste INPC 3,90%): até R$ 2.222,17 → 80%; de R$ 2.222,18 a
// R$ 3.703,99 → R$ 1.777,74 + 50% do excedente; acima → R$ 2.518,65 (teto).
// Piso: salário mínimo (R$ 1.621,00 em 2026). Parcelas: Lei 7.998/90, art. 4º,
// § 2º (redação da Lei 13.134/2015), meses trabalhados nos 36 anteriores.
// ---------------------------------------------------------------------------
export const SEGURO_DESEMPREGO_2026 = { faixa1: 2222.17, faixa2: 3703.99, base2: 1777.74, teto: 2518.65, piso: 1621.0, vigencia: '11/01/2026' };

export function parcelaSeguroDesemprego(salarioMedio) {
  const t = SEGURO_DESEMPREGO_2026;
  const s = Number(salarioMedio) || 0;
  if (!(s > 0)) return null;
  let p;
  if (s <= t.faixa1) p = s * 0.8;
  else if (s <= t.faixa2) p = t.base2 + (s - t.faixa1) * 0.5;
  else p = t.teto;
  p = Math.max(t.piso, Math.min(t.teto, p));
  return Math.round(p * 100) / 100;
}

/** anteriores: 0 (1ª solicitação), 1 (2ª), 2+ (3ª em diante). */
export function parcelasSeguroDesemprego(meses36, anteriores = 0) {
  const m = Number(meses36) || 0;
  if (anteriores <= 0) return m >= 24 ? 5 : m >= 12 ? 4 : 0;
  if (anteriores === 1) return m >= 24 ? 5 : m >= 12 ? 4 : m >= 9 ? 3 : 0;
  return m >= 24 ? 5 : m >= 12 ? 4 : m >= 6 ? 3 : 0;
}

export function anterioresSeguro(txt) {
  const t = String(txt || '');
  if (/2\s*vezes|mais/i.test(t)) return 2;
  if (/1\s*vez/i.test(t)) return 1;
  return 0;
}

// ---------------------------------------------------------------------------
// REDAÇÃO DA IA — parágrafos [IA] do módulo, só com fatos da entrevista.
// ---------------------------------------------------------------------------
export const ROTULOS_VINCULO = {
  PJ_FICTICIA: 'VINC_PJ_FICTICIA',
  PESSOALIDADE: 'VINC_PESSOALIDADE',
  ONEROSIDADE: 'VINC_ONEROSIDADE',
  NAO_EVENTUALIDADE: 'VINC_NAO_EVENTUALIDADE',
  SUBORDINACAO: 'VINC_SUBORDINACAO',
  DANO_CONCRETO: 'VINC_DANO_CONCRETO',
};

const FATOS = [
  ['Forma de contratação', 'vinc_forma'], ['CNPJ/MEI', 'vinc_cnpj'], ['Razão social', 'vinc_razao_social'],
  ['Abertura do CNPJ/MEI', 'vinc_data_constituicao'], ['Atividade cadastrada', 'vinc_atividade_cnpj'],
  ['Contrato escrito', 'vinc_contrato_escrito'], ['Cláusulas do contrato', 'vinc_clausulas'],
  ['Processo seletivo', 'vinc_selecao'], ['Pagamento', 'vinc_pagamento'], ['Notas fiscais', 'vinc_notas_fiscais'],
  ['Custo da PJ', 'vinc_custo_pj'], ['Identificação com a empresa', 'vinc_identificacao'],
  ['Ordens e controle', 'vinc_ordens'], ['Substituição / exclusividade', 'vinc_pessoalidade'],
  ['Equipamentos', 'vinc_equipamentos'], ['Nº de empregados', 'vinc_qtd_empregados'],
  ['Desligamento', 'vinc_desligamento'], ['Empregos registrados (CTPS)', 'vinc_ctps_anteriores'],
  ['Colegas registrados', 'vinc_colegas'], ['Prejuízo concreto', 'vinc_dano_concreto'],
  ['Período CLT', 'vinc_clt_admissao'], ['Rescisão CLT', 'vinc_clt_rescisao'], ['Retorno como PJ/MEI', 'vinc_clt_retorno'],
];

export function fatosVinculoTexto(caso = {}) {
  const v = caso.vinculo || {};
  return FATOS.filter(([, k]) => !vazio(v[k])).map(([r, k]) => `- ${r}: ${String(v[k]).trim()}`).join('\n');
}

export function instrucaoVinculo(dados, caso = {}) {
  const v = caso.vinculo || {};
  const pj = v.tipo === 'pj' || v.tipo === 'mei' || v.tipo === 'superveniente';
  return [
    'Escreva os parágrafos FÁTICOS do capítulo "DO RECONHECIMENTO DO VÍNCULO EMPREGATÍCIO". O restante do capítulo (fundamento legal, art. 442-B, precedentes do STF, ônus da prova, competência, pedidos) JÁ ESTÁ no modelo — não escreva nada disso.',
    'Responda com blocos, cada um começando numa linha própria com o marcador exato entre colchetes, seguido do texto em UM parágrafo de prosa jurídica (3 a 6 frases):',
    pj ? '[PJ_FICTICIA] por que a pessoa jurídica/MEI nunca teve existência material autônoma (sem sede, empregados, clientela; atividade cadastrada diversa; aberta para viabilizar o pagamento; CTPS com empregos no mesmo setor). Termine com: "Tratava-se de instrumento formal destinado exclusivamente a viabilizar o pagamento da remuneração do reclamante."' : '',
    '[PESSOALIDADE] seleção (quem conduziu, entrevista, teste), trabalho prestado pelo próprio reclamante, impossibilidade de substituição.',
    '[ONEROSIDADE] valor fixo e invariável, independente de resultado; data certa; descrição nos comprovantes; ausência de risco ou investimento do reclamante; equipamentos da reclamada.',
    '[NAO_EVENTUALIDADE] continuidade por todo o período, frequência, inserção na atividade permanente da reclamada.',
    '[SUBORDINACAO] nomes e cargos dos superiores, ordens e canal, horário/escala, metas, autorizações (faltas, viagens, despesas), crachá/uniforme/e-mail corporativo, desligamento comunicado unilateralmente. É o parágrafo decisivo: use TODOS os fatos concretos disponíveis.',
    '[DANO_CONCRETO] somente se houver "Prejuízo concreto" nos fatos: o prejuízo efetivo que a falta de registro causou (uma ou duas frases, sem fundamento legal). Sem esse fato, OMITA este bloco.',
    'REGRAS: use SOMENTE os fatos abaixo — proibido inventar fato, nome, data, documento ou valor. Fato que não consta: omita. Nunca escreva "como certamente", "fraude cabal", "contradição insanável" nem prognósticos. Não cite Tema 1.389, súmulas, ementas nem artigos. Sempre "o reclamante" (o sistema ajusta o gênero). Sem título, sem lista, sem R$ exceto o valor do salário se constar.',
    '',
    `Função: ${caso.funcao || ''}. Período: ${caso.data_admissao || ''} a ${caso.data_rescisao || ''}. Salário: ${caso.salario || ''}.`,
    'FATOS DA ENTREVISTA (item 15):',
    fatosVinculoTexto(caso) || '(sem fatos)',
  ].filter(Boolean).join('\n');
}

/** Separa a resposta da IA nos tokens do modelo (VINC_*). */
export function parsearBlocoVinculo(texto) {
  const out = {};
  const t = String(texto || '');
  const re = /\[(PJ_FICTICIA|PESSOALIDADE|ONEROSIDADE|NAO_EVENTUALIDADE|SUBORDINACAO|DANO_CONCRETO)\]\s*([\s\S]*?)(?=\n?\s*\[(?:PJ_FICTICIA|PESSOALIDADE|ONEROSIDADE|NAO_EVENTUALIDADE|SUBORDINACAO|DANO_CONCRETO)\]|$)/g;
  let m;
  while ((m = re.exec(t))) {
    const corpo = m[2].replace(/\s+/g, ' ').trim();
    if (corpo) out[ROTULOS_VINCULO[m[1]]] = corpo;
  }
  return out;
}

function dataBR(iso) {
  const i = dataIso(iso);
  if (!i) return '';
  const [a, m, d] = i.split('-');
  return `${d}/${m}/${a}`;
}

function formaPagamento(txt) {
  const t = String(txt || '').toLowerCase();
  if (/pix/.test(t)) return 'por PIX';
  if (/dinheiro|esp[eé]cie/.test(t)) return 'em dinheiro';
  if (/transfer|dep[oó]sit|ted|conta/.test(t)) return 'por transferência bancária';
  return 'diretamente ao reclamante';
}

/**
 * Tokens e flags do capítulo de vínculo no modelo (v52). `blocoIA` é a
 * resposta da IA (BLOCO_VINCULO), com os marcadores [PESSOALIDADE] etc.
 * `diasAviso` e `dataRescisao` montam a data de saída projetada (OJ 82).
 */
export function dadosVinculo(caso = {}, { blocoIA = '', diasAviso = null } = {}) {
  const v = caso.vinculo;
  if (!v) return { vinculo: false };
  const tipo = v.tipo;
  const pjMei = tipo === 'pj' || tipo === 'mei' || tipo === 'superveniente';
  const ia = parsearBlocoVinculo(blocoIA);
  const out = {
    vinculo: true,
    vinculo_parcial: !!v.parcial,
    vinculo_pj: tipo === 'pj',
    vinculo_mei: tipo === 'mei',
    vinculo_sem_registro: tipo === 'sem_registro',
    vinculo_superveniente: tipo === 'superveniente',
    vinculo_pj_mei: pjMei,
    // PJ/MEI "direto" (sem período CLT antes): parágrafo da imposição da PJ.
    vinculo_pj_mei_direto: tipo === 'pj' || tipo === 'mei',
    VINC_FRASE_REGISTRO: v.parcial
      ? 'procedesse ao registro do contrato de trabalho em sua Carteira de Trabalho e Previdência Social por todo o período efetivamente trabalhado'
      : 'jamais procedesse ao registro do contrato de trabalho em sua Carteira de Trabalho e Previdência Social',
    VINC_RETORNO_FRASE: dataBR(v.vinc_clt_retorno) ? `Em ${dataBR(v.vinc_clt_retorno)}` : 'Logo em seguida',
    VINC_DECLARACAO: tipo === 'superveniente'
      ? `, declarando-se a unicidade contratual e a nulidade da rescisão simulada de ${dataBR(v.vinc_clt_rescisao) || v.vinc_clt_rescisao || ''}`
      : (tipo === 'pj' || tipo === 'mei') ? ', declarando-se a nulidade do contrato de prestação de serviços' : '',
    vinculo_foro: /^sim/i.test(String(v.vinc_eleicao_foro || '')),
    vinculo_arbitragem: /^sim/i.test(String(v.vinc_arbitragem || '')),
    VINC_FORMA_PAGAMENTO: formaPagamento(v.vinc_pagamento),
    VINC_ADMISSAO_CLT: dataBR(v.vinc_clt_admissao) || v.vinc_clt_admissao || '',
    VINC_DATA_RESCISAO_SIMULADA: dataBR(v.vinc_clt_rescisao) || v.vinc_clt_rescisao || '',
    VINC_DATA_RETORNO: dataBR(v.vinc_clt_retorno) || v.vinc_clt_retorno || '',
    VINC_PJ_OU_MEI: /MEI/i.test(String(v.vinc_forma || '')) ? 'microempreendedor individual' : 'pessoa jurídica',
    ...ia,
  };
  // Identificação da PJ/MEI só com o que se sabe (sem lacuna no meio da frase).
  const cnpj = String(v.vinc_cnpj || '').trim();
  const razao = String(v.vinc_razao_social || '').trim();
  const abertura = dataBR(v.vinc_data_constituicao) || String(v.vinc_data_constituicao || '').trim();
  if (tipo === 'mei') {
    out.VINC_PJ_IDENT = 'a formalização como microempreendedor individual'
      + (cnpj ? `, sob o CNPJ nº ${cnpj}` : '') + (abertura ? `, inscrição promovida em ${abertura}` : '');
  } else {
    out.VINC_PJ_IDENT = (razao ? `a constituição da pessoa jurídica ${razao}` : 'a constituição de pessoa jurídica')
      + (cnpj ? `, inscrita no CNPJ sob o nº ${cnpj}` : '') + (abertura ? `, constituída em ${abertura}` : '');
  }
  // Saída projetada (OJ 82 da SDI-1): rescisão + dias de aviso.
  const r = parseD(caso.data_rescisao);
  if (r && Number(diasAviso) > 0) {
    const p = new Date(r); p.setDate(p.getDate() + Number(diasAviso));
    out.DATA_SAIDA_PROJETADA = dataBR(p.toISOString().slice(0, 10));
  } else {
    out.DATA_SAIDA_PROJETADA = dataBR(caso.data_rescisao);
  }
  // Sem o parágrafo da IA, o requisito sai com frase genérica? Não: o módulo
  // proíbe fórmula genérica. O token fica vazio e a seção some; o aviso de
  // subordinação insuficiente avisa o advogado.
  return out;
}

/** Quantos fatos concretos de subordinação a entrevista trouxe (regra: ≥ 3). */
export function fatosSubordinacao(caso = {}) {
  const v = caso.vinculo || {};
  const txt = [v.vinc_ordens, v.vinc_identificacao].filter(Boolean).join('; ');
  return txt.split(/[;\n.]|,\s(?=[a-zà-ú])/i).map((s) => s.trim()).filter((s) => s.length >= 8).length;
}

/** Alertas permanentes ao advogado (seções 9 e 10 do módulo). */
export function avisosVinculo(caso = {}, { calculos = [] } = {}) {
  const v = caso.vinculo;
  if (!v) return [];
  const out = [...(v.notas || [])];
  const n = fatosSubordinacao(caso);
  if (n < 3) out.push(`Vínculo: a entrevista traz só ${n} fato(s) concreto(s) de subordinação (mínimo 3). Pergunte ao cliente: nome e cargo do chefe, como recebia ordens (WhatsApp/e-mail), horário e metas, se precisava de autorização para faltar, viajar ou gastar.`);
  out.push('Vínculo — pendência de conferência: situação atual do Tema 1.389 do STF (pejotização). A peça NÃO traz parágrafo sobre o tema nem sobre suspensão; confira antes de protocolar.');
  out.push('Vínculo: o capítulo não traz ementa (nenhuma verificada no Jusbrasil). Súmulas e artigos citados são âncoras.');
  out.push('Vínculo: multa do art. 467 e dano moral entram sempre (decisão do escritório), mas têm probabilidade reduzida em vínculo negado — o valor indicado vira teto (ADI 6.002).');
  if (v.vinc_pagamento_encerramento === 'Sim') out.push(`Vínculo: houve pagamento de encerramento${v.valor_encerramento ? ` (R$ ${v.valor_encerramento.toFixed(2).replace('.', ',')})` : ''}. O juízo tende a deduzi-lo do aviso prévio; não omita o fato.`);
  if (/^sim/i.test(String(v.vinc_arbitragem || ''))) out.push('Vínculo: o contrato tem cláusula de arbitragem — o parágrafo do art. 507-A entrou. Confira a remuneração frente ao dobro do teto do RGPS.');
  if (/^sim/i.test(String(v.vinc_eleicao_foro || ''))) out.push('Vínculo: o contrato tem eleição de foro — o parágrafo de ineficácia entrou.');
  const adm = parseD(caso.data_admissao);
  const cinco = new Date(); cinco.setFullYear(cinco.getFullYear() - 5);
  if (adm && adm < cinco) out.push('Vínculo: o contrato começou há mais de 5 anos. As parcelas foram limitadas ao quinquênio; confira o biênio e a Súmula 362 do TST para o FGTS.');
  const emp = String(v.vinc_qtd_empregados || '');
  const nEmp = parseInt(emp.replace(/\D/g, ''), 10);
  if (/mais de|acima/i.test(emp) || nEmp > 20) out.push('Vínculo: empresa com mais de 20 empregados — sem controle de ponto, use o art. 74, § 2º, da CLT e a Súmula 338, I, no capítulo de jornada (foi o que ganhou as horas extras na sentença-base).');
  if (vazio(v.vinc_dano_concreto)) out.push('Vínculo: a entrevista não traz prejuízo concreto da falta de registro; o dano moral sai só com o item padrão. Se houver (crédito negado, sem INSS, sem seguro-desemprego), complete.');
  const sd = calculos.find((c) => /^Seguro-desemprego/.test(c.item));
  if (!sd) out.push('Vínculo: a indenização do seguro-desemprego não foi calculada (meses insuficientes para a carência ou salário ausente); o pedido sai só como entrega das guias.');
  if (v.tipo === 'superveniente') out.push('Vínculo superveniente: as diferenças de FGTS e da indenização de 40% do período CLT dependem do extrato e do TRCT; o pedido sai com [A PREENCHER].');
  return out;
}

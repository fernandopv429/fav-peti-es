import { formatBRL, round2, brlComExtenso, temDanoMoralConcreto, salarioMinimoEm, horasDoTexto, aplicarIntervaloPadrao } from './mathUtils';

// JORNADA (pedido do escritório, 17/11/2026): o horário da peça já sai com a
// prorrogação embutida — "07:00 às 19:00" com 30 min antes e 30 min depois
// vira "06:30 às 19:30". SEMPRE 30 min de cada lado, salvo se a entrevista
// informar outro tempo para aquele lado.
function minutosDoTexto(s) {
  if (!s) return null;
  const h = horasDoTexto(s, { somar: true });
  if (h) return Math.round(h * 60);
  const n = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 180 ? n : null;
}
export function horarioComProrrogacao(jornada, prorrogTxt) {
  if (!jornada) return jornada;
  const t = String(prorrogTxt || '');
  const ladoRe = (lado) => new RegExp(`(\\d[\\d.,:]*\\s*(?:h(?:oras?)?|min(?:utos?)?)?(?:\\s*\\d+\\s*min(?:utos?)?)?)\\s*(?:de\\s+)?${lado}`, 'i');
  const antes = minutosDoTexto(ladoRe('antes').exec(t)?.[1]) || 30;
  const depois = minutosDoTexto(ladoRe('depois').exec(t)?.[1]) || 30;
  const fmt = (min) => {
    const m = ((min % 1440) + 1440) % 1440;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  };
  return String(jornada).replace(
    /\b(\d{1,2})(?::|h)(\d{2})?\s*(às|as|a|-|–|até)\s*(\d{1,2})(?::|h)?(\d{2})?\b/gi,
    (m, h1, m1, sep, h2, m2) => {
      const ini = Number(h1) * 60 + Number(m1 || 0) - antes;
      const fim = Number(h2) * 60 + Number(m2 || 0) + depois;
      return `${fmt(ini)} às ${fmt(fim)}`;
    },
  );
}
import { categoriaEntidadeCct, categoriaCct, tomadoraEhPublica, regrasVigilanciaSP, casoEmSP } from '../../../../base44/shared/consultas.js';
import { finalizarItensMulta } from '../../../../base44/shared/multasPadrao.js';
import { limparTravessoesDosDados } from '../../../../base44/shared/texto.js';
import { enderecoUltimaTomadora } from '../../../../base44/shared/localPrestacao.js';
import { avaliarInfortunio, descricaoNaFrase } from '../../../../base44/shared/infortunio.js';
import { itensDanoMoral, fraseSaudeDanoMoral, complementoJornadaDanoMoral } from '../../../../base44/shared/danoMoral.js';
import { REMISSAO_E, modulosEstimativa } from '../../../../base44/shared/adi6002.js';
import { dadosVinculo } from '../../../../base44/shared/vinculo.js';
import { dadosFolgas, fraseFolga4x2, fraseInvalida4x2 } from '../../../../base44/shared/folgas.js';

// VÍNCULO (módulo v2, modelo v52): tokens e flags do capítulo de
// reconhecimento de vínculo. Parágrafo de requisito sem fato da IA vira
// "[A PREENCHER…]" (o módulo proíbe fórmula genérica) e trava o download.
export function aplicarVinculo(dados, caso = {}, blocoIA = '') {
  const v = dadosVinculo(caso, { blocoIA, diasAviso: dados.DIAS_AVISO_PREVIO });
  Object.assign(dados, v);
  if (!v.vinculo) return dados;
  const falta = (rotulo) => `[A PREENCHER: fatos de ${rotulo} — a IA não redigiu]`;
  if (!dados.VINC_PESSOALIDADE) dados.VINC_PESSOALIDADE = falta('pessoalidade');
  if (!dados.VINC_ONEROSIDADE) dados.VINC_ONEROSIDADE = falta('onerosidade');
  if (!dados.VINC_NAO_EVENTUALIDADE) dados.VINC_NAO_EVENTUALIDADE = falta('não eventualidade');
  if (!dados.VINC_SUBORDINACAO) dados.VINC_SUBORDINACAO = falta('subordinação');
  if (v.vinculo_pj_mei && !dados.VINC_PJ_FICTICIA) dados.VINC_PJ_FICTICIA = falta('inexistência material da PJ/MEI');
  // Diferenças do contrato único (superveniente) dependem do extrato/TRCT.
  dados.VALOR_FGTS_UNICIDADE = '[A PREENCHER: valor das diferenças de FGTS e 40% do contrato único]';
  // Parágrafo das parcelas decorrentes (módulo 5.11), com as condições do
  // caso: dobra só com concessivo vencido; saldo só se o último mês não foi pago.
  const dobra = /dobro/i.test(String(dados.PERIODO_FERIAS_VENCIDAS || dados.PERIODO_FERIAS_VENCIDAS_CALC || ''));
  dados.VINC_PARCELAS = [
    'depósitos do Fundo de Garantia do Tempo de Serviço de todo o período não alcançado pela prescrição, acrescidos da indenização de 40%, com liberação mediante alvará ou, sendo inviável o depósito, pagamento direto ao reclamante',
    'décimos terceiros salários',
    `férias acrescidas do terço constitucional${dobra ? ', em dobro quanto ao período aquisitivo cujo período concessivo se esgotou sem fruição, na forma do artigo 137 da CLT' : ''}`,
    'aviso prévio indenizado proporcional, na forma da Lei nº 12.506/2011',
    ...(dados.VALOR_SALDO_SALARIO ? ['saldo de salário'] : []),
    'e a entrega das guias para habilitação no seguro-desemprego, sob pena de indenização substitutiva, nos termos da Súmula nº 389, item II, do Colendo Tribunal Superior do Trabalho',
  ].join('; ');
  return dados;
}

// DANO MORAL (modelo v49, 27/11/2026): lista "direitos lesados" + duas frases
// condicionais. Recalcular sempre que o BLOCO_DANO_MORAL mudar (geração pela
// IA, correção na revisão). `caso` opcional: sem ele, usa o que está em dados.
export function aplicarDanoMoral(dados, caso = null) {
  const c = caso || {
    recl_genero: dados.RECL_GENERO,
    acumulo_atividades: dados.ACUMULO_ATIVIDADES,
    doenca_descricao: dados.DOENCA_DESCRICAO,
  };
  dados.dano_itens = itensDanoMoral(dados, c, {
    blocoIA: dados.BLOCO_DANO_MORAL || '',
    jornada: dados.JORNADA_HORARIOS,
    escala: dados.ESCALA,
  });
  dados.DANO_SAUDE_FRASE = fraseSaudeDanoMoral(dados, c);
  dados.DANO_JORNADA_MADRUGADA = complementoJornadaDanoMoral(dados, dados.JORNADA_HORARIOS);
  return dados;
}

// ============================================================
// FONTE ÚNICA DE DADOS DA PETIÇÃO
// Alinhado ao MODELO-MESTRE (.docx docxtemplater) do escritório.
// Alimenta o PREVIEW e a EXPORTAÇÃO (docxtemplater). A IA NÃO gera
// o documento: valores são determinísticos (mathUtils); partes/contrato
// vêm do parser; textos livres do caso são poucos (dano moral etc.);
// as FLAGS ligam/desligam as seções {{#flag}}...{{/flag}} do .docx.
// ============================================================

// Rótulo do item calculado (mathUtils) -> campo {{VALOR_*}} do template
const CALC_CAMPO = {
  'Aviso prévio indenizado': 'VALOR_AVISO_PREVIO',
  'Saldo de salário': 'VALOR_SALDO_SALARIO',
  'Multa do art. 467 da CLT': 'VALOR_MULTA_467',
  '13º proporcional': 'VALOR_13',
  'Férias proporcionais + 1/3': 'VALOR_FERIAS',
  'FGTS do período (8%)': 'VALOR_FGTS',
  'Multa de 40% do FGTS': 'VALOR_MULTA_40',
  'Multa de 20% do FGTS (acordo)': 'VALOR_MULTA_40',
  'Dano moral (10x remuneração)': 'VALOR_DANO_MORAL_10X',
  'Folgas trabalhadas (100%)': 'VALOR_FT',
  'Reflexo DSR sobre FT (1/6)': 'VALOR_DSR',
  // As folgas e a integração passaram a levar a matriz inteira de reflexos
  // (mathUtils), como no rol da especialista — antes as folgas tinham só DSR a
  // 1/6 e a integração saía sem reflexo nenhum.
  'Reflexos de Folgas trabalhadas (100%)': 'VALOR_FT_REFLEXOS',
  'Reflexos de Integração de valores por fora': 'VALOR_INTEGRACAO_REFLEXOS',
  'Acúmulo de função (20%)': 'VALOR_ACUMULO',
  'Bonificação de assiduidade (diferença)': 'VALOR_ASSIDUIDADE',
  'Integração de valores por fora': 'VALOR_INTEGRACAO',
  'Auxílio-alimentação nas folgas': 'VALOR_AUX_ALIM_TOTAL',
  'Vale-transporte nas folgas': 'VALOR_VT_TOTAL',
  'Gratificação de função (10%)': 'VALOR_GRATIFICACAO',
  'Gratificação/bônus de função': 'VALOR_GRATIFICACAO',
  'Desvio de função (50%)': 'VALOR_DESVIO',
  // Insalubridade (40% do salário mínimo, reflexos sem DSR). A tag existe no
  // modelo a partir da v22 do .docx-mestre (linha do rol de pedidos).
  'Adicional de insalubridade (40%)': 'VALOR_INSALUBRIDADE',
  'Reflexos de Adicional de insalubridade (40%)': 'VALOR_INSALUBRIDADE_REFLEXOS',
  'Multa do art. 477 da CLT': 'VALOR_MULTA_477',
  'Salários em aberto': 'VALOR_SALARIOS_ABERTO',
  'Honorários advocatícios (15%)': 'VALOR_HONORARIOS',
  // Verbas por hora, agora estimadas (mathUtils) em vez de "a apurar em
  // liquidação". As tags abaixo ainda NÃO existem no .docx-mestre: os valores
  // já entram no VALOR_CAUSA_TOTAL e aparecem na tela, mas para saírem no rol
  // de pedidos o modelo precisa ser tokenizado com elas.
  'Horas extras — prorrogação da jornada': 'VALOR_HE_PRORROGACAO',
  'Horas extras — descaracterização da escala 12x36': 'VALOR_HE_12X36',
  'Férias vencidas + 1/3': 'VALOR_FERIAS_VENCIDAS',
  'Reflexos de Horas extras — descaracterização da escala 12x36': 'VALOR_HE_12X36_REFLEXOS',
  'Reflexos de Horas extras — prorrogação da jornada': 'VALOR_HE_PRORROGACAO_REFLEXOS',
  'Intervalo intrajornada (art. 71 da CLT)': 'VALOR_ART71',
  'Reflexos de Intervalo intrajornada (art. 71 da CLT)': 'VALOR_ART71_REFLEXOS',
  'Adicional noturno e hora noturna reduzida': 'VALOR_NOTURNO',
  'Reflexos de Adicional noturno e hora noturna reduzida': 'VALOR_NOTURNO_REFLEXOS',
  '10 minutos de descanso (cláusula 33º da CCT)': 'VALOR_DEZ_MINUTOS',
  'Reflexos de 10 minutos de descanso (cláusula 33º da CCT)': 'VALOR_DEZ_MINUTOS_REFLEXOS',
  // Vigilante fora de SP, com a cláusula equivalente na CCT do estado.
  '10 minutos de descanso (CCT do estado)': 'VALOR_DEZ_MINUTOS',
  'Reflexos de 10 minutos de descanso (CCT do estado)': 'VALOR_DEZ_MINUTOS_REFLEXOS',
  // VÍNCULO (módulo v2, 01/12/2026).
  '13º salários (período sem registro)': 'VALOR_13_VINCULO',
  'Seguro-desemprego (indenização substitutiva)': 'VALOR_SEGURO_DESEMPREGO',
  'Despesas com a pessoa jurídica (dano material)': 'VALOR_DANO_MATERIAL_PJ',
  'Adicional de periculosidade sobre as horas extras': 'VALOR_PERICULOSIDADE_HE',
  'Reflexos de Adicional de periculosidade sobre as horas extras': 'VALOR_PERICULOSIDADE_HE_REFLEXOS',
};

// Mesma tabela, com o percentual do fim do rótulo removido — usada como
// segunda tentativa quando a CCT do caso traz percentual diferente do padrão.
const semPercentual = (rotulo) => String(rotulo || '').replace(/\s*\(\d{1,3}%\)\s*$/, '').trim();
const CALC_CAMPO_SEM_PCT = Object.fromEntries(
  Object.entries(CALC_CAMPO).map(([chave, campo]) => [semPercentual(chave), campo]),
);

// Contrato de tags do .docx (documentação viva).
export const CAMPOS_TEMPLATE = [
  'VARA_CIDADE_REGIAO', 'RITO',
  'RECL_NOME', 'RECL_NACIONALIDADE', 'RECL_ESTADO_CIVIL', 'RECL_FUNCAO', 'RECL_RG', 'RECL_CPF',
  'RECL_PIS', 'RECL_CTPS', 'RECL_SERIE', 'RECL_NASCIMENTO', 'RECL_FILIACAO', 'RECL_ENDERECO', 'RECL_EMAIL',
  'RECLAMADA1_RAZAO', 'RECLAMADA1_CNPJ', 'RECLAMADA1_ENDERECO',
  'RECLAMADA2_RAZAO', 'RECLAMADA2_CNPJ', 'RECLAMADA2_ENDERECO',
  'RECLAMADA3_RAZAO', 'RECLAMADA3_CNPJ', 'RECLAMADA3_ENDERECO',
  'RECLAMADA4_RAZAO', 'RECLAMADA4_CNPJ', 'RECLAMADA4_ENDERECO',
  'RECLAMADA1_TEMPO_LABORADO', 'RECLAMADA2_TEMPO_LABORADO',
  'RECLAMADA3_TEMPO_LABORADO', 'RECLAMADA4_TEMPO_LABORADO', 'DESCONTO_DESCRICAO',
  'LOCAL_PRESTACAO_ENDERECO', 'DATA_ADMISSAO', 'DATA_RESCISAO', 'SALARIO',
  'MODO_RESCISAO', 'MOTIVO_SAIDA_RESUMIDO', 'DANO_MORAL_FATO_ESPECIFICO',
  'JORNADA_HORARIOS', 'ESCALA', 'INTERVALO_USUFRUIDO', 'INTERVALO_FRASE', 'INTERVALO_ART71', 'PRORROGACAO_JORNADA', 'FOLGAS_LABORADAS_MES',
  'ACUMULO_ATIVIDADES', 'ASSIDUIDADE_PROMETIDO', 'ASSIDUIDADE_PAGO', 'ASSIDUIDADE_DIFERENCA',
  'DOENCA_DESCRICAO', 'INFORTUNIO_REF', 'INFORTUNIO_PELO', 'DANO_SAUDE_FRASE', 'DANO_JORNADA_MADRUGADA',
  'REMISSAO_E', 'DOCUMENTOS_EXIBICAO', 'VALOR_ESTABILIDADE', 'DEZ_MIN_TITULO_CL', 'VALOR_A_PREENCHER', 'VALOR_PENSAO', 'VALOR_POR_FORA', 'VALOR_AUX_ALIMENTACAO',
  'CCT_ANO', 'CCT_CLAUSULAS', 'CCT_CLAUSULA_MULTA', 'DEZ_MIN_FUNDAMENTO', 'DESVIO_DESC',
  'PERIODO_FERIAS_PROP', 'PERIODO_13', 'PERIODO_FERIAS_VENCIDAS',
  'VALOR_SALDO_SALARIO', 'VALOR_MULTA_467',
  'VALOR_AVISO_PREVIO', 'VALOR_13', 'VALOR_FERIAS', 'VALOR_FGTS', 'VALOR_MULTA_40',
  'VALOR_FT', 'VALOR_DSR', 'VALOR_DANO_MORAL_10X', 'VALOR_CAUSA_TOTAL', 'DATA_PECA',
  'VALOR_MULTA_477', 'VALOR_SALARIOS_ABERTO', 'VALOR_HONORARIOS', 'FT_100',
  'VALOR_HE_PRORROGACAO', 'VALOR_HE_PRORROGACAO_REFLEXOS',
  'VALOR_HE_12X36', 'VALOR_HE_12X36_REFLEXOS', 'VALOR_HE_12X36_REFLEXOS_TEXTO', 'HE_12X36_RESUMO', 'PERC_HE_CONV_SUBSID', 'VALOR_FERIAS_VENCIDAS',
  'VALOR_ART71', 'VALOR_ART71_REFLEXOS',
  'VALOR_NOTURNO', 'VALOR_NOTURNO_REFLEXOS',
  'VALOR_DEZ_MINUTOS', 'VALOR_DEZ_MINUTOS_REFLEXOS',
  'VALOR_PERICULOSIDADE_HE', 'VALOR_PERICULOSIDADE_HE_REFLEXOS',
  // Reflexos discriminados (rubrica por rubrica) e valor das multas da CCT.
  'VALOR_HE_PRORROGACAO_REFLEXOS_TEXTO', 'VALOR_ART71_REFLEXOS_TEXTO',
  'VALOR_NOTURNO_REFLEXOS_TEXTO', 'VALOR_DEZ_MINUTOS_REFLEXOS_TEXTO',
  'VALOR_PERICULOSIDADE_HE_REFLEXOS_TEXTO', 'VALOR_MULTAS_CONV',
  'VALOR_FT_REFLEXOS', 'VALOR_FT_REFLEXOS_TEXTO',
  'VALOR_INTEGRACAO_REFLEXOS', 'VALOR_INTEGRACAO_REFLEXOS_TEXTO',
  // Vínculo (modelo v52).
  'VINC_FORMA_PAGAMENTO', 'VINC_ADMISSAO_CLT', 'VINC_DATA_RESCISAO_SIMULADA', 'VINC_DATA_RETORNO', 'VINC_PJ_OU_MEI',
  'VINC_PJ_IDENT', 'DATA_SAIDA_PROJETADA', 'VINC_PJ_FICTICIA', 'VINC_PESSOALIDADE', 'VINC_ONEROSIDADE',
  'VINC_NAO_EVENTUALIDADE', 'VINC_SUBORDINACAO', 'VALOR_13_VINCULO', 'PERIODO_13_VINCULO',
  'VALOR_SEGURO_DESEMPREGO', 'SEGURO_DESEMPREGO_RESUMO', 'VALOR_DANO_MATERIAL_PJ', 'VALOR_FGTS_UNICIDADE',
  'VINC_FRASE_REGISTRO', 'VINC_RETORNO_FRASE', 'VINC_DECLARACAO', 'VINC_PARCELAS',
  // Folgas trabalhadas (modelo v53).
  'FT_PAR_FATOS', 'FT_PAR_CALCULO', 'FT_PAR_REFLEXOS', 'FT_PAR_464', 'FT_REMUN_FRASE', 'FT_FERIADOS',
  'FT_CLAUSULA_CCT', 'FT_DIAS_MES', 'FRASE_FOLGA_4X2', 'FRASE_4X2_INVALIDA',
];

export const FLAGS_TEMPLATE = [
  'tem_tomadora', 'tem_reclamada3', 'tem_intervalo_suprimido', 'tem_reclamada4', 'sem_multas_conv', 'desconto_indevido', 'sem_justa_causa', 'rescisao_indireta', 'coacao_demissao', 'reversao_justa_causa',
  'tem_capitulo_rescisao', 'aviso_reversao', 'aviso_normal', 'acumulo_funcao', 'escala_12x36',
  'escala_4x2', 'adicional_noturno', 'integracao_por_fora', 'periculosidade', 'assiduidade',
  'vale_transporte', 'auxilio_alimentacao', 'doenca_ocupacional', 'estabilidade_doenca',
  'acidente_trabalho', 'acidente_risco', 'acidente_culpa', 'dano_itens', 'modulos_estimativa',
  'pensao_vitalicia', 'folgas_trabalhadas', 'tem_ferias_vencidas', 'tem_verba_por_hora', 'DEZ_MINUTOS_APURAR',
  'vinculo', 'vinculo_parcial', 'vinculo_pj', 'vinculo_mei', 'vinculo_sem_registro', 'vinculo_superveniente',
  'vinculo_pj_mei', 'vinculo_pj_mei_direto', 'vinculo_foro', 'vinculo_arbitragem',
  'ft_variante_b', 'ft_variante_c', 'ft_sem_contraprestacao', 'ft_domingo_feriado', 'ft_sumula_444',
];

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function dataExtenso(iso) {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const [, ano, mes, dia] = m;
  return `${Number(dia)} de ${MESES[Number(mes) - 1]} de ${ano}`;
}

const TRT_POR_UF = {
  SP: 'SEGUNDA REGIÃO', RJ: 'PRIMEIRA REGIÃO', MG: 'TERCEIRA REGIÃO', RS: 'QUARTA REGIÃO',
  BA: 'QUINTA REGIÃO', PE: 'SEXTA REGIÃO', CE: 'SÉTIMA REGIÃO', PA: 'OITAVA REGIÃO',
  PR: 'NONA REGIÃO', DF: 'DÉCIMA REGIÃO', AM: 'DÉCIMA PRIMEIRA REGIÃO', SC: 'DÉCIMA SEGUNDA REGIÃO',
  GO: 'DÉCIMA OITAVA REGIÃO',
};

const MODO_RESCISAO = {
  sem_justa_causa: 'sem justa causa',
  rescisao_indireta: 'rescisão indireta',
  nulidade_pedido_demissao: 'pedido de demissão coagido',
  reversao_justa_causa: 'justa causa (a reverter)',
  acordo: 'acordo (art. 484-A da CLT)',
};

// O modelo usa sempre "o reclamante {{MOTIVO_SAIDA_RESUMIDO}} em <data>" (art.
// 477, aviso prévio e verbas rescisórias), então o valor precisa trazer o verbo
// conjugado. Com "requerido a rescisão indireta" a peça saía "o reclamante
// requerido a rescisão indireta" (caso Jonatas, 13/11/2026).
const MOTIVO_SAIDA = {
  sem_justa_causa: 'foi dispensado sem justa causa',
  rescisao_indireta: 'requereu a rescisão indireta do contrato',
  nulidade_pedido_demissao: 'foi coagido e ameaçado a pedir demissão',
  reversao_justa_causa: 'foi dispensado por justa causa',
  acordo: 'teve o contrato encerrado por acordo',
};

const flag = (v) => !!v;
// Jornada que entra no período das 22h às 5h ("19:00 às 07:00", "22h-6h").
function cruzaNoturnoTxt(txt) {
  const hs = String(txt || '').match(/(\d{1,2})\s*(?:h|:)/g);
  if (!hs || hs.length < 2) return false;
  const [ini, fim] = hs.slice(0, 2).map((h) => Number(h.replace(/\D/g, '')));
  return fim < ini || ini >= 22 || ini < 5 || fim > 22;
}
const soDigitos = (s) => (s || '').replace(/\D/g, '');
// 0/ausente vira undefined (nunca string vazia): o nullGetter do
// docxtemplater (preencherDocxTemplate.js) só detecta valor faltando quando
// é undefined/null, nunca quando é ''. Com '' o tag some em silêncio, deixando
// parênteses/frases vazias na peça final (ex.: "por fora ()"); com undefined,
// vira o marcador visível [A PREENCHER: TAG] que o advogado precisa ver.
const valorOuTexto = (v) => (v == null || v === '' || v === 0 ? undefined : typeof v === 'number' ? formatBRL(v) : String(v));

// Correções de grafia de municípios recorrentes (erros de digitação/OCR do template e da IA)
const CORRECOES_MUNICIPIO = {
  'ITAPECERICA DA TERRA': 'ITAPECERICA DA SERRA',
  'ITAPECERICA DA TERRA/SP': 'ITAPECERICA DA SERRA/SP',
  'SAO PAULO/SP': 'SÃO PAULO/SP',
};
function corrigirMunicipio(nome) {
  if (!nome) return nome;
  return CORRECOES_MUNICIPIO[String(nome).toUpperCase()] || nome;
}

// Aceita "04902-170", "04902170" e "04.902-170" — este último não casava com
// `\d{5}` e fazia a comparação com o CEP consultado falhar (mesma correção
// aplicada às regex de base44/shared/consultas.js).
function cepDoEndereco(end) {
  const m = /(\d{2})\.?(\d{3})-?(\d{3})/.exec(String(end || ''));
  return m ? `${m[1]}${m[2]}${m[3]}` : null;
}

// Competência = local da PRESTAÇÃO DE SERVIÇOS (art. 651 CLT), NÃO a residência
// do empregado. Preferência: endereço da tomadora (recl2_logradouro) > local de
// prestação informado > endereço da empregadora. Rejeita o endereço residencial.
function localPrestacao(caso, dadosCep = []) {
  const resid = (caso?.recl_endereco || '').trim();
  // Regra FAV: última tomadora em que prestou serviço (vale também para casos
  // antigos, cujo local_prestacao gravado era sempre a 2ª reclamada).
  const cand = [enderecoUltimaTomadora(caso), caso?.local_prestacao, caso?.recl1_logradouro]
    .filter(Boolean)
    .map((s) => String(s).trim())
    .filter((s) => s !== resid);
  for (const end of cand) {
    const cep = cepDoEndereco(end);
    const v = (dadosCep || []).find(
      (d) => d && !d.erro && d.municipio && (!cep || String(d.cep || '').replace(/\D/g, '') === cep)
    );
    if (v) return { municipio: corrigirMunicipio(v.municipio), uf: v.uf };
  }
  return null;
}

// `comarca_uf` é gravado por mapearWebhook.extrairUF, que devolve "Cidade/UF"
// quando consegue identificar a cidade e só a UF quando não — os dois formatos
// têm de ser aceitos. Antes o código fazia
// `comarca_uf.replace(/[^A-Za-z]/g,'').slice(0,2)`, que em "São Paulo/SP"
// devolvia "SO" (e "IT" em "Itapecerica da Serra/SP"): UF errada e, como
// TRT_POR_UF["SO"] não existe, a peça saía sem a região do TRT.
function partesComarca(valor) {
  const s = String(valor || '').trim();
  if (!s) return { municipio: '', uf: '' };
  const m = /^(.*?)\s*\/\s*([A-Za-z]{2})$/.exec(s);
  if (m) return { municipio: m[1].trim(), uf: m[2].toUpperCase() };
  if (/^[A-Za-z]{2}$/.test(s)) return { municipio: '', uf: s.toUpperCase() };
  return { municipio: s, uf: '' };
}

// Último recurso: lê "Cidade/UF" ou "Cidade - UF" de dentro de um endereço.
function cidadeUfDoEndereco(end) {
  const m = /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ.\s']{2,40})\s*[-/]\s*([A-Z]{2})\b/.exec(String(end || ''));
  return m ? { municipio: m[1].trim(), uf: m[2].toUpperCase() } : { municipio: '', uf: '' };
}

// O município da vara vinha SÓ da consulta de CEP (`local`) ou de `caso.comarca`
// — campo que NÃO EXISTE no contrato do caso (o campo é `comarca_uf`). Quando a
// consulta de CEP não resolvia, ou quando o endereço da tomadora veio da Receita
// em vez do parser (e por isso não está em recl2_logradouro/local_prestacao), o
// município saía vazio e a peça imprimia "[VARA / CIDADE / REGIÃO]" no
// endereçamento E no capítulo da competência — visto na peça do Carlos Gabriel,
// que trazia o endereço completo da tomadora em São Paulo/SP logo abaixo.
// Agora há cadeia de fallback: CEP consultado → comarca_uf → endereço do caso.
function montarVaraCidadeRegiao(caso, local) {
  const daComarca = partesComarca(caso.comarca_uf);
  const doEndereco = cidadeUfDoEndereco(
    enderecoUltimaTomadora(caso) || caso.local_prestacao || caso.recl1_logradouro || ''
  );
  const municipio = corrigirMunicipio(local?.municipio || daComarca.municipio || doEndereco.municipio || '');
  const uf = String(local?.uf || daComarca.uf || doEndereco.uf || '').toUpperCase().slice(0, 2);
  if (!municipio) return '';
  const regiao = TRT_POR_UF[uf];
  return `${municipio.toUpperCase()}${uf ? `/${uf}` : ''}${regiao ? ` – ${regiao}` : ''}`;
}

// Deduz se o horário informado cruza o período noturno legal (22h–05h) —
// sem isso, `adicional_noturno` só ligava se a entrevista marcasse o campo
// explicitamente, e casos claros (ex.: 18h30 às 07h30) saiam sem a seção
// "DO ADICIONAL NOTURNO", que a mesma jornada exige. Mesma lógica duplicada
// em base44/shared/redacao.js (computeFlags) — mudou aqui, mudar lá também.
function jornadaCruzaNoturno(jornadaTxt) {
  const m = /(\d{1,2})[:h]?(\d{2})?\s*(?:[àa]s?|-)\s*(\d{1,2})[:h]?(\d{2})?/i.exec(jornadaTxt || '');
  if (!m) return false;
  const inicio = Number(m[1]);
  const fim = Number(m[3]);
  const dentroDaJanela = (h) => h >= 22 || h < 5;
  if (dentroDaJanela(inicio) || dentroDaJanela(fim)) return true;
  return fim < inicio; // turno que atravessa a meia-noite passa pela janela
}

// Período aquisitivo de férias vigente na rescisão: começa no último
// aniversário de admissão. Ex.: admissão 14/04/2025 e rescisão 07/12/2025 →
// "2025/2026"; admissão 12/09/2025 e rescisão 16/03/2026 → também "2025/2026".
// Confere com as três peças de referência da especialista.
function periodoAquisitivo(caso = {}) {
  const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(caso.data_admissao || '');
  const r = /^(\d{4})-(\d{2})-(\d{2})/.exec(caso.data_rescisao || '');
  if (!a || !r) return '';
  let ano = Number(r[1]);
  if (`${r[2]}-${r[3]}` < `${a[2]}-${a[3]}`) ano -= 1; // rescisão antes do aniversário
  return `${ano}/${ano + 1}`;
}

function hojeExtenso() {
  const d = new Date();
  return `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
}

// Narrativa CONCRETA do dano moral — determinística e coerente. Quando o
// parser devolve apenas um fragmento (ex.: "direitos lesados.") ou a IA de
// redação está desligada, constrói um parágrafo articulado a partir dos fatos
// do caso (desvio sem contraprestação, folgas via PIX/dinheiro, etc.). A IA,
// quando ativa, sobrescreve via BLOCO_DANO_MORAL (geracao.js).
export function narrativaDanoMoral(caso) {
  const raw = (caso.dano_fatos || caso.dano_supervisor || '').trim();
  if (raw.length >= 80) return raw; // narrativa real do parser — usa como está
  const fatos = [];
  if (caso.tem_desvio && caso.desvio_atividades) {
    const atv = String(caso.desvio_atividades).replace(/[.\s]+$/, '').toLowerCase().slice(0, 140);
    fatos.push(`compelido a exercer, de forma habitual, atribuições alheias à função contratada (desvio de função: ${atv}) sem qualquer contraprestação pecuniária`);
  }
  if (caso.tem_ft && (caso.tem_integracao_por_fora || /pix|dinheiro/i.test(raw))) {
    fatos.push(`laborado em dias de folga mediante pagamento informal (via PIX/dinheiro), à margem da folha salarial e dos recolhimentos previdenciários`);
  }
  if (!fatos.length && caso.tem_integracao_por_fora) {
    fatos.push('submetido a pagamentos por fora, sem os devidos recolhimentos previdenciários e fiscais');
  }
  const corpus = fatos.length
    ? `Durante todo o pacto contratual, o reclamante foi ${fatos.join(', ')}. `
    : (raw ? `${raw} ` : '');
  return `${corpus}Tais condutas ilícitas da reclamada violaram a dignidade pessoal e os valores morais do autor, gerando angústia, sofrimento e indignação, a ensejar a devida reparação moral.`;
}

export function montarDadosTemplate({ caso = {}, calculos = [], attrs = {}, dadosReceita = [], dadosCep = [], blocos = null } = {}) {
  aplicarIntervaloPadrao(caso);
  const dados = {};

  // 1) Valores determinísticos
  // INVARIANTE: o valor da causa soma apenas o que a peça efetivamente PEDE.
  // A peça do Jonathan cobrou R$ 5.300,66 na alçada (saldo de salário, multa do
  // art. 467 e multa do art. 477) sem que esses itens constassem do rol de
  // pedidos. Verba sem token mapeado não é impressa — logo, não entra na soma;
  // fica registrada em _itensSemToken para o modelo .docx ser corrigido.
  let somaCausa = 0;
  const itensSemToken = [];
  for (const c of calculos || []) {
    if (c.valor == null) continue;
    // O rótulo do item embute o percentual REAL da CCT ("Acúmulo de função
    // (25%)"), mas as chaves aqui são fixas no percentual padrão. Quando a
    // convenção do caso traz outro percentual, a busca falhava: a verba ficava
    // sem token, saía do valor da causa e o pedido virava "a apurar". Ficou mais
    // provável depois de a leitura de cláusula da CCT passar a funcionar — então
    // a comparação ignora o percentual entre parênteses no fim do rótulo.
    const campo = CALC_CAMPO[c.item] || CALC_CAMPO_SEM_PCT[semPercentual(c.item)];
    if (campo) dados[campo] = formatBRL(c.valor);
    // Reflexos: além do valor somado, o item traz a frase com as cinco rubricas
    // abertas (mathUtils.reflexosSobre). Vira a tag {{CAMPO_TEXTO}} usada no rol.
    if (campo && c.texto) dados[`${campo}_TEXTO`] = c.texto;
    // Memória legível do pedido ("5 horas por plantão, 15 plantões por mês…").
    if (campo === 'VALOR_HE_12X36' && c.resumo) dados.HE_12X36_RESUMO = c.resumo;
    if (campo === 'VALOR_FERIAS_VENCIDAS' && c.resumo) dados.PERIODO_FERIAS_VENCIDAS_CALC = c.resumo;
    if (campo === 'VALOR_13_VINCULO' && c.resumo) dados.PERIODO_13_VINCULO = c.resumo;
    if (campo === 'VALOR_SEGURO_DESEMPREGO' && c.resumo) dados.SEGURO_DESEMPREGO_RESUMO = c.resumo;
    // Honorários são calculados À PARTE (15% sobre o valor da causa, art. 85
    // CPC) — padrão do escritório. Não compõem o valor da causa (o rol de
    // pedidos não os lista como valor), senão o fecho fica maior que a soma
    // do rol. VALOR_HONORARIOS continua disponível para o tópico de honorários.
    if (c.item === 'Honorários advocatícios (15%)') continue;
    if (!campo) { itensSemToken.push(`${c.item} (${formatBRL(c.valor)})`); continue; }
    // Pedido SUBSIDIÁRIO (ex.: reflexos do intervalo, item 7-B do jurídico):
    // sai no rol, mas não soma no valor da causa (art. 292, VIII, do CPC).
    if (c.foraDaCausa) continue;
    somaCausa += Number(c.valor) || 0;
  }
  // Chave com underscore: não é tag do template, só diagnóstico para a UI/gate.
  dados._itensSemToken = itensSemToken;
  // O modelo-mestre pede {{FT_100}} numa única linha do rol (principal + reflexo
  // de DSR). A tag é montada mais abaixo, junto dos fallbacks "a apurar" — havia
  // DUAS atribuições de FT_100 e a de baixo vencia, deixando a de cima morta.
  const valorCausa = brlComExtenso(round2(somaCausa));
  dados.VALOR_CAUSA_TOTAL = valorCausa;
  // Aliases — algumas versões do template usam tags diferentes para o mesmo valor
  dados.VALOR_CAUSA = valorCausa;
  dados.VALOR_TOTAL_PEDIDOS = valorCausa;

  // Avos/dias para placeholders do template (frações de 13º/férias e dias de aviso)
  for (const c of calculos || []) {
    if (c.item === '13º proporcional') {
      const m = /(\d+)\/12/.exec(c.memoria || '');
      if (m) { dados.AVOS_13 = m[1]; dados.AVOS_13_FRACAO = `${m[1]}/12`; }
    }
    if (c.item === 'Férias proporcionais + 1/3') {
      const m = /(\d+)\/12/.exec(c.memoria || '');
      if (m) { dados.AVOS_FERIAS = m[1]; dados.AVOS_FERIAS_FRACAO = `${m[1]}/12`; }
    }
    if (c.item === 'Aviso prévio indenizado') {
      const m = /(\d+)\s*dias/.exec(c.memoria || '');
      if (m) dados.DIAS_AVISO_PREVIO = m[1];
    }
  }

  // 2) CNPJ oficial (BrasilAPI)
  const receita = (cnpj) => (dadosReceita || []).find((d) => d && !d.erro && soDigitos(d.cnpj) === soDigitos(cnpj));
  const r1 = receita(caso.recl1_cnpj);
  const r2 = receita(caso.recl2_cnpj);

  // 3) Competência
  const local = localPrestacao(caso, dadosCep);
  dados.VARA_CIDADE_REGIAO = montarVaraCidadeRegiao(caso, local) || '[VARA / CIDADE / REGIÃO]';
  // LOCAL DE PRESTAÇÃO: nunca o endereço residencial do reclamante. Preferência:
  // tomadora (recl2) > local informado > empregadora (recl1/receita). Rejeita o
  // endereço residencial em qualquer posição (o parser pode tê-lo gravado em
  // local_prestacao/recl2_logradouro por erro); se houver 2ª reclamada, usa o
  // endereço da tomadora vindo da Receita (r2.endereco) quando o parser não o
  // extraiu da entrevista.
  // Rejeita a residência do reclamante por CEP (robusto a correções de
  // grafia/acento feitas pelo parser ou ViaCEP) — a comparação por string
  // exata falhava quando a residência vinha normalizada e vazava como local
  // de prestação. Preferência: tomadora (recl2) > local informado > empregadora.
  const residEnd = (caso.recl_endereco || '').trim().toLowerCase();
  const cepResid = cepDoEndereco(caso.recl_endereco);
  const rejeitarResid = (s) => {
    if (!s) return true;
    if (String(s).trim().toLowerCase() === residEnd) return true;
    const cep = cepDoEndereco(s);
    return Boolean(cepResid && cep && cep === cepResid);
  };
  const localInformado = caso.local_prestacao && !rejeitarResid(caso.local_prestacao) ? caso.local_prestacao : null;
  const candLocal = [
    enderecoUltimaTomadora(caso), localInformado, caso.recl2_logradouro, (r2 && r2.endereco), caso.recl1_logradouro, (r1 && r1.endereco),
  ].filter(Boolean).map((s) => String(s).trim()).filter((s) => !rejeitarResid(s));
  dados.LOCAL_PRESTACAO_ENDERECO = candLocal[0] || '[LOCAL DE PRESTAÇÃO]';
  dados.RITO = attrs.rito === 'sumarissimo' ? 'sumaríssimo' : 'ordinário';

  // 4) Reclamante
  dados.RECL_NOME = (caso.recl_nome || '[NOME DO RECLAMANTE]').toUpperCase();
  const _genNac = (caso.recl_genero || 'M').toUpperCase() === 'F' ? 'F' : 'M';
  dados.RECL_NACIONALIDADE = caso.recl_nacionalidade || (_genNac === 'F' ? 'brasileira' : 'brasileiro');
  dados.RECL_ESTADO_CIVIL = caso.recl_estado_civil || '[ESTADO CIVIL]';
  dados.RECL_FUNCAO = caso.funcao || attrs.funcao || '[FUNÇÃO]';
  dados.RECL_RG = caso.recl_rg || '[RG]';
  dados.RECL_CPF = caso.recl_cpf || '[CPF]';
  dados.RECL_PIS = caso.recl_pis || '[PIS]';
  dados.RECL_CTPS = caso.recl_ctps || '[CTPS]';
  dados.RECL_SERIE = caso.recl_serie || '[SÉRIE]';
  dados.RECL_NASCIMENTO = dataExtenso(caso.recl_nascimento) || '[DATA DE NASCIMENTO]';
  dados.RECL_FILIACAO = caso.recl_filiacao || '[FILIAÇÃO]';
  dados.RECL_ENDERECO = caso.recl_endereco || '[ENDEREÇO DO RECLAMANTE]';
  dados.RECL_EMAIL = caso.recl_email || '';

  // 5) Reclamadas
  // Nome da reclamada vem da ENTREVISTA (fonte primária); o CNPJ oficial só
  // confirma endereço e número. Nunca substituir o nome informado pelo cliente
  // por uma razão social retornada pela Receita (pode ser entidade diversa).
  dados.RECLAMADA1_RAZAO = caso.recl1_nome || (r1 && r1.razao_social) || '[RAZÃO SOCIAL 1ª RECLAMADA]';
  dados.RECLAMADA1_CNPJ = (r1 && r1.cnpj) || caso.recl1_cnpj || '[CNPJ - confirmar]';
  // Endereço corrigido à mão em "Preencher dados" vence o da Receita.
  dados.RECLAMADA1_ENDERECO = (caso.recl1_endereco_manual && caso.recl1_logradouro)
    || (r1 && r1.endereco) || caso.recl1_logradouro || '[ENDEREÇO - confirmar]';
  dados.RECLAMADA2_RAZAO = caso.recl2_nome || (r2 && r2.razao_social) || '';
  dados.RECLAMADA2_CNPJ = (r2 && r2.cnpj) || caso.recl2_cnpj || '';
  dados.RECLAMADA2_ENDERECO = caso.recl2_logradouro || (r2 && r2.endereco) || '';
  // 3ª RECLAMADA. O mapeamento do webhook já gravava recl3_nome/cnpj/logradouro
  // (mapearWebhook.js), mas aqui não havia token nenhum e o modelo não tinha
  // parágrafo: a parte era lida do payload e descartada em silêncio — o caso do
  // José Carlos entrou com três reclamadas e a peça saiu com duas.
  const r3 = receita(caso.recl3_cnpj);
  dados.RECLAMADA3_RAZAO = caso.recl3_nome || (r3 && r3.razao_social) || '';
  dados.RECLAMADA3_CNPJ = (r3 && r3.cnpj) || caso.recl3_cnpj || '';
  dados.RECLAMADA3_ENDERECO = caso.recl3_logradouro || (r3 && r3.endereco) || '';
  // 4ª RECLAMADA — mesma situação da 3ª: o formulário passou a enviar uma quarta
  // tomadora (RECL4_*) e sem estes tokens a parte não chegava ao documento.
  const r4 = receita(caso.recl4_cnpj);
  dados.RECLAMADA4_RAZAO = caso.recl4_nome || (r4 && r4.razao_social) || '';
  dados.RECLAMADA4_CNPJ = (r4 && r4.cnpj) || caso.recl4_cnpj || '';
  dados.RECLAMADA4_ENDERECO = caso.recl4_logradouro || (r4 && r4.endereco) || '';
  // Tempo laborado em cada reclamada (campo novo do formulário) — delimita o
  // período de responsabilidade de cada tomadora na qualificação.
  for (const n of [1, 2, 3, 4]) {
    dados[`RECLAMADA${n}_TEMPO_LABORADO`] = caso[`recl${n}_tempo_laborado`] || '';
  }

  // 6) Contrato / rescisão
  const tipo = caso.tipo_dispensa || attrs.tipo_dispensa || 'sem_justa_causa';
  dados.DATA_ADMISSAO = dataExtenso(caso.data_admissao) || '[DATA DE ADMISSÃO]';
  dados.DATA_RESCISAO = dataExtenso(caso.data_rescisao) || '[DATA DE RESCISÃO]';
  dados.SALARIO = caso.salario != null ? brlComExtenso(caso.salario) : '[SALÁRIO]';
  dados.RECL_GENERO = (caso.recl_genero || 'M').toUpperCase() === 'F' ? 'F' : 'M';
  dados.MODO_RESCISAO = MODO_RESCISAO[tipo] || 'sem justa causa';
  dados.MOTIVO_SAIDA_RESUMIDO = MOTIVO_SAIDA[tipo] || 'foi dispensado sem justa causa';

  // 7) Textos livres do caso concreto (parser)
  // A seção DO DANO MORAL é sempre presente no template (sem condicional),
  // então a narrativa deve sempre ter conteúdo — nunca o placeholder em
  // colchetes (que entra em loop circular com o mapeamento de brackets).
  dados.DANO_MORAL_FATO_ESPECIFICO = narrativaDanoMoral(caso);

  // 8) Jornada
  dados.JORNADA_HORARIOS = horarioComProrrogacao(caso.jornada_horario, caso.prorrogacao_jornada) || '[HORÁRIOS]';
  dados.ESCALA = caso.escala || '[ESCALA]';
  // Texto dos minutos antes/depois da jornada para quem trabalhava armado
  // (conferência de armamento, munição, colete) — mapearWebhook.trabalha_armado.
  dados.trabalha_armado = Boolean(caso.trabalha_armado);
  // Um horário por posto (mapearWebhook → caso.postos_jornada). Sem postos com
  // horário, sai uma linha só, igual ao modelo antigo.
  {
    const periodoTxt = (p) => {
      const D = '(\\d{2}\\/\\d{2}\\/\\d{4}|\\d{2}\\/\\d{4}|\\d{2}\\/\\d{2}\\/\\d{2}|\\d{2}\\/\\d{2})(?!\\d)';
      const m = new RegExp(`${D}\\s*(?:-|–|—|a|à|até)\\s*${D}`, 'i').exec(p || '');
      return m ? `de ${m[1]} a ${m[2]}` : '';
    };
    const postos = (Array.isArray(caso.postos_jornada) ? caso.postos_jornada : []).filter((p) => p && p.horario);
    if (postos.length) {
      dados.JORNADAS_POSTOS = postos.map((p) => {
        const per = periodoTxt(p.periodo);
        const quem = `no posto da ${p.ordinal} reclamada`;
        return {
          JORNADA_PREFIXO: per ? `${per.charAt(0).toUpperCase()}${per.slice(1)}, ${quem}: ` : `${quem.charAt(0).toUpperCase()}${quem.slice(1)}: `,
          JORNADA_HORARIO_POSTO: horarioComProrrogacao(p.horario, caso.prorrogacao_jornada),
          JORNADA_ESCALA_POSTO: p.escala || dados.ESCALA,
        };
      });
      if (caso.jornada_horario) {
        dados.JORNADAS_POSTOS.push({
          JORNADA_PREFIXO: 'Nos demais períodos do contrato, a serviço da 1ª reclamada: ',
          JORNADA_HORARIO_POSTO: dados.JORNADA_HORARIOS,
          JORNADA_ESCALA_POSTO: dados.ESCALA,
        });
      }
    } else {
      dados.JORNADAS_POSTOS = [{ JORNADA_PREFIXO: '', JORNADA_HORARIO_POSTO: dados.JORNADA_HORARIOS, JORNADA_ESCALA_POSTO: dados.ESCALA }];
    }
  }
  // O formulário do MARCOS chegou com INTERVALO_USUFRUIDO e INTERVALO_GOZADO
  // VAZIOS (a entrevistadora só marcou "intervalo suprimido"), então o token
  // saía em branco na peça. Sem duração declarada, entra a redação padrão do
  // intervalo parcial — o pedido do art. 71 já é integral de qualquer forma.
  dados.INTERVALO_USUFRUIDO = caso.intervalo_usufruido
    || (caso.intervalo_gozado === false ? 'período inferior a 1 (uma) hora' : '');

  // INTERVALO: a frase do capítulo da jornada era fixa no modelo ("com a
  // concessão parcial do intervalo ... de aproximadamente {{INTERVALO_USUFRUIDO}}").
  // Quando a entrevista responde NÃO à supressão, o token ficava vazio e a peça
  // saía com "de aproximadamente ." — e, pior, afirmando concessão PARCIAL de um
  // intervalo que foi regularmente gozado. Agora a frase inteira é montada aqui,
  // conforme os três estados possíveis, e o modelo recebe {{INTERVALO_FRASE}}.
  const ivSuprimido = caso.intervalo_gozado === false || !!caso.intervalo_usufruido || !!caso.tem_intervalo_suprimido;
  const ivRegular = caso.intervalo_gozado === true && !caso.intervalo_usufruido;
  const ivTxt = caso.intervalo_usufruido;
  // A resposta da entrevista é texto livre ("40 Minutos.", "TODO O PERÍODO",
  // "A disposição da empresa."). Antes ia colada na frase e saía "uma vez que
  // tODO O PERÍODO" (caso Jonatas). Agora é classificada em três casos e a
  // peça usa redação própria; só a duração ("40 minutos") é aproveitada.
  const ivLimpo = String(ivTxt || '').trim().replace(/[.;,\s]+$/, '');
  const ivSemIntervalo = !!ivLimpo && /todo|integral|disposi[cç][aã]o|nenhum|n[aã]o\s+(usufru|goz|tinha|havia|fazia|tirava)|sem\s+intervalo|n[aã]o\s+tem/i.test(ivLimpo);
  const ivEhDuracao = !!ivLimpo && !ivSemIntervalo && /\d|minut|hora|meia/i.test(ivLimpo);
  const ivDuracao = ivEhDuracao ? ivLimpo.toLowerCase().replace(/(\d)\s*h\b/g, '$1 hora').replace(/\bmin\b/g, 'minutos') : '';
  dados.INTERVALO_FRASE = ivRegular
    ? 'com a regular concessão do intervalo para refeição e descanso de 1 (uma) hora'
    : ivSuprimido
      ? (ivSemIntervalo
        ? 'sem a concessão do intervalo para refeição e descanso, permanecendo à disposição da reclamada durante todo o período'
        : ivEhDuracao
          ? `com a concessão parcial do intervalo para refeição e descanso, de aproximadamente ${ivDuracao}`
          : 'com a concessão parcial do intervalo para refeição e descanso')
      : 'com o intervalo para refeição e descanso a ser apurado';
  // Capítulo do art. 71: o modelo afirmava "no máximo entre 10 (dez) a 15
  // (quinze) minutos" para todo mundo, contradizendo a entrevista.
  dados.INTERVALO_ART71 = ivSemIntervalo
    ? 'permanecendo à disposição da reclamada durante todo o período destinado ao repouso e à alimentação'
    : ivEhDuracao
      ? `usufruindo, no máximo, cerca de ${ivDuracao}`
      : 'usufruindo apenas parte dele';
  // Acende o capítulo do art. 71, que no modelo era incondicional e afirmava
  // "jamais usufruiu do intervalo" mesmo quando a entrevista dizia o contrário.
  dados.tem_intervalo_suprimido = flag(ivSuprimido);
  dados.PRORROGACAO_JORNADA = caso.prorrogacao_jornada || '';
  // Texto declarado na entrevista ("5 a 6 vezes por mês") tem preferência sobre
  // a média numérica: imprimir a média gerava "em média de 5.5 vezes por mês"
  // no documento, apontado como incorreto na revisão. A média só serve ao
  // cálculo (mathUtils); a peça repete o intervalo tal como declarado.
  dados.FOLGAS_LABORADAS_MES = caso.ft_qtd_texto
    || caso.folgas_laboradas_mes
    || (caso.ft_qtd_media != null ? String(caso.ft_qtd_media).replace('.', ',') : '');

  // 9) Teses (dados de apoio)
  dados.ACUMULO_ATIVIDADES = caso.acumulo_atividades || caso.acumulo_funcao || '';
  // Desvio: se a flag acendeu mas o parser não descreveu as atividades, evita o
  // placeholder vazio (que gera "funções de VIGILANTE, , não recebeu" no template).
  dados.DESVIO_ATIVIDADES = caso.desvio_atividades || (caso.tem_desvio ? 'atividades diversas da função contratada' : '');
  dados.SALARIOS_ABERTO = caso.salarios_aberto || '';
  dados.ASSIDUIDADE_PROMETIDO = valorOuTexto(caso.assiduidade_prometido);
  dados.ASSIDUIDADE_PAGO = valorOuTexto(caso.assiduidade_pago);
  dados.ASSIDUIDADE_DIFERENCA = valorOuTexto(caso.assiduidade_diferenca);
  // O Fav Sales só manda "Doença ou acidente de trabalho? Sim/Não", sem dizer
  // qual. Desde 13/11/2026 o capítulo sai sempre que há doença (não só na
  // coação), então sem descrição fica a marca para o advogado completar, em vez
  // de "acometido de , doença ocupacional" (a IA não inventa a doença).
  dados.DOENCA_DESCRICAO = descricaoNaFrase(caso.doenca_descricao)
    || (caso.tem_doenca ? '[A PREENCHER: qual doença ou lesão e como se relaciona ao trabalho]' : '');
  // O valor pago "por fora" É o valor da FT quitada em PIX/dinheiro. A regra
  // existia só no mapeamento do WEBHOOK; a mesma peça gerada pela tela de
  // entrevista (parser/extração) continuava saindo com
  // "[A PREENCHER: VALOR_POR_FORA]" — dois caminhos de geração com resultados
  // diferentes para o mesmo caso. Aqui, na camada que preenche o template,
  // vale para os dois.
  dados.VALOR_POR_FORA = valorOuTexto(caso.valor_por_fora || (caso.tem_integracao_por_fora ? caso.val_ft : null));
  dados.VALOR_AUX_ALIMENTACAO = valorOuTexto(caso.valor_aux_alimentacao);

  // 10) CCT
  dados.CCT_ANO = caso.cct_ano || '';
  dados.CCT_CLAUSULAS = caso.cct_clausulas || '';
  // Cláusula da multa convencional: se não extraída, string vazia — o bloco
  // BLOCO_MULTAS_CONVENCIONAIS (fallback ou IA) já trata a ausência do número
  // no texto, evitando [A PREENCHER: CCT_CLAUSULA_MULTA] no documento final.
  dados.CCT_CLAUSULA_MULTA = caso.cct_clausula_multa || '';

  // 11) Verbas rescisórias — períodos. Antes só vinham do caso (que nunca os
  // traz pelo webhook) e ficavam em branco; o modelo, por isso, mantinha fixos
  // os períodos do caso de origem ("2025/2026 – 11/12", "de 2025 – 12/12"), que
  // a revisora marcou como incorretos. Agora são deduzidos das datas.
  dados.PERIODO_FERIAS_PROP = caso.periodo_ferias_prop || periodoAquisitivo(caso);
  dados.PERIODO_13 = caso.periodo_13 || (/^(\d{4})/.exec(caso.data_rescisao || '') ? `de ${/^(\d{4})/.exec(caso.data_rescisao)[1]}` : '');
  dados.PERIODO_FERIAS_VENCIDAS = caso.periodo_ferias_vencidas || dados.PERIODO_FERIAS_VENCIDAS_CALC || '';

  // 12) Data da peça
  dados.DATA_PECA = `São Paulo, ${hojeExtenso()}`;

  // 13) FLAGS — seções condicionais
  const temTomadora = flag(caso.recl2_nome || r2 || attrs.tem_tomadora);
  const escalaTxt = `${caso.escala || ''} ${caso.jornada_horario || ''}`;
  const ehVigilante = /vigilante/i.test(caso.funcao || attrs.funcao || '');
  // Números/cláusulas da CCT de vigilância de SP (60%, cl. 12ª/33ª/41ª/64ª,
  // multa 3%, Grupo B, cl. 3ª) só para vigilante de SP (26/11/2026). Fora de
  // SP: padrão legal ou "[A PREENCHER]", e o advogado completa com a CCT do
  // estado. Periculosidade continua por ehVigilante (é legal, não da CCT).
  // Reexportação de peça antiga: o cálculo gravado (analise_json.calculos) foi
  // feito com as regras de SP. Se ele usou o adicional de 60%, o texto segue o
  // cálculo — senão a peça diria 50% sobre valores calculados a 60% e
  // perderia o capítulo dos 10 minutos com o valor ainda somado à causa.
  // O item 'Adicional convencional de horas extras' só existe em cálculo NOVO de
  // vigilante fora de SP — aí os 60% podem ser da CCT do estado, não de SP.
  const itemAdicionalEstado = (calculos || []).find((c) => c?.item === 'Adicional convencional de horas extras');
  const calculoGravadoSP = !itemAdicionalEstado && (calculos || []).some((c) => /^(Horas extras|Intervalo intrajornada)/.test(String(c?.item || ''))
    && /\+ 60%/.test(String(c?.memoria || '')));
  const vigilanciaSP = ehVigilante && (regrasVigilanciaSP(caso, attrs) || calculoGravadoSP);
  // Vigilante FORA de SP (decisão 26/11/2026): as teses do vigilante de SP
  // entram (10 minutos, adicional convencional, desvio, gratificação, multa),
  // com percentuais e cláusulas SÓ da CCT do estado (gravados pelo cálculo).
  // O que a CCT do estado não trouxer: "a apurar" / sem número de cláusula.
  const vigilanciaForaSP = ehVigilante && !vigilanciaSP && categoriaCct(caso, attrs) === 'vigilancia';
  const adicEstado = itemAdicionalEstado?.adicional_cct || null;
  const pctTxt = (p) => {
    const n = Math.round(p * 100);
    const ext = { 50: 'cinquenta', 55: 'cinquenta e cinco', 60: 'sessenta', 65: 'sessenta e cinco', 70: 'setenta', 75: 'setenta e cinco', 80: 'oitenta', 90: 'noventa', 100: 'cem' }[n];
    return ext ? `${n}% (${ext} por cento)` : `${n}%`;
  };
  // Percentuais que divergem por categoria (confirmado com peça real da
  // especialista, CCT Vigilância 2026): Vigilante usa 60% convencional
  // (cláusula 12ª) tanto nas HE quanto no intervalo do art. 71; demais
  // categorias (SIEMACO/SINDEEPRES) usam 50% do art. 71, §4º, da CLT. Multa
  // convencional: Vigilante 3% sobre o salário normativo; demais, 20% por
  // cláusula descumprida.
  // Pedido subsidiário da 12x36 (redação do usuário, 17/11/2026): "adicional
  // convencional de 60 por cento conforme cláusula da CCT" — 60% é o da CCT de
  // vigilância. Demais categorias: percentual ainda não definido pelo escritório.
  // Só é pendência quando a peça usa o texto (escala 12x36): fora disso o selo
  // "Peça com pendências" contava um campo que nem aparece (William, 19/11/2026).
  dados.PERC_HE_CONV_SUBSID = vigilanciaSP
    ? '60 por cento'
    : adicEstado
      ? `${Math.round(adicEstado.pct * 100)} por cento`
      : (/12\s*x\s*36/i.test(String(caso.escala || '')) ? '[A PREENCHER: percentual do adicional convencional de horas extras da CCT]' : '');
  dados.PERC_ART71 = vigilanciaSP
    ? '60% (sessenta por cento), conforme a cláusula 12ª da Convenção Coletiva da Categoria'
    : adicEstado
      ? `${pctTxt(adicEstado.pct)}, conforme a ${adicEstado.clausula || 'cláusula de horas extras'} da Convenção Coletiva da Categoria`
      : '50% (cinquenta por cento), conforme o artigo 71, §4º, da CLT';
  // Capítulo dos 10 minutos e linha do desvio no rol: em SP, as cláusulas 33ª e
  // 64ª (texto que estava fixo no modelo até a v46); fora de SP, a cláusula da
  // CCT do estado gravada pelo cálculo, ou nenhuma.
  const itDez = (calculos || []).find((c) => c?.item === '10 minutos de descanso (CCT do estado)');
  // Título do capítulo dos 10 minutos: "(CLÁUSULA 33ª)" só quando a cláusula
  // citada é a 33ª (SP); fora de SP o título sai sem número (modelo v51).
  dados.DEZ_MIN_TITULO_CL = (vigilanciaSP || !vigilanciaForaSP) ? ' (CLÁUSULA 33ª)' : '';
  dados.DEZ_MIN_FUNDAMENTO = (vigilanciaSP || !vigilanciaForaSP)
    ? 'o inciso I da Cláusula 33ª da Convenção Coletiva da Categoria'
    : itDez?.clausula
      ? `a ${itDez.clausula} da Convenção Coletiva da Categoria`
      : 'a Convenção Coletiva da Categoria';
  {
    const itDesvio = (calculos || []).find((c) => /^Desvio de função/.test(String(c?.item || '')));
    const pctDesvio = /\((\d{1,3})%\)/.exec(String(itDesvio?.item || ''))?.[1];
    const clDesvio = /\((cláusula [^)]+)\)\s*$/.exec(String(itDesvio?.memoria || ''))?.[1];
    dados.DESVIO_DESC = (vigilanciaSP || !vigilanciaForaSP)
      ? 'multa de 50%/mês, cláusula 64ª'
      : pctDesvio
        ? `multa de ${pctDesvio}%/mês${clDesvio ? `, ${clDesvio}` : ''}`
        : 'multa convencional prevista na CCT';
  }
  // Multa convencional POR CONVENÇÃO (conferido nas CCTs em 12/11/2026). Antes
  // era só vigilante × demais, e todos os não vigilantes saíam com "20% por
  // cláusula" sobre o SALÁRIO: errado no SIEMACO (a base é o salário MÍNIMO,
  // cl. 66ª/67ª) e no SINDEEPRES (2% sobre o montante devido, cl. 85ª).
  // Fora de SP categoriaEntidadeCct devolve null (a base curada é só de SP):
  // a multa sai pelo "percentual previsto na Convenção" e o valor, a apurar.
  const categoriaMulta = vigilanciaSP ? 'vigilante' : (ehVigilante ? null : categoriaEntidadeCct(caso, attrs));
  dados.PERC_MULTA_CONV = {
    vigilante: '3% (três por cento) sobre o salário normativo da categoria',
    porteiro_siemaco: '20% (vinte por cento) do salário mínimo federal vigente, por cláusula descumprida',
    porteiro_sindeepres: '2% (dois por cento) sobre o montante devido em razão do descumprimento da Convenção',
  }[categoriaMulta] || 'percentual previsto na Convenção Coletiva da categoria';
  // SINDEEPRES: o escritório NÃO pede a multa convencional (decisão do
  // jurídico, 13/11/2026 — item 8-A). Apaga o capítulo e a linha do rol.
  // Flag NEGATIVA no modelo ({{^sem_multas_conv}}): sem o dado, o capítulo sai.
  dados.sem_multas_conv = categoriaMulta === 'porteiro_sindeepres';
  dados.tem_multas_conv = !dados.sem_multas_conv;
  dados.tem_tomadora = temTomadora;
  // Tomadora da Administração Pública: o capítulo da Súmula 331 sai na versão
  // do inciso V (Temas 246 e 1118 do STF, Lei 14.133/2021); privada, inciso IV.
  dados.tomadora_publica = temTomadora && (
    caso.tomadora_publica === true
    || tomadoraEhPublica({ nome: dados.RECLAMADA2_RAZAO || caso.recl2_nome, receita: r2 })
  );
  // Acende o parágrafo da 3ª reclamada na qualificação.
  dados.tem_reclamada3 = flag(dados.RECLAMADA3_RAZAO);
  dados.tem_reclamada4 = flag(dados.RECLAMADA4_RAZAO);
  // Tomadoras (2ª a 4ª reclamadas) no capítulo da Súmula 331 e no rol: antes o
  // texto fixo dizia só "2ª reclamada" mesmo com 3ª/4ª no polo (Vânia, 17/11/2026).
  {
    const ords = ['2ª'];
    if (dados.tem_reclamada3) ords.push('3ª');
    if (dados.tem_reclamada4) ords.push('4ª');
    const lista = ords.length === 1 ? ords[0] : `${ords.slice(0, -1).join(', ')} e ${ords[ords.length - 1]}`;
    const plural = ords.length > 1;
    dados.TOMADORAS = plural ? `${lista} reclamadas` : '2ª reclamada';
    dados.A_TOMADORAS = plural ? `as ${lista} reclamadas` : 'a 2ª reclamada';
    dados.DA_TOMADORAS = plural ? `das ${lista} reclamadas` : 'da 2ª reclamada';
    dados.A_TOMADORA_SERVICO = plural ? 'às tomadoras de serviço' : 'à tomadora de serviço';
  }
  // Descontos indevidos (campo novo): acende o capítulo/pedido de restituição.
  dados.desconto_indevido = flag(caso.tem_desconto_indevido);
  dados.DESCONTO_DESCRICAO = caso.desconto_descricao || '';
  dados.sem_justa_causa = tipo === 'sem_justa_causa';
  // Saldo de salário e multas dos arts. 467/477 entram no rol sempre que foram
  // CALCULADOS (e, portanto, somados no valor da causa). Antes dependiam de
  // sem_justa_causa: na reversão da Thais (17/11/2026) R$ 8.788,87 entravam na
  // alçada sem pedido correspondente no rol.
  const temCalc = (nome) => (calculos || []).some((c) => c?.item === nome && c.valor != null && Number(c.valor) > 0);
  dados.pede_saldo_salario = temCalc('Saldo de salário');
  dados.pede_multa_467 = temCalc('Multa do art. 467 da CLT');
  dados.pede_multa_477 = temCalc('Multa do art. 477 da CLT');
  // A periculosidade sobre HE inclui as FTs quando houver (mathUtils): o título,
  // o capítulo e o rol passam a dizer "e folgas trabalhadas" (Vânia, 17/11/2026).
  dados.peric_inclui_ft = (calculos || []).some((c) => c?.item === 'Adicional de periculosidade sobre as horas extras'
    && /folgas trabalhadas/i.test(String(c.memoria || '')));
  dados.rescisao_indireta = tipo === 'rescisao_indireta';
  dados.coacao_demissao = tipo === 'nulidade_pedido_demissao';
  dados.reversao_justa_causa = tipo === 'reversao_justa_causa';
  // Parágrafo fático do capítulo de reversão: só para modelos até o v49. Desde
  // o v50 (27/11/2026) o parágrafo é fixo ("sequer sabe o motivo... ônus da
  // reclamada") e a IA não escreve mais os fatos da justa causa.
  if (dados.reversao_justa_causa) {
    dados.BLOCO_REVERSAO_FATOS = 'No caso dos autos, a reclamada não apontou, de forma concreta e circunstanciada, o fato que teria ensejado a penalidade, nem demonstrou a prática de qualquer falta grave pelo reclamante, que jamais sofreu advertência ou suspensão durante a contratualidade. A reclamada saltou diretamente para a sanção extrema, sem qualquer apuração dos fatos e sem oportunizar ao reclamante o exercício de defesa, em nítida tentativa de se eximir do pagamento das verbas rescisórias devidas na dispensa imotivada.';
  }
  dados.tem_capitulo_rescisao = ['rescisao_indireta', 'nulidade_pedido_demissao', 'reversao_justa_causa'].includes(tipo);
  dados.aviso_reversao = tipo === 'rescisao_indireta' || tipo === 'reversao_justa_causa';
  dados.aviso_normal = tipo === 'sem_justa_causa' || tipo === 'nulidade_pedido_demissao';
  // Acúmulo só ativa com atividades PRÓPRIAS descritas; se coincide com o desvio
  // (mesmos fatos de Prevenção de Perdas), fica só desvio — evita bis in idem.
  const mesmoFatoDesvio =
    caso.tem_desvio && caso.acumulo_atividades && caso.desvio_atividades &&
    String(caso.acumulo_atividades).toLowerCase() === String(caso.desvio_atividades).toLowerCase();
  dados.acumulo_funcao = flag(caso.tem_acumulo && caso.acumulo_atividades && !mesmoFatoDesvio);
  dados.desvio_funcao = flag(caso.tem_desvio);
  dados.gratificacao_funcao = flag(caso.tem_gratificacao);
  // Gratificação do monitoramento eletrônico/CFTV (Grupo B, 5%) tem capítulo e
  // rótulo próprios; a do vigilante-condutor (cl. 3ª, 10%) segue como antes.
  dados.gratificacao_monitor = dados.gratificacao_funcao && caso.gratificacao_tipo === 'monitor_eletronico';
  const itGrat = (calculos || []).find((c) => /^Gratificação de função \(\d/.test(String(c?.item || '')));
  const pctGrat = /\((\d{1,3})%\)/.exec(String(itGrat?.item || ''))?.[1];
  const clGrat = /\((cláusula [^)]+)\)\s*$/.exec(String(itGrat?.memoria || ''))?.[1];
  dados.GRATIFICACAO_DESC = !casoEmSP(caso)
    ? (pctGrat ? `${pctGrat}%${clGrat ? `, ${clGrat}` : ''}` : 'conforme a Convenção Coletiva da categoria')
    : dados.gratificacao_monitor
      ? '5%, Vigilante/Monitor de Segurança Eletrônica — Grupo B da CCT'
      : '10%, cláusula 3ª';
  dados.escala_12x36 = /12\s*x\s*36/i.test(escalaTxt);
  dados.escala_4x2 = /\b(4\s*x\s*2|6\s*x\s*2)\b/i.test(escalaTxt);
  dados.adicional_noturno = flag(caso.tem_adic_noturno) || jornadaCruzaNoturno(caso.jornada_horario || caso.escala || '');
  dados.integracao_por_fora = flag(caso.tem_integracao_por_fora);
  // Vigilância: 10 min (cláusula 33ª) e periculosidade nas HE são padrão da categoria.
  dados.periculosidade = flag(caso.tem_periculosidade) || ehVigilante;
  dados.dez_minutos_cct = flag(caso.tem_dez_min_cct) || vigilanciaSP || vigilanciaForaSP;
  dados.salarios_em_aberto = flag(caso.tem_salarios_aberto);
  dados.assiduidade = flag(caso.tem_assiduidade);
  // Os capítulos de VT e auxílio-alimentação do modelo são "NAS FOLGAS
  // TRABALHADAS": sem folgas, saíam com {{FOLGAS_LABORADAS_MES}} vazio.
  const temFolgas = flag(caso.tem_ft || caso.val_ft || caso.ft_qtd_media);
  dados.vale_transporte = flag(caso.tem_vale_transporte) && temFolgas;
  dados.auxilio_alimentacao = flag(caso.tem_auxilio_alimentacao) && temFolgas;
  // Doença (art. 20) x acidente típico (art. 19) e prazo da estabilidade
  // (27/11/2026, caso Augusto): ver base44/shared/infortunio.js.
  const infortunio = avaliarInfortunio(caso);
  const ehAcidente = flag(caso.tem_doenca) && infortunio.tipo === 'acidente';
  dados.doenca_ocupacional = flag(caso.tem_doenca) && !ehAcidente;
  dados.acidente_trabalho = ehAcidente;
  // Atividade de risco (Tema 932 do STF): vigilância e carro-forte.
  const atividadeRisco = ehVigilante || ['vigilancia', 'carro_forte'].includes(categoriaCct(caso, attrs));
  dados.acidente_risco = ehAcidente && atividadeRisco;
  dados.acidente_culpa = ehAcidente && !atividadeRisco;
  dados.INFORTUNIO_REF = ehAcidente ? 'do acidente de trabalho acima descrito' : 'da doença ocupacional acima descrita';
  dados.INFORTUNIO_PELO = ehAcidente ? 'pelo acidente de trabalho' : 'pela doença ocupacional';
  dados.estabilidade_doenca = flag(caso.tem_estabilidade || caso.tem_doenca) && infortunio.estabilidade !== false;
  dados.pensao_vitalicia = flag(caso.tem_pensao);
  dados.insalubridade = flag(caso.tem_insalubridade);
  // Ficha com "Folgas trabalhadas: Não" (tem_ft === false) prevalece sobre um
  // val_ft perdido nos campos técnicos (módulo de folgas, item 5).
  dados.folgas_trabalhadas = caso.tem_ft === false ? false : flag(caso.tem_ft || caso.val_ft || caso.ft_qtd_media);
  // No vínculo as férias vencidas saem do cálculo (todos os períodos sem registro).
  dados.tem_ferias_vencidas = flag(caso.tem_ferias_vencidas || (caso.vinculo && dados.VALOR_FERIAS_VENCIDAS));

  // Fallback dos pedidos: tese ligada mas valor não calculado. Era "a apurar em
  // liquidação"; desde a ADI 6.002 (regra FAV 27/11/2026) todo pedido econômico
  // leva valor em R$, então sai a marca para o advogado preencher (a conferência
  // final do download avisa).
  const APURAR = '[A PREENCHER: valor do pedido]';
  // Folgas/feriados: mesma abertura das demais verbas do rol, para o pedido ser
  // conferível (era "R$ 79.288,00 + R$ 13.214,67", dois números sem rubrica).
  // ATENÇÃO: aqui o reflexo é SÓ o DSR e a 1/6, critério atual do cálculo,
  // enquanto as outras verbas por hora levam a matriz de 34,75% — na peça da
  // especialista as folgas levam a matriz inteira. Discriminado, o critério
  // usado fica à vista em vez de sair embutido num número solto.
  const itFt = (calculos || []).find((c) => CALC_CAMPO[c.item] === 'VALOR_FT');
  const vFt = Number(itFt && itFt.valor) || 0;
  if (vFt > 0 && dados.VALOR_FT_REFLEXOS_TEXTO) {
    // Matriz inteira, no mesmo formato das demais verbas do rol.
    dados.FT_100 = `valor principal estimado de ${formatBRL(vFt)}, ${dados.VALOR_FT_REFLEXOS_TEXTO}`;
  } else if (dados.VALOR_FT || dados.VALOR_DSR) {
    dados.FT_100 = `valor estimado de ${[dados.VALOR_FT, dados.VALOR_DSR].filter(Boolean).join(' + ')}`;
  } else {
    dados.FT_100 = APURAR;
  }
  for (const [fl, cp] of [
    ['acumulo_funcao', 'VALOR_ACUMULO'], ['gratificacao_funcao', 'VALOR_GRATIFICACAO'],
    ['desvio_funcao', 'VALOR_DESVIO'], ['assiduidade', 'VALOR_ASSIDUIDADE'],
    ['integracao_por_fora', 'VALOR_INTEGRACAO'], ['auxilio_alimentacao', 'VALOR_AUX_ALIM_TOTAL'],
    ['vale_transporte', 'VALOR_VT_TOTAL'],
  ]) {
    if (dados[fl] && !dados[cp]) dados[cp] = APURAR;
  }
  // 10 minutos sem valor (vigilante fora de SP sem a cláusula na CCT do
  // estado): a linha do rol com "valor principal estimado de" some, e o modelo
  // (v47+) imprime "a apurar em liquidação" por esta flag.
  dados.DEZ_MINUTOS_APURAR = flag(dados.dez_minutos_cct && !dados.VALOR_DEZ_MINUTOS);

  // Fallback do capítulo de enquadramento (desvio): se a IA não redigir
  // (redigirIA false ou falha), o marcador {{BLOCO_ENQUADRAMENTO}} do
  // template ainda recebe um texto rico determinístico (não fica vazio).
  // Quando a IA roda com sucesso, geracao.js sobrescreve pelo capítulo
  // sob medida da especialista de IA.
  if (dados.desvio_funcao) {
    const atv = caso.desvio_atividades || 'atividades diversas da função contratada';
    const clausulaDesvio = caso.cct_clausula_multa ? `cláusula ${caso.cct_clausula_multa}` : 'cláusula de desvio de função';
    dados.BLOCO_ENQUADRAMENTO =
      `Não obstante contratado para exercer a função de ${(caso.funcao || '[FUNÇÃO]').toUpperCase()}, o reclamante era compelido, por determinação da 1ª reclamada${dados.tem_tomadora ? ' e no interesse da 2ª reclamada' : ''}, a exercer, de forma habitual, ${atv}, funções de maior complexidade e responsabilidade que extrapolam as tarefas típicas da função contratada, em flagrante desvio funcional, vedado pela ${clausulaDesvio} da Convenção Coletiva de Trabalho da Categoria. ` +
      `Portanto, requer a condenação da reclamada ao pagamento da multa convencional ${vigilanciaSP ? 'de 50% (cinquenta por cento) do piso salarial da categoria' : (/^multa de \d/.test(dados.DESVIO_DESC) ? `de ${/\d{1,3}%/.exec(dados.DESVIO_DESC)[0]} do piso salarial da categoria` : 'prevista na Convenção Coletiva da categoria')} por mês laborado, durante todo o período contratual, com reflexos em DSR, aviso prévio, férias acrescidas de 1/3, 13º salários e FGTS + 40%.`;
  }

  // Fallback da seção "DAS MULTAS CONVENCIONAIS": abertura coerente quando a
  // IA não redigir (ou está desativada). Substitui a frase fixa do template
  // (que dependia de {{CCT_CLAUSULA_MULTA}} em branco) por um parágrafo
  // completo; a IA sobrescreve quando ativa (redacaoTeses).
  {
    const anoCct = caso.cct_ano || '';
    const clMulta = caso.cct_clausula_multa ? ` (cláusula ${caso.cct_clausula_multa})` : '';
    dados.BLOCO_MULTAS_CONVENCIONAIS =
      `O reclamante requer a aplicação da multa convencional prevista na Convenção Coletiva de Trabalho da categoria${anoCct ? ` – ${anoCct} e as anteriores` : ''}${clMulta}, por descumprimento, pela reclamada, das obrigações convencionais a seguir elencadas, nos termos da cláusula de penalidade da referida convenção:`;
  }

  // Fallback da seção "DA JORNADA DE TRABALHO": narrativa fática coerente
  // quando a IA não redigir o BLOCO_JORNADA (desativada ou retorno vazio).
  // Constrói o parágrafo a partir dos campos do caso (jornada_horario,
  // escala, prorrogacao_jornada) — SEM a tag crua {{PRORROGACAO_JORNADA}},
  // que aparecia no template quando o parser não extraía o campo. A IA
  // sobrescreve via BLOCO_JORNADA (geracao.js) quando ativa.
  {
    const hor = caso.jornada_horario || '[HORÁRIOS]';
    const esc = caso.escala || (dados.escala_12x36 ? '12x36' : dados.escala_4x2 ? '4x2' : '[ESCALA]');
    const prorrog = caso.prorrogacao_jornada ? `, prorrogando a jornada em ${caso.prorrogacao_jornada}` : '';
    // O campo pode ser DURAÇÃO ("15 minutos") ou CONDIÇÃO ("sempre à disposição
    // com rádio HT ligado") — a preposição muda, senão sai "de sempre à
    // disposição...".
    const iv = caso.intervalo_usufruido;
    const ivDuracao = iv && /\d|minut|hora|meia/i.test(iv);
    const intervaloTxt = iv
      ? (ivDuracao
        ? `concessão parcial do intervalo para refeição e descanso de ${iv}`
        : `concessão parcial do intervalo para refeição e descanso, uma vez que ${iv.charAt(0).toLowerCase()}${iv.slice(1)}`)
      : 'concessão parcial do intervalo intrajornada';
    dados.BLOCO_JORNADA =
      `Para elucidação dos direitos aqui pleiteados, o reclamante laborou no seguinte horário: ${hor}, dependendo das necessidades dos serviços${prorrog}, sob pena de advertência, ou até mesmo justa causa, em escala ${esc}, com a ${intervaloTxt}. ` +
      `Cumpre ressaltar que o obreiro pode ter feito outras escalas e horários que serão devidamente apreciados em audiência inaugural e, posteriormente, em sede de réplica.`;
  }

  // ESPINHA DA RESCISÃO: NÃO HÁ MAIS FALLBACK — e é de propósito.
  //
  // Aqui existia um parágrafo determinístico montado para rescisão indireta,
  // coação e reversão de justa causa. Só que o modelo .docx JÁ tem o texto do
  // escritório para cada uma dessas modalidades, em ramos condicionais dentro de
  // "DO CONTRATO DE TRABALHO":
  //
  //   {{#sem_justa_causa}} … {{#rescisao_indireta}} …
  //   {{#reversao_justa_causa}} … {{#coacao_demissao}} (3 parágrafos)
  //
  // Resultado: nas três modalidades o capítulo saía com os mesmos fatos duas
  // vezes — este bloco e, logo abaixo, o ramo do modelo. Visto na peça de
  // 13/08 (Porteiro, coação): "admitido … em 11 de setembro de 2024 … coagido e
  // ameaçado a pedir demissão em 19 de fevereiro de 2025" apareceu no parágrafo
  // sem numeração (este bloco) e de novo no item 1 (ramo do modelo).
  //
  // O texto do modelo é o melhor dos dois: o da coação cita o art. 171, II, do
  // Código Civil e enumera os títulos rescisórios, que este parágrafo não trazia.
  // A tag {{BLOCO_ESPINHA_RESCISAO}} continua no modelo e simplesmente não
  // renderiza — disponível caso o escritório queira voltar a usá-la.

  // Fallback do DANO MORAL: narrativa concreta determinística (mesma do
  // DANO_MORAL_FATO_ESPECIFICO). A IA sobrescreve via BLOCO_DANO_MORAL.
  // Usa a MESMA condição do cálculo do valor (temDanoMoralConcreto) — antes
  // só checava caso.tem_dano_moral, deixando o parágrafo vazio em casos onde
  // o VALOR já tinha sido calculado (ex.: por desvio de função).
  if (!dados.BLOCO_DANO_MORAL && temDanoMoralConcreto(caso)) {
    dados.BLOCO_DANO_MORAL = dados.DANO_MORAL_FATO_ESPECIFICO || narrativaDanoMoral(caso);
  }
  // VÍNCULO (modelo v52): flags, identificação da PJ, saída projetada e os
  // parágrafos de fato da IA. Antes do dano moral, que usa dados.vinculo.
  aplicarVinculo(dados, caso, blocos?.BLOCO_VINCULO || '');

  // Lista do v49: só aproveita o bloco da IA (itens "- "); a narrativa acima
  // (prosa, modelos antigos) não vira lista e cai na reserva determinística.
  {
    const bloco = blocos?.BLOCO_DANO_MORAL || '';
    const salvo = dados.BLOCO_DANO_MORAL;
    dados.BLOCO_DANO_MORAL = bloco;
    aplicarDanoMoral(dados, caso);
    dados.BLOCO_DANO_MORAL = bloco || salvo;
  }

  // Fallback da INSALUBRIDADE: narrativa determinística do ambiente insalubre.
  // A IA sobrescreve via BLOCO_INSALUBRIDADE quando ativa.
  if (!dados.BLOCO_INSALUBRIDADE && dados.insalubridade) {
    dados.BLOCO_INSALUBRIDADE = caso.insalubridade_descricao ||
      'O reclamante laborava em ambiente insalubre, sem a observância das normas de saúde, segurança e higiene do trabalho, e sem o fornecimento de equipamentos de proteção individual adequados, configurando violação aos arts. 189 e 192 da CLT.';
  }

  // Fallback da SÚMULA 331 (responsabilidade subsidiária): parágrafo padrão.
  // A IA sobrescreve via BLOCO_SUMULA_331 quando ativa.
  if (!dados.BLOCO_SUMULA_331 && dados.tem_tomadora) {
    // Tempo laborado de cada tomadora, como veio do formulário: "todo o
    // período", datas ("01/09/2025 - 26/03/2026") ou duração ("7 meses").
    const periodoTomadora = (n) => {
      const t = String(caso[`recl${n}_tempo_laborado`] || '').trim();
      if (!t) return '';
      if (/todo/i.test(t)) return 'durante todo o período contratual';
      const datas = t.match(/\d{2}\/\d{2}\/\d{4}/g);
      if (datas && datas.length >= 2) return `no período de ${datas[0]} a ${datas[1]}`;
      return `pelo período de ${t}`;
    };
    const p2 = periodoTomadora(2);
    const extras = [3, 4]
      .filter((n) => dados[`RECLAMADA${n}_RAZAO`])
      .map((n) => ` Da mesma forma, a ${n}ª reclamada, tomadora dos serviços${periodoTomadora(n) ? ` ${periodoTomadora(n)}` : ''}, responde subsidiariamente pelos créditos referentes ao período em que se beneficiou do labor do reclamante.`)
      .join('');
    dados.BLOCO_SUMULA_331 =
      `A 2ª reclamada, na qualidade de tomadora dos serviços${p2 ? ` ${p2}` : ''}, responde subsidiariamente pelas obrigações trabalhistas contraídas pela 1ª reclamada em relação ao reclamante, com fundamento na Súmula 331 do Tribunal Superior do Trabalho e nos artigos 4º e 5º do Decreto-Lei nº 200/1967, eis que o obreiro desempenhava suas atividades integrado à atividade-fim da tomadora, exercendo funções essenciais e permanentes, o que atrai a responsabilidade subsidiária da contratante pelos créditos deferidos nesta ação.${extras}`;
  }

  // Fallback do rol de MULTAS CONVENCIONAIS: lista individualizada por caso
  // (substitui a antiga lista fixa do template, sempre igual em toda peça).
  // A IA sobrescreve via `pedidos_multas` (redacaoTeses.js) quando ativa,
  // citando o número real da cláusula da CCT; este fallback determinístico
  // só roda quando a redação por IA está desligada ou falha — nunca deixa o
  // laço {{#pedidos_multas}} vazio.
  // RESCISÃO INDIRETA — lista das faltas graves do empregador (capítulo "DA
  // RESCISÃO INDIRETA/ DA FALTA GRAVE DO EMPREGADOR" do modelo). A IA escreve a
  // lista a partir da entrevista (blocos.faltas_rescisao); sem IA, sai esta
  // lista determinística, só com o que a entrevista marcou. Antes a peça pedia
  // a rescisão indireta sem capítulo que a fundamentasse (regressão PED-1).
  if (Array.isArray(blocos?.faltas_rescisao) && blocos.faltas_rescisao.length) {
    dados.faltas_rescisao = blocos.faltas_rescisao;
  } else if (dados.rescisao_indireta) {
    const f = [];
    if (dados.tem_intervalo_suprimido) f.push('A reclamada não concedeu o intervalo intrajornada de 1 (uma) hora assegurado pelo artigo 71 da CLT;');
    if (caso.jornada_extrapola || caso.prorrogacao_jornada) f.push('A reclamada não remunerou corretamente as horas extraordinárias prestadas;');
    if (cruzaNoturnoTxt(caso.jornada_horario)) f.push('A reclamada não pagou corretamente o adicional noturno e a hora noturna reduzida, em afronta ao artigo 73 da CLT;');
    if (dados.folgas_trabalhadas) f.push('A reclamada exigiu o labor em dias de folga sem a correta remuneração;');
    if (dados.integracao_por_fora) f.push('A reclamada pagou parcela salarial à margem da folha de pagamento, sem registro, sem reflexos e sem os respectivos recolhimentos;');
    if (dados.desvio_funcao || dados.acumulo_funcao) f.push(`A reclamada exigiu do reclamante atribuições estranhas ao cargo de ${caso.funcao || 'contratação'}, sem qualquer contraprestação;`);
    if (dados.dez_minutos_cct) f.push('A reclamada não forneceu assento para o descanso de 10 (dez) minutos a cada hora trabalhada, previsto na norma coletiva;');
    if (temDanoMoralConcreto(caso)) f.push('Incorre em dano moral em virtude das condições citadas.');
    if (!f.length) f.push('A reclamada não cumpriu as obrigações do contrato de trabalho, conforme narrado nesta inicial.');
    dados.faltas_rescisao = f;
  }

  // A lista que a peça imprime é a da IA (blocos.pedidos_multas), mesclada
  // DEPOIS desta função. Sem recebê-la aqui, o rol multiplicava pela lista
  // determinística: o capítulo listava 10 infrações e o pedido cobrava 7
  // (caso Jonatas, 13/11/2026). Quem tem os blocos passa-os em `blocos`.
  if (Array.isArray(blocos?.pedidos_multas) && blocos.pedidos_multas.length) {
    // Sem tese de desvio (ex.: vigilante em CFTV vira gratificação de função),
    // a multa da cl. 64ª por "desvio de função" que a IA tenha listado sai
    // (Vânia, 17/11/2026).
    dados.pedidos_multas = dados.desvio_funcao
      ? blocos.pedidos_multas
      : blocos.pedidos_multas.filter((s) => !/desvio\s+de\s+fun|cl[áa]usula\s+64/i.test(String(s)));
  }
  if (!dados.pedidos_multas) {
    const clMulta = caso.cct_clausula_multa ? `, cláusula ${caso.cct_clausula_multa}` : '';
    const itensMulta = [];
    if (caso.jornada_horario || dados.escala_12x36 || dados.escala_4x2) {
      itensMulta.push('Não remunera corretamente as horas extraordinárias, com o adicional convencional previsto na CCT;');
    }
    if (dados.folgas_trabalhadas) {
      // Módulo de folgas: proibido "não remunera corretamente" (na variante A
      // nada foi pago) — a redação neutra vale para todas as variantes.
      itensMulta.push('Não remunera em dobro as folgas e feriados trabalhados;');
    }
    if (dados.periculosidade) {
      itensMulta.push('Não integra o adicional de periculosidade em suas horas extras;');
    }
    if (dados.dez_minutos_cct) {
      itensMulta.push(`Não concessão dos 10 (dez) minutos de descanso a cada hora trabalhada${clMulta};`);
    }
    if (dados.vale_transporte) itensMulta.push('Não concede o vale-transporte nas folgas trabalhadas;');
    if (dados.auxilio_alimentacao) itensMulta.push('Não concede o auxílio-alimentação nas folgas trabalhadas;');
    if (dados.desvio_funcao || dados.acumulo_funcao) {
      itensMulta.push(`Não remunera corretamente o desvio/acúmulo de função${clMulta};`);
    }
    // Intervalo, FGTS, DSR e dano moral: itens fixos do escritório, no fim
    // (multasPadrao.js — a mesma regra aplicada à lista da IA).
    dados.pedidos_multas = finalizarItensMulta(itensMulta, { ehVigilante: vigilanciaSP });
  }

  // No rol, a linha das multas convencionais saía "a apurar em liquidação", sem
  // valor — parte do "pedidos incompletos" apontado pela especialista. O
  // critério é o da própria CCT (percentual por cláusula descumprida) e a
  // quantidade é a da lista que a peça imprime no capítulo, em pedidos_multas:
  // nada é estimado por fora, e a conta fica no próprio pedido para auditoria.
  // Vigilância: 3% × salário por cláusula. SIEMACO: 20% × salário mínimo vigente
  // na rescisão, por cláusula. SINDEEPRES (2% do montante devido) e categoria
  // sem CCT: não há base por cláusula — fica a apurar e fora do valor da causa.
  const regraMulta = {
    vigilante: { pct: 0.03, base: Number(caso.salario) || 0, rotuloBase: 'do salário' },
    porteiro_siemaco: { pct: 0.20, base: salarioMinimoEm(caso.data_rescisao), rotuloBase: 'do salário mínimo' },
  }[categoriaMulta] || null;
  const pctMultaConv = regraMulta?.pct || 0;
  const baseMultaConv = regraMulta?.base || 0;
  const qtdMultas = Array.isArray(dados.pedidos_multas) ? dados.pedidos_multas.length : 0;
  if (dados.tem_multas_conv && regraMulta && qtdMultas > 0 && baseMultaConv > 0) {
    const totalMultas = round2(qtdMultas * pctMultaConv * baseMultaConv);
    const plural = qtdMultas > 1 ? 's' : '';
    dados.VALOR_MULTAS_CONV = `valor estimado de ${formatBRL(totalMultas)} (${qtdMultas} cláusula${plural} descumprida${plural} × ${(pctMultaConv * 100).toFixed(0)}% ${regraMulta.rotuloBase}, ${formatBRL(baseMultaConv)})`;
    // A verba passa a ter valor: entra na alçada, senão o rol pede um valor que
    // o fecho da peça não cobra (a mesma incoerência do caso do Jonathan).
    somaCausa += totalMultas;
    dados.VALOR_CAUSA_TOTAL = brlComExtenso(round2(somaCausa));
  } else {
    dados.VALOR_MULTAS_CONV = '[A PREENCHER: valor das multas convencionais]';
  }

  // ESTABILIDADE ACIDENTÁRIA (ADI 6.002, decisão do Luis 27/11/2026): pedido
  // líquido (L), 12 salários + 13º (1 salário) + férias + 1/3 + FGTS 8% sobre
  // salários e 13º. Calculado aqui (e não no mathUtils) porque a decisão de
  // pedir a estabilidade (prazo de 12 meses) é tomada neste arquivo.
  if (dados.estabilidade_doenca) {
    const s = Number(caso.salario) || 0;
    if (s > 0) {
      const v = round2(s * 12 + s + s * (4 / 3) + 0.08 * s * 13);
      dados.VALOR_ESTABILIDADE = `${formatBRL(v)} (12 salários de ${formatBRL(s)}, 13º salário, férias + 1/3 e FGTS do período)`;
      somaCausa += v;
      dados.VALOR_CAUSA_TOTAL = brlComExtenso(round2(somaCausa));
    } else {
      dados.VALOR_ESTABILIDADE = '[A PREENCHER: valor da indenização da estabilidade]';
    }
  }

  // RITO pelo valor da causa (decisão do jurídico, 13/11/2026): até 40 salários
  // mínimos, sumaríssimo; acima, ordinário. Com ente público no polo passivo o
  // sumaríssimo é vedado (art. 852-A, parágrafo único, da CLT) → ordinário.
  // Sem valor calculado, mantém a escolha manual (attrs.rito).
  if (somaCausa > 0) {
    const limiteSumarissimo = 40 * salarioMinimoEm(new Date());
    dados.RITO = somaCausa <= limiteSumarissimo && !dados.tomadora_publica ? 'sumaríssimo' : 'ordinário';
  }

  // REDE FINAL do travessão: o relato da entrevista e campos como
  // DESVIO_ATIVIDADES entram na peça literalmente, sem passar pelo
  // sanitizador da IA. Limpar aqui pega todos os tokens de uma vez.
  // O reflexo em DSR é discriminado DENTRO de cada verba por hora. Quando
  // existe qualquer uma delas, o item genérico "DSR e reflexos, a apurar em
  // liquidação" do rol pede a mesma coisa duas vezes — é o pedido repetido
  // apontado na revisão. Este flag desliga o genérico nesse caso.
  dados.tem_verba_por_hora = flag(
    dados.VALOR_HE_PRORROGACAO || dados.VALOR_HE_12X36 || dados.VALOR_ART71 || dados.VALOR_NOTURNO ||
    dados.VALOR_DEZ_MINUTOS || dados.VALOR_PERICULOSIDADE_HE || dados.FT_100
  );

  // FOLGAS TRABALHADAS (módulo v1, modelo v53): parágrafos da variante, conta
  // com o fator 2 explícito, reflexos com DSR amarrado à descaracterização.
  Object.assign(dados, dadosFolgas(caso, (calculos || []).find((c) => c.item === 'Folgas trabalhadas (100%)'), dados));
  dados.FRASE_FOLGA_4X2 = fraseFolga4x2(dados);
  dados.FRASE_4X2_INVALIDA = fraseInvalida4x2(dados);
  // Os tópicos de VT e auxílio-alimentação NAS FOLGAS narram labor em folga:
  // sem folgas na ficha, proibido afirmar (módulo de folgas, item 5).
  if (!dados.folgas_trabalhadas) {
    dados.vale_transporte = false;
    dados.auxilio_alimentacao = false;
  }

  // ADI 6.002: remissão dos pedidos estimados e tópico "DO VALOR DOS PEDIDOS".
  dados.REMISSAO_E = REMISSAO_E;
  // Pendências do rol entram por token (colchete literal no modelo saia "[[...]]").
  dados.VALOR_A_PREENCHER = '[A PREENCHER: valor do pedido]';
  dados.VALOR_PENSAO = '[A PREENCHER: valor da pensão]';
  {
    const est = modulosEstimativa(dados, calculos);
    dados.modulos_estimativa = est.modulos;
    dados.DOCUMENTOS_EXIBICAO = est.documentos;
  }

  limparTravessoesDosDados(dados);
  return dados;
}
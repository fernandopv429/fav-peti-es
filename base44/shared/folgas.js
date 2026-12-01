// MÓDULO DE FOLGAS, DOMINGOS E FERIADOS TRABALHADOS (v1 do escritório,
// 30/11/2026; implantado em 01/12/2026). Pedido do Luis: toda peça com FTs leva
// o tópico "DAS FOLGAS TRABALHADAS, ADICIONAL DE 100%", entre os 10 minutos de
// descanso e as diferenças da periculosidade.
//
// Quatro variantes, pela resposta "o que recebia pelo dia de folga trabalhado"
// (Fav Sales, item 5): A nada pago; B pago simples na folha (só a diferença do
// adicional); C pago por fora (dobro pela via regular, abatimento em
// liquidação + integração no tópico próprio); D só feriados. Sem a resposta
// (entrevistas antigas): N, redação neutra ("não remunerava em dobro") e conta
// do dia em dobro, com aviso ao advogado.
// Proibições: afirmar folga quando a ficha diz "Não"; "não remunerava
// corretamente" na variante A; lista genérica de feriados; tratar valor
// recebido como quitação; DSR sem amarração à descaracterização da 12x36.

const vazio = (v) => v == null || String(v).trim() === '' || /^[-–—.]+$/.test(String(v).trim());

export function varianteFolgas(d = {}) {
  const f = d.FOLGAS || {};
  const r = String(f.ft_o_que_recebia || '').toLowerCase();
  if (/^nada/.test(r)) return 'A';
  if (/folha/.test(r)) return 'B';
  if (/por fora|pix|dinheiro/.test(r)) return 'C';
  if (/feriado/.test(r)) return 'D';
  // Entrevista antiga: tenta pela forma de recebimento escrita à mão.
  const forma = String(f.ft_forma_recebimento || d.ft_pagamento || '').toLowerCase();
  if (/n[aã]o recebe|nada|n[aã]o pag/.test(forma)) return 'A';
  if (/pix|dinheiro|por\s*fora|esp[ée]cie/.test(forma)) return 'C';
  if (/folha|holerite/.test(forma)) return 'B';
  return 'N';
}

/** Grava no caso a variante e os fatos de feriado/domingo do item 5. */
export function mapearFolgas(d = {}, caso = {}) {
  if (!caso.tem_ft) return caso;
  const f = d.FOLGAS || {};
  caso.ft_variante = varianteFolgas(d);
  caso.ft_feriados = /^sim/i.test(String(f.ft_feriados || ''));
  caso.ft_feriados_quais = String(f.ft_feriados_quais || '').trim();
  caso.ft_feriado_compensado = /^sim/i.test(String(f.ft_feriado_compensado || ''));
  caso.ft_domingos = /^sim/i.test(String(f.ft_domingos || ''));
  caso.ft_fatos = f;
  return caso;
}

const br = (n, casas = 2) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
const brl = (n) => `R$ ${br(n)}`;
const qtd = (n) => (Number.isInteger(Number(n)) ? String(n) : br(n));

/**
 * Tokens e flags do tópico (modelo v53). `item` é o cálculo "Folgas
 * trabalhadas (100%)" (mathUtils, com .ft); `d` são os dados do template.
 */
export function dadosFolgas(caso = {}, item = null, d = {}) {
  if (!d.folgas_trabalhadas) return {};
  const v = caso.ft_variante || 'N';
  const ft = item?.ft || null;
  const out = {
    ft_variante_b: v === 'B',
    ft_variante_c: v === 'C',
    // Fundamento central (art. 4º e 457): trabalho sem contraprestação alguma.
    // Só na variante A: na B a hora simples foi paga; na C houve pagamento por
    // fora; sem a resposta (N) não se pode afirmar que nada foi pago.
    ft_sem_contraprestacao: v === 'A',
    ft_domingo_feriado: !!(caso.ft_domingos || (caso.ft_feriados && !caso.ft_feriado_compensado)),
    // Súmula 444: só feriado, só 12x36, e sempre junto da CCT e do fundamento
    // do dia excedente (item 31 do módulo).
    ft_sumula_444: !!(caso.ft_feriados && !caso.ft_feriado_compensado && d.escala_12x36),
    FT_FERIADOS: caso.ft_feriados_quais || 'os feriados indicados pelo reclamante',
    FT_CLAUSULA_CCT: ft?.clausula || '',
  };
  const media = d.FOLGAS_LABORADAS_MES || (ft ? qtd(ft.mes) : '');
  const total = ft ? qtd(ft.total) : '[A PREENCHER: total de folgas]';
  const meses = ft ? ft.meses : '[A PREENCHER: meses]';
  const jornada = d.escala_12x36 ? 'em plantões de igual duração' : 'em jornadas de igual duração';
  const abertura = `Durante o pacto laboral, o reclamante laborou em suas folgas, em média, ${media} vezes por mês, ${jornada}, o que totaliza ${total} folgas trabalhadas ao longo dos ${meses} meses do contrato.`;
  out.FT_PAR_FATOS = {
    A: `${abertura} Contudo, a reclamada não remunerava tais dias, deixando de pagar não apenas o adicional de 100%, mas qualquer valor pelos dias assim trabalhados.`,
    B: `${abertura} Contudo, a reclamada pagava pela folha apenas a hora simples desses dias, sem o adicional de 100%.`,
    C: `${abertura} Contudo, a reclamada não pagava esses dias pela via regular: o que entregava ao reclamante, em dinheiro ou por PIX, à margem dos recibos, não constava da folha de pagamento e não tem efeito liberatório.`,
    D: `Durante o pacto laboral, o reclamante laborou em ${out.FT_FERIADOS}, sem folga compensatória e sem o pagamento em dobro.`,
    N: `${abertura} Contudo, a reclamada não remunerava esses dias em dobro.`,
  }[v];
  // Frase usada nos tópicos de VT/auxílio nas folgas (proibido "não
  // remunerava corretamente" na variante A).
  out.FT_REMUN_FRASE = {
    A: 'essas que não eram remuneradas', B: 'essas que eram remuneradas sem o adicional de 100%',
    C: 'essas que não eram remuneradas pela via regular', D: 'essas que não eram remuneradas em dobro', N: 'essas que não eram remuneradas em dobro',
  }[v];
  if (ft) {
    out.FT_PAR_CALCULO = v === 'B'
      ? `O valor devido por folga trabalhada corresponde ao adicional de 100% sobre ${ft.horas} (${ft.horas === 12 ? 'doze' : ft.horas}) horas, já que a hora simples foi paga pela folha, apurada pelo divisor 220. Sendo a hora normal de ${brl(ft.horaNormal)}, cada folga trabalhada alcança ${brl(ft.porFolga)} de diferença, o que, multiplicado pelas ${total} folgas do período, perfaz o valor principal de ${d.VALOR_FT || brl(ft.porFolga * ft.total)}, sem prejuízo da dedução do que vier a ser comprovadamente pago sob o mesmo título.`
      : `O dia de folga trabalhado é devido em dobro, correspondendo a ${ft.horas} (${ft.horas === 12 ? 'doze' : ft.horas}) horas remuneradas pelo dobro do valor da hora normal, isto é, a hora acrescida do adicional de 100%, apurada pelo divisor 220. Sendo a hora normal de ${brl(ft.horaNormal)} e a hora em dobro de ${brl(ft.horaDobro)}, cada folga trabalhada alcança ${brl(ft.porFolga)}, o que, multiplicado pelas ${total} folgas do período, perfaz o valor principal de ${d.VALOR_FT || brl(ft.porFolga * ft.total)}.`;
  } else {
    out.FT_PAR_CALCULO = '[A PREENCHER: conta das folgas trabalhadas — falta salário ou quantidade]';
  }
  // Aviso prévio só quando ele é pedido na peça (dispensa sem justa causa,
  // rescisão indireta, reversão).
  const aviso = d.VALOR_AVISO_PREVIO ? ' aviso prévio indenizado,' : '';
  const dsr = d.escala_12x36
    ? ' e, acolhido o pedido de descaracterização da escala 12x36 formulado em tópico próprio, com o consequente afastamento do parágrafo único do artigo 59-A da Consolidação das Leis do Trabalho, também em descansos semanais remunerados'
    : ' e em descansos semanais remunerados';
  out.FT_PAR_REFLEXOS = `Postula-se, assim, o pagamento ${v === 'B' ? 'da diferença do adicional de 100% devida' : 'integral do valor bruto devido'} por folga trabalhada, com os reflexos em 13º salário, férias acrescidas de um terço,${aviso} Fundo de Garantia do Tempo de Serviço acrescido da multa de 40%${dsr}. A hora excedente das ${ft?.horas || 12} (${(ft?.horas || 12) === 12 ? 'doze' : ft?.horas}) horas em cada folga trabalhada corresponde ao intervalo não fruído, já postulado em tópico próprio, conforme valores discriminados no rol de pedidos.`;
  out.FT_PAR_464 = 'Consigna-se, por fim, que o pagamento não se presume, competindo à empregadora a prova documental da quitação, mediante recibo assinado pelo empregado, na forma do artigo 464 da Consolidação das Leis do Trabalho, ficando desde já requerida a exibição das escalas de serviço, dos registros de convocação e dos recibos de pagamento de todo o período contratual, e remetida à liquidação de sentença a dedução do que vier a ser comprovadamente pago sob o mesmo título.'
    + (v === 'C' ? ' Os valores entregues à margem da folha serão deduzidos do principal das folgas e constituem, ao mesmo tempo, a base da integração postulada no tópico próprio, sem duplicidade.' : '');
  // Descaracterização: dias trabalhados no mês (15 plantões + média de folgas).
  const mediaNum = ft?.mes || Number(String(caso.ft_qtd_media || '').replace(',', '.')) || 0;
  out.FT_DIAS_MES = mediaNum ? `${qtd(Math.round((15 + mediaNum) * 10) / 10)} dias mensais` : 'mais de 15 dias mensais';
  return out;
}

/** Fecho do tópico 4x2: só menciona folga quando a ficha confirma folgas. */
export function fraseInvalida4x2(d = {}) {
  return d.folgas_trabalhadas
    ? 'a prestação habitual de horas extras e o labor nos dias destinados à folga invalidam integralmente a compensação'
    : 'a prestação habitual de horas extras invalida integralmente a compensação';
}

/** Alertas ao advogado (seções 9 e 10 do módulo). */
export function avisosFolgas(caso = {}, calculos = [], { escala12x36 = false } = {}) {
  if (!caso.tem_ft) return [];
  const out = [];
  const it = calculos.find((c) => c.item === 'Folgas trabalhadas (100%)');
  const v = caso.ft_variante || 'N';
  const nomes = { A: 'A (nada pago)', B: 'B (pago simples na folha — pede só a diferença)', C: 'C (pago por fora — dobro pela via regular, com dedução e integração)', D: 'D (só feriados)', N: 'não informada (entrevista sem a resposta "o que recebia pelo dia") — redação neutra e dia em dobro; confirme com o cliente' };
  out.push(`Folgas trabalhadas: variante ${nomes[v]}.`);
  if (it?.ft?.valor180 && escala12x36) {
    out.push(`Folgas trabalhadas: a peça usa o divisor 220 (${it.valor != null ? `R$ ${br(it.valor)}` : ''}). Com o divisor 180 da 12x36 o principal seria R$ ${br(it.ft.valor180)}. Só use o 180 com sua autorização e jurisprudência verificada.`);
  }
  if (!it?.ft?.clausula) out.push('Folgas trabalhadas: nenhuma cláusula de adicional de 100% para folga foi lida na CCT do caso; o parágrafo da norma coletiva NÃO entrou. Se a convenção tiver a cláusula, inclua com o número conferido.');
  if (caso.ft_feriados && !caso.ft_feriado_compensado && escala12x36) out.push('Folgas trabalhadas: a Súmula 444 do TST entrou para os feriados (junto com o fundamento do dia excedente). Pendência: conferir a jurisprudência atual do TST sobre a Súmula 444 em contratos pós-reforma (art. 59-A, p.ú., da CLT).');
  if (escala12x36) out.push('Folgas trabalhadas + descaracterização da 12x36: risco de alegação de bis in idem. A peça diz que são títulos autônomos (horas extras = excesso de jornada; dobra = supressão do descanso). Decida se prefere pedir um como principal e o outro como sucessivo.');
  const mediaNum = it?.ft?.mes || 0;
  if (mediaNum > 6) out.push(`Folgas trabalhadas: média de ${qtd(mediaNum)} folgas por mês (acima de 6). Reforça a descaracterização, mas aumenta a exigência de prova: confirme o número com o cliente.`);
  if (v === 'D' && !caso.ft_feriados_quais) out.push('Folgas trabalhadas: variante D sem a lista dos feriados trabalhados — preencha quais.');
  return out;
}

/** Frase do tópico 4x2 sobre folga — só quando a ficha confirma folgas. */
export function fraseFolga4x2(d = {}) {
  return d.folgas_trabalhadas ? ' e o comparecimento em dias destinados à folga' : '';
}

export { vazio as _vazioFolgas };

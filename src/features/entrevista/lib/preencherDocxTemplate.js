import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import { formatarPadraoFav } from './formatacaoFav';

// ============================================================
// Concordância de gênero (quando a reclamante é mulher)
// Passe CURADO e conservador: só troca termos que inequivocamente
// se referem à reclamante. NÃO mexe em "autor" (aparece em citações
// doutrinárias). Melhor-esforço — a revisão humana continua obrigatória.
// ============================================================
const GENERO_FEM = [
  // Frases do texto fixo do modelo (a partir do v23 o modelo é todo no
  // masculino; estas regras o levam ao feminino). Vêm ANTES das genéricas:
  // "foi prejudicado" precisa virar "foi prejudicada", não "prejudicado(a)".
  [/\bdiretamente ligado\b/g, 'diretamente ligada'],
  [/\bfoi prejudicado\b/g, 'foi prejudicada'],
  [/\bfoi obrigado\b/g, 'foi obrigada'],
  [/\bera obrigado\b/g, 'era obrigada'],
  [/\brendê-lo\b/g, 'rendê-la'],
  [/\bestava exposto\b/g, 'estava exposta'],
  // Início de frase (maiúscula): "O reclamante foi admitida" saía nas peças femininas.
  [/\bO reclamante\b/g, 'A reclamante'],
  [/\bAo reclamante\b/g, 'À reclamante'],
  [/\bDo reclamante\b/g, 'Da reclamante'],
  [/\bPelo reclamante\b/g, 'Pela reclamante'],
  [/\bO obreiro\b/g, 'A obreira'],
  [/\bo reclamante\b/g, 'a reclamante'],
  // Particípio logo após "reclamante foi" (texto da IA): "a reclamante foi
  // acusado/chamado/sumariamente desligado" saía na peça da Thais Dutra Rosa.
  [/(\breclamante\s+foi\s+(?:[a-zà-ÿ]+mente\s+)?)([a-zà-ÿ]+?)(ad|id)o\b/g, '$1$2$3a'],
  [/\bdo reclamante\b/g, 'da reclamante'],
  [/\bao reclamante\b/g, 'à reclamante'],
  [/\bpelo reclamante\b/g, 'pela reclamante'],
  [/\bo obreiro\b/g, 'a obreira'],
  [/\bdo obreiro\b/g, 'da obreira'],
  [/\bao obreiro\b/g, 'à obreira'],
  [/\bobreiro\b/g, 'obreira'],
  [/\bportador\b/g, 'portadora'],
  // "Dr. Fernando Andrade Vieira, inscrito na OAB" é o advogado, não a autora.
  [/\binscrito\b(?! na OAB)/g, 'inscrita'],
  [/\bnascido\b/g, 'nascida'],
  [/\bfilho de\b/g, 'filha de'],
  [/\bresidente e domiciliado\b/g, 'residente e domiciliada'],
  [/\bdomiciliado\b/g, 'domiciliada'],
  [/\badmitido\b/g, 'admitida'],
  // "ao empregado dispensado por justa causa" (texto genérico) não é a autora.
  // Só quando o verbo aponta para a autora ("sendo/foi/ser dispensado").
  // Antes trocava qualquer "dispensado": "o tratamento indigno dispensado à
  // reclamante" e "tendo a reclamada dispensado o reclamante" saíam errados.
  [/(\b(?:sendo|foi|ser|sido|é|era|fora|seja)\s+(?:[a-zà-ÿ]+mente\s+)?)dispensado\b/g, '$1dispensada'],
  [/\bcoagido\b/g, 'coagida'],
  [/\bameaçado\b/g, 'ameaçada'],
  [/\bcompelido\b/g, 'compelida'],
  [/\bsubmetido\b/g, 'submetida'],
  [/\bcontratado\b/g, 'contratada'],
  [/\bprejudicado\b/g, 'prejudicada'],
  [/\bregistrado\b/g, 'registrada'],
  [/\bbrasileiro\b/g, 'brasileira'],
  [/\bcasado\b/g, 'casada'],
  [/\bsolteiro\b/g, 'solteira'],
  [/\bdivorciado\b/g, 'divorciada'],
  [/\bviúvo\b/g, 'viúva'],
  [/\bseparado\b/g, 'separada'],
];

function aplicarGenero(zip) {
  const alvo = 'word/document.xml';
  const file = zip.file(alvo);
  if (!file) return;
  let xml = file.asText();
  for (const [re, sub] of GENERO_FEM) xml = xml.replace(re, sub);
  zip.file(alvo, xml);
}

// Concordância de gênero MASCULINA: o template-mestre veio com adjetivos no
// feminino (copiados de um modelo de reclamante mulher). Quando o reclamante é
// homem, masculiniza SÓ os termos que se referem inequivocamente ao autor/
// obreiro (frase a frase, seguro — nunca toca em "reclamada", que é a empresa).
const FRASES_MASC = [
  // Qualificação (template-mestre veio no feminino — masculiniza o reclamante)
  ['brasileira,', 'brasileiro,'],
  ['casada,', 'casado,'],
  ['solteira,', 'solteiro,'],
  ['divorciada,', 'divorciado,'],
  ['viúva,', 'viúvo,'],
  ['separada judicialmente,', 'separado judicialmente,'],
  ['portadora do RG', 'portador do RG'],
  ['portadora do CPF', 'portador do CPF'],
  ['filha de', 'filho de'],
  ['nascida em', 'nascido em'],
  ['residente e domiciliada', 'residente e domiciliado'],
  ['domiciliada na', 'domiciliado na'],
  // CPF (NUNCA CNPJ — "inscrita no CNPJ" refere-se à empresa e NÃO é tocado)
  ['e inscrita no CPF', 'e inscrito no CPF'],
  ['inscrita no CPF', 'inscrito no CPF'],
  // Contrato / rescisão
  ['admitida pela', 'admitido pela'],
  ['admitida em', 'admitido em'],
  ['ter sido contratada pela', 'ter sido contratado pela'],
  ['ter sido contratada', 'ter sido contratado'],
  ['contratada pela', 'contratado pela'],
  ['foi a mesma dispensada', 'foi o mesmo dispensado'],
  ['a mesma dispensada', 'o mesmo dispensado'],
  ['dispensada sem justa causa', 'dispensado sem justa causa'],
  ['dispensada do', 'dispensado do'],
  ['coagida a', 'coagido a'],
  ['ameaçada de', 'ameaçado de'],
  ['compelida a', 'compelido a'],
  ['submetida a', 'submetido a'],
  ['foi prejudicada de forma', 'foi prejudicado de forma'],
  ['foi prejudicada', 'foi prejudicado'],
  ['registrada na', 'registrado na'],
  // Artigo + reclamante/obreiro (a empresa é "reclamada" — nunca tocada)
  ['à reclamante', 'ao reclamante'],
  ['da reclamante', 'do reclamante'],
  ['pela reclamante', 'pelo reclamante'],
  ['a reclamante', 'o reclamante'],
  ['à obreira', 'ao obreiro'],
  ['da obreira', 'do obreiro'],
  ['a obreira', 'o obreiro'],
  ['obreira', 'obreiro'],
  // Dano moral — particípios/adjetivos que a IA redigiu no feminino e se
  // referem inequivocamente ao reclamante (homem). Só roda para M, então o
  // risco de atingir substantivos femininos (humilhação, situação) é baixo.
  ['estava diretamente ligada', 'estava diretamente ligado'],
  ['diretamente ligada', 'diretamente ligado'],
  ['rendê-la', 'rendê-lo'],
  ['humilhada', 'humilhado'],
  ['constrangida', 'constrangido'],
  ['envergonhada', 'envergonhado'],
  ['acuada', 'acuado'],
  ['menosprezada', 'menosprezado'],
];
function aplicarGeneroMasc(zip) {
  const alvo = 'word/document.xml';
  const file = zip.file(alvo);
  if (!file) return;
  let xml = file.asText();
  for (const [a, b] of FRASES_MASC) {
    if (a !== b) xml = substituirFraseTagTolerant(xml, a, b);
  }
  zip.file(alvo, xml);
}

// Escapa texto para uso em regex
function escaparRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Substitui uma frase no XML permitindo tags XML entre as palavras (preserva o resto)
function substituirFraseTagTolerant(xml, frase, destino) {
  const partes = frase.split(/\s+/).map(escaparRegex);
  const pattern = partes.join('\\s*(?:<[^>]+>)*\\s*');
  return xml.replace(new RegExp(pattern, 'gi'), destino);
}

// PERCENTUAL SEMPRE EM NÚMERO (decisão do usuário, 17/11/2026, Vânia): "sessenta
// por cento" → "60%", "60 por cento" → "60%" e "60% (sessenta por cento)" →
// "60%", no texto fixo e no da IA.
const NUM_EXTENSO = {
  um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
  dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17,
  dezoito: 18, dezenove: 19, vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, 'cinqüenta': 50, sessenta: 60,
  setenta: 70, oitenta: 80, noventa: 90, cem: 100,
};
const PAL_NUM = Object.keys(NUM_EXTENSO).sort((a, b) => b.length - a.length).join('|');
const RX_EXTENSO_PCT = new RegExp(`(?<![\\wÀ-ÿ])((?:${PAL_NUM})(?:\\s+e\\s+(?:${PAL_NUM}))*)\\s+por\\s+cento(?![\\wÀ-ÿ])`, 'gi');
export function percentualEmNumero(texto) {
  if (!texto || !/por\s+cento/i.test(texto)) return texto;
  return String(texto)
    // "60% (sessenta por cento)" / "15% (quinze por cento)" → só o número
    .replace(/(\d+(?:,\d+)?\s*%)\s*\(\s*[^()]*?por\s+cento\s*\)/gi, '$1')
    // "60 por cento" → "60%"
    .replace(/(\d+(?:,\d+)?)\s+por\s+cento(?![\wÀ-ÿ])/gi, '$1%')
    // "sessenta por cento" / "vinte e cinco por cento" → "60%" / "25%"
    .replace(RX_EXTENSO_PCT, (m, palavras) => {
      const n = palavras.toLowerCase().split(/\s+e\s+/).reduce((s, w) => s + (NUM_EXTENSO[w.trim()] || 0), 0);
      return n > 0 ? `${n}%` : m;
    });
}

// Correções pós-preenchimento do .docx:
// 1) Duplicação de palavras consecutivas idênticas (artifact do docxtemplater/paragraphLoop)
// 2) Erros recorrentes de redação do template (Súmula 425, grafia de município)
function corrigirTextoFinal(zip) {
  const alvo = 'word/document.xml';
  const file = zip.file(alvo);
  if (!file) return;
  let xml = file.asText();
  // 1) Remove duplicação "palavra palavra" dentro de cada nó de texto <w:t>
  xml = xml.replace(/(<w:t[^>]*>)([^<]*)(<\/w:t>)/g, (m, open, text, close) => {
    // Fronteira de palavra que entende acento: o \b do JS trata "ç" e "ã" como
    // não-letra, então "Reforça a conclusão o princípio" virava "Reforça
    // conclusão princípio" (o "a" final de "Reforça" casava com o artigo).
    // Hífen fora da fronteira: "submetendo-a a plantões" não é palavra
    // repetida (o pronome enclítico "-a" seguido da preposição "a") — a regra
    // apagava o "a" (Thais, 17/11/2026).
    const corrigido = percentualEmNumero(text.replace(/(?<![\wÀ-ÿ-])([\wÀ-ÿ][\wÀ-ÿ-]*)\s+\1(?![\wÀ-ÿ-])/gi, '$1'));
    return open + corrigido + close;
  });
  // "60%" e "(sessenta por cento)" em runs separados viravam "60% (60%)":
  // tira o parênteses repetido mesmo com tags no meio.
  xml = xml.replace(/(\d+(?:,\d+)?%)((?:\s|<[^>]+>)*)\(((?:\s|<[^>]+>)*)\1((?:\s|<[^>]+>)*)\)/g, '$1$2$3$4');
  // 2) Correções de redação (tolerante a tags entre palavras)
  // A troca da Súmula 425 pelo art. 791-A tem de levar a PREPOSIÇÃO junto. O
  // modelo diz "nos termos DA Súmula 425 do Tribunal Superior do Trabalho" e a
  // substituição só do miolo produzia "nos termos da artigo 791-A da CLT" — o erro
  // de concordância que saiu nas TRÊS peças e foi apontado na revisão e na
  // auditoria. As formas com preposição vêm primeiro; a genérica é a rede.
  xml = substituirFraseTagTolerant(xml, 'da Súmula 425 do Tribunal Superior do Trabalho', 'do artigo 791-A da CLT');
  xml = substituirFraseTagTolerant(xml, 'na Súmula 425 do Tribunal Superior do Trabalho', 'no artigo 791-A da CLT');
  xml = substituirFraseTagTolerant(xml, 'da Súmula 425 do C. TST', 'do artigo 791-A da CLT');
  xml = substituirFraseTagTolerant(xml, 'da Súmula 425 do TST', 'do artigo 791-A da CLT');
  xml = substituirFraseTagTolerant(xml, 'Súmula 425 do Tribunal Superior do Trabalho', 'artigo 791-A da CLT');
  xml = substituirFraseTagTolerant(xml, 'Súmula 425 TST', 'artigo 791-A da CLT');
  xml = substituirFraseTagTolerant(xml, 'Itapecerica da Terra', 'Itapecerica da Serra');
  // MOTIVO_SAIDA_RESUMIDO vale "sido dispensado sem justa causa" (feito para
  // "tendo {{MOTIVO}}"), mas o modelo também o usa em "o reclamante {{MOTIVO}}
  // em <data>" — e aí sai "o reclamante sido dispensado", sem o verbo. Saiu
  // assim nas três peças. Corrige a regência sem mexer no token.
  xml = xml.replace(/(<w:t[^>]*>)([^<]*?\b(?:reclamante|obreiro|autor)\s+)sido\b/gi, '$1$2foi ');
  xml = substituirFraseTagTolerant(xml, 'reclamante sido', 'reclamante foi');
  xml = substituirFraseTagTolerant(xml, 'obreiro sido', 'obreiro foi');
  zip.file(alvo, xml);
}

// ============================================================
// PARÁGRAFOS E NUMERAÇÃO DOS CAPÍTULOS ESCRITOS PELA IA
// O modelo do escritório usa numeração automática do Word (w:numPr) — na peça
// do Marcos, 82 dos 304 parágrafos. O texto da IA entra pelo parágrafo que
// hospeda a tag {{BLOCO_*}}, que NÃO tem numeração, e com linebreaks: true o
// texto de vários parágrafos vira <w:br/> DENTRO de um parágrafo só. Daí os
// apontamentos da revisora: "tópico correto, apenas sem numeração" e "sem
// estrutura, fora da sequência da numeração" — e o único parágrafo do documento
// com <w:br/> era justamente o bloco da IA (6 quebras num parágrafo).
// Aqui, depois do render: cada quebra passa a ser um <w:p> de verdade e, quando
// o parágrafo hospedeiro não é numerado, herda o w:pPr do último parágrafo
// numerado do corpo — o texto da IA entra na sequência como qualquer outro.
// ============================================================
const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function quebrarParagrafo(doc, p, pPrModelo) {
  const grupos = [[]];
  for (const filho of Array.from(p.childNodes)) {
    if (filho.nodeType !== 1) continue;
    if (filho.localName === 'pPr') continue;
    if (filho.localName !== 'r') {
      grupos[grupos.length - 1].push(filho.cloneNode(true));
      continue;
    }
    // Um <w:r> pode conter texto e quebras juntos: divide o próprio run,
    // replicando o w:rPr para preservar a formatação de cada pedaço.
    const rPr = filho.getElementsByTagNameNS(NS_W, 'rPr')[0] || null;
    let run = null;
    for (const n of Array.from(filho.childNodes)) {
      if (n.nodeType !== 1 || n.localName === 'rPr') continue;
      if (n.localName === 'br') {
        if (run) { grupos[grupos.length - 1].push(run); run = null; }
        grupos.push([]);
        continue;
      }
      if (!run) {
        run = doc.createElementNS(NS_W, 'w:r');
        if (rPr) run.appendChild(rPr.cloneNode(true));
      }
      run.appendChild(n.cloneNode(true));
    }
    if (run) grupos[grupos.length - 1].push(run);
  }
  // Um grupo pode ter filhos e AINDA ASSIM ser vazio. A IA separa parágrafos
  // com \n\n (preservado de propósito em sanitizarValoresIA), o que virou dois
  // <w:br/> seguidos, e entre eles o render deixa um <w:r><w:t/></w:r> sem
  // texto. Filtrar por `g.length` mantinha esse grupo, que herdava o w:pPr
  // numerado e virava um ITEM EM BRANCO: na peça do Marcos saíram os itens 10,
  // 12, 14 e 16 vazios dentro do dano moral, e o mesmo no desvio e nas multas.
  // Agora o grupo só sobrevive se tiver texto de verdade, ou algum elemento que
  // não seja um run vazio (imagem, campo etc.), para não perder conteúdo.
  const temConteudo = (g) => g.some((n) => {
    if (n.localName !== 'r') return true;
    for (const t of Array.from(n.getElementsByTagNameNS(NS_W, 't'))) {
      if ((t.textContent || '').trim()) return true;
    }
    return n.getElementsByTagNameNS(NS_W, 'drawing').length > 0
      || n.getElementsByTagNameNS(NS_W, 'pict').length > 0;
  });
  const novos = grupos.filter(temConteudo).map((g) => {
    const np = doc.createElementNS(NS_W, 'w:p');
    if (pPrModelo) np.appendChild(pPrModelo.cloneNode(true));
    g.forEach((n) => np.appendChild(n));
    return np;
  });
  if (novos.length < 2) return 0;
  const pai = p.parentNode;
  novos.forEach((np) => pai.insertBefore(np, p));
  pai.removeChild(p);
  return novos.length;
}

// Parágrafo sem texto (linha em branco do modelo, sobra de tag condicional ou
// quebra dupla de bloco da IA) que herdou a numeração automática do corpo sai
// como "10." sozinho na peça. Tira a numeração só desses; os demais ficam.
export function removerNumeracaoDeVazios(zip) {
  const alvo = 'word/document.xml';
  const file = zip.file(alvo);
  if (!file) return 0;
  let n = 0;
  const xml = file.asText().replace(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g, (p) => {
    if (!p.includes('<w:numPr>')) return p;
    if (/<w:(?:drawing|pict|object)\b/.test(p)) return p;
    const texto = (p.match(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('');
    if (texto.trim()) return p;
    n += 1;
    return p.replace(/<w:numPr>[\s\S]*?<\/w:numPr>/, '');
  });
  zip.file(alvo, xml);
  return n;
}

export function dividirParagrafosInjetados(zip) {
  const alvo = 'word/document.xml';
  const file = zip.file(alvo);
  if (!file) return 0;
  const xmlStr = file.asText();
  if (!/<w:br\s*\/>/.test(xmlStr)) return 0;
  try {
    const doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) return 0;
    let pPrNumerado = null;
    let criados = 0;
    for (const p of Array.from(doc.getElementsByTagNameNS(NS_W, 'p'))) {
      const pPr = p.getElementsByTagNameNS(NS_W, 'pPr')[0] || null;
      const numerado = !!(pPr && pPr.getElementsByTagNameNS(NS_W, 'numPr').length);
      if (p.getElementsByTagNameNS(NS_W, 'br').length) {
        criados += quebrarParagrafo(doc, p, numerado ? pPr : (pPrNumerado || pPr));
      }
      if (numerado) pPrNumerado = pPr;
    }
    if (criados) zip.file(alvo, new XMLSerializer().serializeToString(doc));
    return criados;
  } catch (e) {
    // Parse/serialização falhou: mantém o documento exatamente como estava.
    console.warn('Não foi possível dividir os parágrafos da IA:', e?.message || e);
    return 0;
  }
}

// Mapeamento de marcadores [ENTRE COLCHETES] -> campos de dados (mesma tabela do previewTemplate)
const MARCADORES_COLCHETES = {
  'VARA / CIDADE / REGIÃO': 'VARA_CIDADE_REGIAO',
  'NOME DO RECLAMANTE': 'RECL_NOME',
  'ESTADO CIVIL': 'RECL_ESTADO_CIVIL',
  'FUNÇÃO': 'RECL_FUNCAO',
  'RG': 'RECL_RG',
  'CPF': 'RECL_CPF',
  'PIS': 'RECL_PIS',
  'SÉRIE': 'RECL_SERIE',
  'CTPS': 'RECL_CTPS',
  'DATA DE NASCIMENTO': 'RECL_NASCIMENTO',
  'FILIAÇÃO': 'RECL_FILIACAO',
  'ENDEREÇO DO RECLAMANTE': 'RECL_ENDERECO',
  'RAZÃO SOCIAL 1ª RECLAMADA': 'RECLAMADA1_RAZAO',
  'CNPJ - confirmar': 'RECLAMADA1_CNPJ',
  'ENDEREÇO - confirmar': 'RECLAMADA1_ENDERECO',
  'LOCAL DE PRESTAÇÃO': 'LOCAL_PRESTACAO_ENDERECO',
  'DATA DE ADMISSÃO': 'DATA_ADMISSAO',
  'DATA DE RESCISÃO': 'DATA_RESCISAO',
  'SALÁRIO': 'SALARIO',
  'DESCREVER O FATO CONCRETO DO DANO MORAL': 'DANO_MORAL_FATO_ESPECIFICO',
  'HORÁRIOS': 'JORNADA_HORARIOS',
  'ESCALA': 'ESCALA',
};

// Remove tags XML internas para unir texto fragmentado (ex.: [NOME<b>...</b>] -> [NOME])
function unirTextosFragmentados(xml) {
  // Une texto dentro de colchetes que pode estar quebrado por tags <w:r>/<w:t>
  // Estratégia: remove tags XML dentro de padrões [...] mantendo os colchetes
  return xml.replace(/\[([^\]]*)\]/g, (match) => {
    const texto = match.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    return `[${texto}]`;
  });
}

// Substitui marcadores [ENTRE COLCHETES] no XML do docx pelos valores reais.
function substituirColchetesNoXml(xml, dados) {
  // 1) Une fragmentos para evitar que tags XML quebrem o match
  let out = unirTextosFragmentados(xml);
  // 2) Substitui pelo valor
  out = out.replace(/\[([^\]]+)\]/g, (match, conteudo) => {
    const campo = MARCADORES_COLCHETES[conteudo.trim()];
    const v = campo ? dados[campo] : undefined;
    return (v != null && v !== '') ? String(v) : match;
  });
  return out;
}

// ============================================================
// CONFERÊNCIA FINAL — o último ponto por onde toda peça passa.
// Motivo: peças reais saíram do sistema com '[A PREENCHER: VALOR_POR_FORA]'
// no corpo E no rol de pedidos, e com o envelope JSON de um capítulo da IA
// ('{ "BLOCO_SUMULA_331": "...\\n\\n..." }') impresso no meio do texto. Nada
// no fluxo avisava. Agora avisa — mas NÃO decide: quem chama recebe a lista em
// err.achados e pergunta ao advogado se quer baixar assim mesmo
// ({ permitirPendencias: true }). Travar o download seria pior que o problema:
// a minuta com pendência ainda é útil para trabalhar em cima dela.
// ============================================================
const PADROES_BLOQUEIO = [
  [/\[A PREENCHER[^\]]*\]/g, 'campo não preenchido'],
  [/\[CONFIRMAR:[^\]]*\]/g, 'pendência [CONFIRMAR: ...] deixada pela IA'],
  // ADI 6.002 (27/11/2026): a marca em vermelho do tópico "DO VALOR DOS PEDIDOS"
  // (conferir a tese oficial e a data da ata) tem de ser apagada antes do protocolo.
  [/\[VERMELHO:[^\]]*\]/g, 'marca em VERMELHO para conferir (ADI 6.002: tese oficial e data da ata)'],
  [/\{\s*"(?:BLOCO_|PEDIDOS_)[A-Z_0-9]*"/g, 'envelope JSON cru de capítulo da IA'],
  [/\\n|\\r/g, 'quebra de linha literal (\\n) vinda do JSON da IA'],
  [/\{\{[#/^]?[A-Za-z_0-9]+\}\}/g, 'tag do modelo não substituída'],
  [/```/g, 'cerca de código markdown (```)'],
];

// Texto corrido do documento: remove as tags XML para que uma frase quebrada
// em vários <w:r>/<w:t> (o Word fragmenta por revisão/corretor) seja encontrada.
function textoCorridoDoDocx(zip) {
  const f = zip.file('word/document.xml');
  if (!f) return '';
  return f.asText().replace(/<[^>]+>/g, '');
}

export function conferirDocumentoFinal(zip, dados = {}) {
  const texto = textoCorridoDoDocx(zip);
  const achados = [];
  for (const [re, descricao] of PADROES_BLOQUEIO) {
    const ms = texto.match(re);
    if (ms && ms.length) {
      const amostra = [...new Set(ms)].slice(0, 5).join(' · ');
      achados.push(`${descricao} (${ms.length}×): ${amostra}`);
    }
  }
  // [MARCADORES] do modelo antigo que não receberam valor (a tabela
  // MARCADORES_COLCHETES dá a lista exata, sem falso positivo em "[...]").
  const naoSubstituidos = Object.keys(MARCADORES_COLCHETES).filter((k) => texto.includes(`[${k}]`));
  if (naoSubstituidos.length) {
    achados.push(`marcador do modelo sem valor (${naoSubstituidos.length}×): ${naoSubstituidos.slice(0, 5).join(' · ')}`);
  }
  // Verba calculada que NÃO tem lugar no modelo. Ficava só no
  // diagnóstico interno (_itensSemToken) e desaparecia em silêncio — nem no rol,
  // nem no valor da causa. Se há verba calculada sem onde imprimir, o advogado
  // tem de saber, porque é pedido que ficou de fora.
  const semToken = Array.isArray(dados?._itensSemToken) ? dados._itensSemToken : [];
  if (semToken.length) {
    achados.push(
      `verba calculada SEM lugar no modelo — ficou fora do rol e do valor da causa (${semToken.length}): ${semToken.slice(0, 6).join(' · ')}`
    );
  }
  return achados;
}

// Preenche um TEMPLATE .docx (marcado com {{campos}}/{{#flags}} OU [MARCADORES])
// usando docxtemplater + substituição direta de colchetes. Preserva 100% da formatação.
export function preencherDocxTemplate(arrayBuffer, dados, { permitirPendencias = false } = {}) {
  const zip = new PizZip(arrayBuffer);

  // Substituição direta de [MARCADORES] no XML antes do docxtemplater
  const alvoXml = 'word/document.xml';
  const xmlFile = zip.file(alvoXml);
  if (xmlFile) {
    let xml = xmlFile.asText();
    xml = substituirColchetesNoXml(xml, dados);
    // E-mail do reclamante ausente → redação padrão do escritório (evita o
    // placeholder vazio ": ," na seção do Juízo 100% Digital).
    if (!dados?.RECL_EMAIL) {
      xml = substituirFraseTagTolerant(xml, 'O autor possui endereço de e-mail pessoal: {{RECL_EMAIL}}', 'O autor não possui correio eletrônico');
    }
    zip.file(alvoXml, xml);
  }

  const doc = new Docxtemplater(zip, {
    delimiters: { start: '{{', end: '}}' }, // mantém suporte a {{campo}} e {{#flag}}...{{/flag}}
    paragraphLoop: true,
    linebreaks: true,
    // NUNCA deixar placeholder vazio: tags {{CAMPO}} sem valor viram um
    // marcador visível [A PREENCHER: TAG] para o advogado localizar e preencher
    // (ex.: capítulo da IA que não veio, campo não extraído da entrevista).
    nullGetter: (part) => {
      // Seções e loops ({{#TAG}} / {{^TAG}} / {{#lista}}) precisam de valor VAZIO
      // quando a tag não existe — são condições, não texto. Devolvendo o marcador
      // aqui, a condição virava "verdadeira" (string não vazia) e o bloco saía na
      // peça: foi assim que as linhas de 10 minutos e periculosidade apareceram
      // como "[A PREENCHER: ...]" num caso em que essas verbas nem existem.
      if (part && typeof part === 'object' && part.module) return '';
      const tag = (part && typeof part === 'object' && part.value) ? part.value : (typeof part === 'string' ? part : '');
      return tag ? `[A PREENCHER: ${tag}]` : '[A PREENCHER]';
    },
  });
  doc.render(dados || {});
  const outZip = doc.getZip();
  // Quebras de linha dos blocos da IA -> parágrafos reais, herdando a numeração
  // do corpo (antes o capítulo inteiro saía como um parágrafo sem número).
  dividirParagrafosInjetados(outZip);
  // Linha em branco NUNCA leva número (peça da Thais, 17/11/2026: "10.", "12.",
  // "14." vazios entre os parágrafos do capítulo de reversão).
  removerNumeracaoDeVazios(outZip);
  // Correções pós-preenchimento (erros recorrentes do template e duplicações do docxtemplater)
  corrigirTextoFinal(outZip);
  // Concordância de gênero após o preenchimento. O template-mestre veio com
  // adjetivos no feminino (modelo de reclamante mulher): para homem, masculiniza
  // os termos que se referem ao autor/obreiro; para mulher, aplica a feminilização.
  const generoRecl = (dados?.RECL_GENERO || '').toUpperCase();
  if (generoRecl === 'F') aplicarGenero(outZip);
  else aplicarGeneroMasc(outZip);
  // MÓDULO DE FORMATAÇÃO FAV (01/12/2026): 21 pt depois de todo parágrafo,
  // nenhum parágrafo vazio de espaçador, tópico amarrado ao texto, Arial 12.
  formatarPadraoFav(outZip);
  // Conferência final: peça com defeito não é gerada.
  if (!permitirPendencias) {
    const achados = conferirDocumentoFinal(outZip, dados);
    if (achados.length) {
      const err = new Error(
        `Esta peça tem ${achados.length} pendência(s) que não deveriam ir para o processo:\n\n• ${achados.join('\n• ')}`
      );
      err.achados = achados;
      throw err;
    }
  }
  return outZip.generate({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    compression: 'DEFLATE',
  });
}

// Busca o template hospedado, preenche com os dados e dispara o download do .docx.
export async function exportarDocxTemplate(templateUrl, dados, titulo, opcoes = {}) {
  const resp = await fetch(templateUrl);
  if (!resp.ok) throw new Error(`Não foi possível carregar o template (HTTP ${resp.status}).`);
  const buf = await resp.arrayBuffer();
  const blob = preencherDocxTemplate(buf, dados, opcoes);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${titulo || 'peticao'}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
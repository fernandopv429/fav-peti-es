// ============================================================
// MÓDULO DE FORMATAÇÃO FAV (v1.0, 01/12/2026) — aplicado a TODA inicial gerada.
//
// Defeito que corrige: parágrafos colados de forma irregular (uns com a linha
// em branco do modelo, outros sem) e tópico solto no fim da página. Regras:
//  1. Nenhum parágrafo vazio como espaçador: todos saem do corpo (exceto os que
//     carregam quebra de página, imagem ou a seção do documento).
//  2. Todo parágrafo: espaçamento 1,5, 0 pt antes e 21 pt depois (uma linha de
//     Arial 12 a 1,5), controle de linhas órfãs, sem "espaçamento contextual"
//     (que anula o espaço entre itens de lista do mesmo estilo).
//  3. Tópico (estilo Título 1, ou texto curto em caixa alta sublinhado, não
//     centralizado, não numerado): keepNext + keepLines, sem recuo de 1ª linha.
//     O primeiro parágrafo depois do tópico ganha keepLines.
//  4. Fonte Arial 12 em todos os runs (nome exato "Arial").
// Alinhamento: mantido o do modelo (corpo justificado; título da peça e
// assinatura centralizados).
// Sem quebra de página manual. Só mexe em word/document.xml (cabeçalho e
// rodapé do timbrado ficam intactos).
// ============================================================

const ORDEM_PPR = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];
const ORDEM_RPR = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath', 'rPrChange'];

export const ESPACO_DEPOIS_TWIPS = 420; // 21 pt
const SPACING = `<w:spacing w:before="0" w:after="${ESPACO_DEPOIS_TWIPS}" w:line="360" w:lineRule="auto"/>`;

/** Filhos de primeiro nível de um trecho XML: [{ nome, xml }]. */
function filhos(inner) {
  const out = [];
  let i = 0;
  while (i < inner.length) {
    const ini = inner.indexOf('<', i);
    if (ini < 0) break;
    const m = /^<([\w:]+)/.exec(inner.slice(ini));
    if (!m) { i = ini + 1; continue; }
    const tag = m[1];
    const fimAbre = inner.indexOf('>', ini);
    if (inner[fimAbre - 1] === '/') {
      out.push({ nome: tag, xml: inner.slice(ini, fimAbre + 1) });
      i = fimAbre + 1;
      continue;
    }
    // procura o fechamento correspondente, contando aberturas do mesmo nome
    let prof = 1;
    let j = fimAbre + 1;
    const reTag = new RegExp(`<(/?)${tag.replace(':', '\\:')}(?=[\\s>/])[^>]*?(/?)>`, 'g');
    reTag.lastIndex = j;
    let t;
    while (prof > 0 && (t = reTag.exec(inner))) {
      if (t[1]) prof -= 1;
      else if (!t[2]) prof += 1;
      j = reTag.lastIndex;
    }
    out.push({ nome: tag, xml: inner.slice(ini, j) });
    i = j;
  }
  return out;
}

const local = (nome) => nome.replace(/^w:/, '');
function ordenar(lista, ordem) {
  const pos = (f) => {
    if (!f.nome.startsWith('w:')) return 999; // extensões (w14:…) vão para o fim
    const k = ordem.indexOf(local(f.nome));
    return k < 0 ? 998 : k;
  };
  return lista.map((f, idx) => ({ f, idx })).sort((a, b) => pos(a.f) - pos(b.f) || a.idx - b.idx).map((x) => x.f);
}

function textoDe(p) {
  return (p.match(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('');
}

function ehTopico(p) {
  const t = textoDe(p).trim();
  if (!t || t.length > 140 || !/[A-ZÀ-Ú]/.test(t) || t !== t.toUpperCase()) return false;
  if (/<w:jc w:val="center"\/>/.test(p.split('</w:pPr>')[0] || '')) return false;
  if (/<w:numPr>/.test(p)) return false;
  if (/<w:pStyle w:val="Ttulo\d"\/>/.test(p)) return true;
  const runs = (p.match(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g) || []).filter((r) => textoDe(r).trim());
  return runs.length > 0 && runs.every((r) => /<w:u w:val="(?!none)[^"]*"\/>/.test(r));
}

function ajustarRPr(rprInner) {
  const lista = filhos(rprInner).filter((f) => !['w:rFonts', 'w:sz', 'w:szCs'].includes(f.nome));
  lista.push({ nome: 'w:rFonts', xml: '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>' });
  lista.push({ nome: 'w:sz', xml: '<w:sz w:val="24"/>' });
  lista.push({ nome: 'w:szCs', xml: '<w:szCs w:val="24"/>' });
  return ordenar(lista, ORDEM_RPR).map((f) => f.xml).join('');
}

function ajustarRuns(p) {
  return p.replace(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g, (r) => {
    if (/<w:rPr>/.test(r)) return r.replace(/<w:rPr>([\s\S]*?)<\/w:rPr>/, (m, inner) => `<w:rPr>${ajustarRPr(inner)}</w:rPr>`);
    return r.replace(/^(<w:r(?:\s[^>]*)?>)/, `$1<w:rPr>${ajustarRPr('')}</w:rPr>`);
  });
}

function ajustarPPr(p, { topico, seguraLinhas }) {
  const abre = /^<w:p(?:\s[^>]*)?>/.exec(p)[0];
  let resto = p.slice(abre.length);
  let pprInner = '';
  const mp = /^\s*<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(resto);
  if (mp) { pprInner = mp[1]; resto = resto.slice(mp[0].length); }
  let lista = filhos(pprInner).filter((f) => !['w:keepNext', 'w:keepLines', 'w:widowControl', 'w:spacing', 'w:contextualSpacing'].includes(f.nome));
  lista.push({ nome: 'w:widowControl', xml: '<w:widowControl/>' });
  lista.push({ nome: 'w:spacing', xml: SPACING });
  lista.push({ nome: 'w:contextualSpacing', xml: '<w:contextualSpacing w:val="0"/>' });
  if (topico) {
    lista.push({ nome: 'w:keepNext', xml: '<w:keepNext/>' });
    lista.push({ nome: 'w:keepLines', xml: '<w:keepLines/>' });
    // tópico sem recuo de primeira linha
    lista = lista.map((f) => (f.nome === 'w:ind'
      ? { ...f, xml: f.xml.replace(/\sw:firstLine="[^"]*"/, '').replace(/\sw:hanging="[^"]*"/, '') }
      : f));
  } else if (seguraLinhas) {
    lista.push({ nome: 'w:keepLines', xml: '<w:keepLines/>' });
  }
  // Alinhamento: o do modelo (corpo já vem justificado). Não se força
  // "justificado" onde o parágrafo não define, porque ali vale o estilo —
  // ex.: "RECLAMAÇÃO TRABALHISTA" é centralizado pelo estilo, não pelo parágrafo.
  return `${abre}<w:pPr>${ordenar(lista, ORDEM_PPR).map((f) => f.xml).join('')}</w:pPr>${resto}`;
}

const preserva = (p) => /<w:br\s+w:type="page"|<w:(?:drawing|pict|object)\b|<w:sectPr\b/.test(p);

/** Aplica o padrão a um document.xml (string). Devolve { xml, removidos, topicos }. */
export function formatarDocumentoXml(xml) {
  const ini = xml.indexOf('<w:body>');
  const fim = xml.lastIndexOf('</w:body>');
  if (ini < 0 || fim < 0) return { xml, removidos: 0, topicos: 0 };
  const corpo = xml.slice(ini + 8, fim);
  const blocos = filhos(corpo);
  // 1) fora os parágrafos vazios usados como espaçador
  let removidos = 0;
  const mantidos = blocos.filter((b) => {
    if (b.nome !== 'w:p') return true;
    if (textoDe(b.xml).trim() || preserva(b.xml)) return true;
    removidos += 1;
    return false;
  });
  // 2) padrão em todos os parágrafos; tópico amarrado ao seguinte
  let topicos = 0;
  let anteriorTopico = false;
  const novos = mantidos.map((b) => {
    if (b.nome !== 'w:p') { anteriorTopico = false; return b.xml; }
    const topico = ehTopico(b.xml);
    if (topico) topicos += 1;
    const out = ajustarRuns(ajustarPPr(b.xml, { topico, seguraLinhas: anteriorTopico && !topico }));
    anteriorTopico = topico;
    return out;
  });
  return { xml: xml.slice(0, ini + 8) + novos.join('') + xml.slice(fim), removidos, topicos };
}

export function formatarPadraoFav(zip) {
  const f = zip.file('word/document.xml');
  if (!f) return null;
  try {
    const r = formatarDocumentoXml(f.asText());
    zip.file('word/document.xml', r.xml);
    return r;
  } catch (e) {
    // Falha inesperada: mantém o documento como estava (melhor que corromper).
    console.warn('Formatação FAV não aplicada:', e?.message || e);
    return null;
  }
}

/** Autoverificação (seção 7 do módulo, parte programática). */
export function verificarFormatacaoXml(xml) {
  const ini = xml.indexOf('<w:body>');
  const fim = xml.lastIndexOf('</w:body>');
  const falhas = [];
  filhos(xml.slice(ini + 8, fim)).forEach((b, i) => {
    if (b.nome !== 'w:p') return;
    const t = textoDe(b.xml).trim();
    if (!t) { if (!preserva(b.xml)) falhas.push(`parágrafo vazio na posição ${i}`); return; }
    const sp = /<w:pPr>[\s\S]*?<w:spacing [^>]*w:after="(\d+)"/.exec(b.xml);
    if (!sp || Number(sp[1]) < ESPACO_DEPOIS_TWIPS) falhas.push(`PARÁGRAFO COLADO na posição ${i}: ${t.slice(0, 60)}`);
    if (ehTopico(b.xml) && !/<w:keepNext\/>/.test(b.xml)) falhas.push(`tópico sem amarra: ${t.slice(0, 60)}`);
  });
  return falhas;
}

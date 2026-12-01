import mammoth from 'mammoth';

// ============================================================
// PREVIEW A PARTIR DO PRÓPRIO .DOCX (fonte única)
// Converte o template .docx em HTML uma única vez (mammoth), mantendo
// as tags {{CAMPO}} e as seções {{#flag}}...{{/flag}} como texto, e então
// aplica os `dados` — resolvendo seções e destacando preenchido × pendente.
// A EXPORTAÇÃO continua saindo do .docx real (docxtemplater), fiel 100%.
// ============================================================

const esqueletoCache = new Map(); // url -> HTML com as tags preservadas

export async function carregarEsqueletoTemplate(url) {
  if (!url) return '';
  if (esqueletoCache.has(url)) return esqueletoCache.get(url);
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Não foi possível carregar o template (HTTP ${resp.status}).`);
  const arrayBuffer = await resp.arrayBuffer();
  const { value } = await mammoth.convertToHtml({ arrayBuffer });
  const html = value || '';
  esqueletoCache.set(url, html);
  return html;
}

export function limparCacheEsqueleto(url) {
  if (url) esqueletoCache.delete(url);
  else esqueletoCache.clear();
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Resolve {{#flag}}...{{/flag}} (mantém se ligado) e {{^flag}}...{{/flag}} (mantém se desligado).
function resolverSecoes(html, dados) {
  const SEC = /\{\{([#^])\s*([A-Za-z0-9_]+)\s*\}\}([\s\S]*?)\{\{\/\s*\2\s*\}\}/;
  let out = html || '';
  let guard = 0;
  while (SEC.test(out) && guard < 1000) {
    guard += 1;
    out = out.replace(SEC, (m, tipo, chave, inner) => {
      // Lista ({{#dano_itens}}…{{.}}…{{/dano_itens}}): repete o trecho por item,
      // como o docxtemplater faz na exportação.
      const val = dados?.[chave];
      if (tipo === '#' && Array.isArray(val)) {
        return val.map((item) => {
          if (typeof item === 'string') return inner.replace(/\{\{\s*\.\s*\}\}/g, escapeHtml(item));
          // Lista de objetos ({{#modulos_estimativa}}{{MOD_TITULO}}…): campos do item.
          if (item && typeof item === 'object') {
            return inner.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (mm, k) => (k in item ? escapeHtml(String(item[k] ?? '')) : mm));
          }
          return inner;
        }).join('');
      }
      const ligado = Array.isArray(val) ? val.length > 0 : !!val;
      const manter = tipo === '#' ? ligado : !ligado;
      return manter ? inner : '';
    });
  }
  return out;
}

// Mapeamento de marcadores [ENTRE COLCHETES] do template real -> campos de dados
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

// Valor longo redigido pela IA vinha inteiro dentro de UM <p> (só com <br/>),
// virando um bloco mais alto que a folha — e a paginação, que quebra por bloco,
// não tinha onde cortar. Cada parágrafo do texto passa a ser um <p> próprio.
function valorParaHtml(v, highlight) {
  const partes = String(v).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return partes
    .map((p) => {
      const txt = escapeHtml(p).replace(/\n/g, '<br/>');
      return highlight ? `<mark class="tpl-filled">${txt}</mark>` : txt;
    })
    .join('</p><p>');
}

const OPCIONAIS_VAZIOS = new Set(['VINC_DECLARACAO', 'FRASE_FOLGA_4X2', 'FT_CLAUSULA_CCT', 'DANO_SAUDE_FRASE', 'DANO_JORNADA_MADRUGADA']);

// Um valor é "pendente" quando ausente, vazio ou ainda é um marcador [ENTRE COLCHETES].
const pendente = (v) => v == null || v === '' || /^\s*\[.*\]\s*$/.test(String(v));

// Correções pós-preenchimento aplicadas ao texto (preview + auditoria):
// duplicações consecutivas, Súmula 425 → art. 791-A CLT, grafia de município.
function corrigirTextoNoHtml(html) {
  return (html || '').replace(/>([^<]+)</g, (m, text) => {
    let t = text;
    t = t.replace(/\b([\wÀ-ÿ][\wÀ-ÿ-]*)\s+\1\b/gi, '$1');
    t = t.replace(/Súmula\s+425\s+do\s+Tribunal\s+Superior\s+do\s+Trabalho/gi, 'artigo 791-A da CLT');
    t = t.replace(/Súmula\s+425\s+TST/gi, 'artigo 791-A da CLT');
    t = t.replace(/Itapecerica\s+da\s+Terra/gi, 'Itapecerica da Serra');
    // Travessões (— e –) não entram na peça: viram vírgula quando separam
    // trechos e desaparecem quando abrem/fecham linha.
    t = t.replace(/\s*[—–]\s*$/g, '');
    t = t.replace(/^\s*[—–]\s*/g, '');
    t = t.replace(/\s*[—–]\s*/g, ', ');
    t = t.replace(/,\s*,/g, ',');
    return `>${t}<`;
  });
}

// Substitui marcadores [ENTRE COLCHETES] pelos valores dos dados.
function resolverColchetes(html, dados, highlight) {
  return html.replace(/\[([^\]]+)\]/g, (match, conteudo) => {
    const campo = MARCADORES_COLCHETES[conteudo.trim()];
    const v = campo ? dados[campo] : undefined;
    if (v == null || v === '' || pendente(v)) {
      return highlight ? `<mark class="tpl-pending">${escapeHtml(match)}</mark>` : escapeHtml(match);
    }
    return valorParaHtml(v, highlight);
  });
}

// Aplica os dados ao esqueleto. Com highlight, envolve os valores em <mark>
// (tpl-filled / tpl-pending) para revisão; sem highlight, texto puro.
// Suporta tanto {{CAMPO}} (docxtemplater) quanto [MARCADOR] (template real do escritório).
export function preencherEsqueleto(html, dados = {}, { highlight = true } = {}) {
  let out = resolverSecoes(html || '', dados);
  // Suporte a {{CAMPO}} (docxtemplater)
  out = out.replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, (m, chave) => {
    const v = dados[chave];
    // Trechos opcionais do meio da frase (dano moral, v49): vazio é válido.
    if (v === '' && OPCIONAIS_VAZIOS.has(chave)) return '';
    if (pendente(v)) {
      const rotulo = v ? String(v) : `{{${chave}}}`;
      return highlight ? `<mark class="tpl-pending">${escapeHtml(rotulo)}</mark>` : escapeHtml(v ? String(v) : '');
    }
    return valorParaHtml(v, highlight);
  });
  // Suporte a [MARCADOR] (template nativo do escritório)
  out = resolverColchetes(out, dados, highlight);
  // Correções pós-preenchimento (duplicações, Súmula 425, grafia)
  out = corrigirTextoNoHtml(out);
  return out;
}

// HTML pronto para o painel de revisão.
export async function renderPreview(url, dados) {
  const esqueleto = await carregarEsqueletoTemplate(url);
  return preencherEsqueleto(esqueleto, dados, { highlight: true });
}

// Texto puro da peça resolvida — alimenta a auditoria de coerência.
export function textoDaPeca(html, dados) {
  const resolvido = preencherEsqueleto(html || '', dados, { highlight: false });
  return resolvido.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
import PizZip from 'pizzip';
import fs from 'fs';
import { mapearCasoDeWebhook } from '../base44/shared/mapearWebhook.js';
import { calcularVerbasCaso } from '../base44/shared/mathUtils.js';
import { montarDadosTemplate } from './features/entrevista/lib/dadosTemplate.js';
import { preencherDocxTemplate } from './features/entrevista/lib/preencherDocxTemplate.js';
import { verificarFormatacaoXml } from './features/entrevista/lib/formatacaoFav.js';

const URL = 'https://media.base44.com/files/public/69cd88dc480a9d07fa708c8a/2c87586092c7900f35b621bd77621546_MODELO_PRINCIPAL_v53_folgas.docx';
const caso = mapearCasoDeWebhook({
  RECL_NOME: 'Teste da Silva', recl_genero: 'masculino', FUNCAO: 'Vigilante', RECL1_NOME: 'Seg Ltda', RECL1_CNPJ: '12.783.283/0001-74',
  LOCAL_PRESTACAO: 'Rua A, 1, São Paulo/SP', DATA_ADMISSAO: '01/03/2023', DATA_RESCISAO: '30/09/2025', SALARIO: 'R$ 2.200,00',
  tipo_dispensa: 'Sem justa causa', JORNADA_HORARIO: '07:00 às 19:00', ESCALA: '12x36', folgas_trabalhadas: true, FT_QTD_MEDIA: '3 a 5',
  FOLGAS: { ft_o_que_recebia: 'Nada' }, doenca_acidente: true, DOENCA_DESCRICAO: 'tiro na mão em assalto em 10/01/2025',
});
const calculos = calcularVerbasCaso(caso, null);
const dados = montarDadosTemplate({ caso, calculos, blocos: { BLOCO_DANO_MORAL: '- Trabalhou exposto a assaltos;' } });
const buf = new Uint8Array(await (await fetch(URL)).arrayBuffer());
const blob = preencherDocxTemplate(buf, dados, { permitirPendencias: true });
const bytes = new Uint8Array(await blob.arrayBuffer());
fs.writeFileSync('/tmp/teste_formatacao.docx', bytes);
const zip = new PizZip(bytes);
const xml = zip.file('word/document.xml').asText();
const falhas = verificarFormatacaoXml(xml);
console.log('falhas:', falhas.length, falhas.slice(0, 5));
const ps = xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g);
const vazios = ps.filter((p) => !(p.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('').trim()).length;
console.log('paragrafos', ps.length, 'vazios', vazios, 'keepNext', (xml.match(/<w:keepNext\/>/g) || []).length, 'size', bytes.length);

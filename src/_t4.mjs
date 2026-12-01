import PizZip from 'pizzip';
import { formatarDocumentoXml, verificarFormatacaoXml } from './features/entrevista/lib/formatacaoFav.js';
import fs from 'fs';
// Reaplica a formatação sobre o template v53 cru (todas as seções) e confere.
const URL = 'https://media.base44.com/files/public/69cd88dc480a9d07fa708c8a/2c87586092c7900f35b621bd77621546_MODELO_PRINCIPAL_v53_folgas.docx';
const buf = new Uint8Array(await (await fetch(URL)).arrayBuffer());
const zip = new PizZip(buf);
const r = formatarDocumentoXml(zip.file('word/document.xml').asText());
console.log('removidos', r.removidos, 'topicos', r.topicos, 'falhas', verificarFormatacaoXml(r.xml).length);
const x = r.xml;
const ps = x.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g);
const t = (p) => (p.match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>/g) || []).map((s) => s.replace(/<[^>]+>/g, '')).join('');
const rt = ps.find((p) => t(p) === 'RECLAMAÇÃO TRABALHISTA');
console.log('RT jc:', /<w:jc /.test(rt.split('</w:pPr>')[0]) ? rt.match(/<w:jc w:val="\w+"/)[0] : 'herda do estilo');
// template preenchível ainda válido? (docxtemplater roda depois no fluxo real, então só checa XML bem formado)
zip.file('word/document.xml', x);
fs.writeFileSync('/tmp/v53_formatado.docx', zip.generate({ type: 'nodebuffer' }));

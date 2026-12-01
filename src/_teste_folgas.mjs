import PizZip from 'pizzip';
import { mapearCasoDeWebhook } from '../base44/shared/mapearWebhook.js';
import { calcularVerbasCaso } from '../base44/shared/mathUtils.js';
import { avisosFolgas } from '../base44/shared/folgas.js';
import { montarDadosTemplate } from './features/entrevista/lib/dadosTemplate.js';
import { preencherDocxTemplate } from './features/entrevista/lib/preencherDocxTemplate.js';

const URL = 'https://media.base44.com/files/public/69cd88dc480a9d07fa708c8a/2c87586092c7900f35b621bd77621546_MODELO_PRINCIPAL_v53_folgas.docx';
const base = {
  RECL_NOME: 'Teste', recl_genero: 'masculino', FUNCAO: 'Vigilante', RECL1_NOME: 'Seg Ltda', RECL1_CNPJ: '12.783.283/0001-74',
  LOCAL_PRESTACAO: 'Rua A, 1, São Paulo/SP', DATA_ADMISSAO: '01/03/2023', DATA_RESCISAO: '30/09/2025', SALARIO: 'R$ 2.200,00',
  tipo_dispensa: 'Sem justa causa', JORNADA_HORARIO: '07:00 às 19:00', ESCALA: '12x36', vale_transporte: true,
};
const casos = {
  A_12x36: { folgas_trabalhadas: true, FT_QTD_MEDIA: '3 a 5', FOLGAS: { ft_o_que_recebia: 'Nada', ft_feriados: 'Sim', ft_feriados_quais: 'Natal de 2023 e 2024', ft_feriado_compensado: 'Não' } },
  B_5x2: { ESCALA: '5x2', JORNADA_HORARIO: '08:00 às 17:00', folgas_trabalhadas: true, FT_QTD_MEDIA: '2', FOLGAS: { ft_o_que_recebia: 'Recebia pela folha, sem o adicional de 100%' } },
  N_antigo: { folgas_trabalhadas: true, FT_QTD_MEDIA: '4', VAL_FT: 'R$ 150,00' },
  sem_folga: { folgas_trabalhadas: false },
};
const buf = new Uint8Array(await (await fetch(URL)).arrayBuffer());
for (const [nome, extra] of Object.entries(casos)) {
  const caso = mapearCasoDeWebhook({ ...base, ...extra });
  const calculos = calcularVerbasCaso(caso, null);
  const dados = montarDadosTemplate({ caso, calculos, blocos: {} });
  const blob = preencherDocxTemplate(buf, dados, { permitirPendencias: true });
  const zip = new PizZip(new Uint8Array(await blob.arrayBuffer()));
  const t = zip.file('word/document.xml').asText().replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').split('\n').map((s) => s.trim()).filter(Boolean);
  console.log(`\n===== ${nome} (variante ${caso.ft_variante}, tem_ft ${caso.tem_ft}) =====`);
  const i = t.findIndex((s) => s === 'DAS FOLGAS TRABALHADAS, ADICIONAL DE 100%');
  const j = t.findIndex((s, k) => k > i && /^DAS DIFERENÇAS DO ADICIONAL DE PERICULOSIDADE/.test(s));
  if (i >= 0) console.log(`(antes: ${t[i - 1].slice(0, 60)})\n` + t.slice(i, j).join('\n') + `\n(depois: ${t[j]?.slice(0, 60)})`);
  console.log('--- menções a folga fora do tópico ---\n' + t.filter((s, k) => (k < i || k > j || i < 0) && /folga|FTS/i.test(s)).map((s) => s.slice(0, 160)).join('\n'));
  console.log('--- calc ---\n' + calculos.filter((c) => /Folgas/.test(c.item)).map((c) => `${c.item}: ${c.valor} | ${c.memoria}`).join('\n'));
  console.log('--- avisos ---\n' + avisosFolgas(caso, calculos, { escala12x36: /12x36/.test(caso.escala || '') }).join('\n'));
  console.log('leftover tags:', t.filter((s) => /\{\{|\[A PREENCHER: (FT|conta)/.test(s)).length);
}

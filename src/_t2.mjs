import { mapearCasoDeWebhook } from '../base44/shared/mapearWebhook.js';
import { calcularVerbasCaso } from '../base44/shared/mathUtils.js';
import { montarDadosTemplate } from './features/entrevista/lib/dadosTemplate.js';
const caso = mapearCasoDeWebhook({ RECL_NOME: 'T', FUNCAO: 'Porteiro', DATA_ADMISSAO: '01/03/2023', DATA_RESCISAO: '30/09/2025', SALARIO: 'R$ 2.200,00', tipo_dispensa: 'Sem justa causa', ESCALA: '5x2', JORNADA_HORARIO: '08:00 às 17:00', folgas_trabalhadas: true, FT_QTD_MEDIA: '2', FOLGAS: { ft_o_que_recebia: 'Recebia por fora (dinheiro ou PIX)' }, VAL_FT: 'R$ 100,00' });
const calculos = calcularVerbasCaso(caso, null);
const d = montarDadosTemplate({ caso, calculos, blocos: {} });
console.log(caso.ft_variante, d.integracao_por_fora, '\n', d.FT_PAR_FATOS, '\n', d.FT_PAR_CALCULO, '\n', d.FT_PAR_REFLEXOS, '\n', d.FT_PAR_464);

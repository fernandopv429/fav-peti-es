import PizZip from 'pizzip';
import { mapearCasoDeWebhook } from '../base44/shared/mapearWebhook.js';
import { calcularVerbasCaso } from '../base44/shared/mathUtils.js';
import { avisosVinculo } from '../base44/shared/vinculo.js';
import { montarDadosTemplate } from './features/entrevista/lib/dadosTemplate.js';
import { preencherDocxTemplate, conferirDocumentoFinal } from './features/entrevista/lib/preencherDocxTemplate.js';

const URL = 'https://media.base44.com/files/public/69cd88dc480a9d07fa708c8a/ad4172de571e07dcfa7fe3516b28dac5_MODELO_PRINCIPAL_v52_vinculo.docx';
const base = {
  RECL_NOME: 'Fulana de Teste', recl_genero: 'feminino', RECL_CPF: '000.000.000-00', FUNCAO: 'Executiva de vendas',
  RECL1_NOME: 'Empresa Teste Ltda', RECL1_CNPJ: '12.783.283/0001-74', RECL1_LOGRADOURO: 'Avenida Paulista, 1765', RECL1_CEP: '01311-200',
  LOCAL_PRESTACAO: 'Avenida Paulista, 1765, São Paulo/SP', DATA_ADMISSAO: '01/09/2023', DATA_RESCISAO: '25/10/2024',
  SALARIO: 'R$ 8.000,00', tipo_dispensa: 'Sem justa causa', JORNADA_HORARIO: '08:00 às 18:00', ESCALA: '5x2',
  fatos_narrados: 'Trabalhava como executiva de vendas em home office.',
};
const IA = `[PJ_FICTICIA] A pessoa jurídica nunca teve existência material autônoma: o MEI tinha como atividade cadastrada o comércio varejista de material elétrico, e o reclamante manteve empregos registrados no mesmo setor. Tratava-se de instrumento formal destinado exclusivamente a viabilizar o pagamento da remuneração do reclamante.
[PESSOALIDADE] O reclamante foi selecionado pelo setor de Recursos Humanos da reclamada, com entrevista e teste de personalidade, e prestava os serviços pessoalmente, sem possibilidade de substituição.
[ONEROSIDADE] Recebia o valor fixo e invariável de R$ 8.000,00 mensais, creditado em seu CPF sob a descrição "payroll".
[NAO_EVENTUALIDADE] Trabalhou de forma contínua, de segunda a sexta-feira, durante todo o período.
[SUBORDINACAO] Respondia aos supervisores Márcio, Luciano e Paulo; as viagens dependiam de aprovação do gestor; usava crachá e e-mail corporativo; o desligamento foi comunicado unilateralmente pelo gerente de RH.
[DANO_CONCRETO] Teve financiamento imobiliário negado por não conseguir comprovar renda.`;

const casos = {
  pj: { VINCULO: { vinc_registro: 'Não, nenhum período', vinc_forma: 'MEI', vinc_cnpj: '43.000.000/0001-00', vinc_data_constituicao: '16/08/2021', vinc_inicio_contrato: '05/09/2023', vinc_contrato_escrito: 'Sim', vinc_eleicao_foro: 'Sim', vinc_ordens: 'Respondia ao Márcio; metas semanais; viagens aprovadas pelo gestor; crachá', vinc_pagamento: 'fixo R$ 8.000 no CPF, payroll, pago no mês seguinte', vinc_ultimo_mes_pago: 'Sim', vinc_pagamento_encerramento: 'Sim', vinc_valor_encerramento: 'R$ 4.000,00', vinc_custo_pj_valor: 'R$ 1.200,00', vinc_qtd_empregados: 'mais de 100', vinc_dano_concreto: 'financiamento negado' } },
  sem: { DATA_ADMISSAO: '10/03/2022', DATA_RESCISAO: '10/11/2025', SALARIO: 'R$ 2.000,00', recl_genero: 'masculino', VINCULO: { vinc_registro: 'Não, nenhum período', vinc_forma: 'Sem documento algum', vinc_ordens: 'Encarregado João mandava', vinc_pagamento: 'em dinheiro todo dia 5', vinc_ultimo_mes_pago: 'Não', vinc_seguro_anteriores: 'Nunca recebeu' } },
  sup: { DATA_ADMISSAO: '01/03/2021', recl_genero: 'masculino', VINCULO: { vinc_registro: 'Só parte do período', vinc_forma: 'Era CLT e virou PJ/MEI', vinc_clt_admissao: '01/03/2021', vinc_clt_rescisao: '30/06/2023', vinc_clt_retorno: '03/07/2023', vinc_ordens: 'mesmo chefe; mesmo horário; mesmo posto', vinc_pagamento: 'PIX no CNPJ', vinc_ultimo_mes_pago: 'Sim' } },
};

const buf = new Uint8Array(await (await fetch(URL)).arrayBuffer());
for (const [nome, extra] of Object.entries(casos)) {
  const caso = mapearCasoDeWebhook({ ...base, ...extra });
  const calculos = calcularVerbasCaso(caso, null);
  const dados = montarDadosTemplate({ caso, calculos, blocos: { BLOCO_VINCULO: nome === 'sem' ? '' : IA } });
  const blob = preencherDocxTemplate(buf, dados, { permitirPendencias: true });
  const zip = new PizZip(new Uint8Array(await blob.arrayBuffer()));
  const xml = zip.file('word/document.xml').asText();
  const t = xml.replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').split('\n').map((s) => s.trim()).filter(Boolean);
  const i = t.findIndex((s) => s === 'DO RECONHECIMENTO DO VÍNCULO EMPREGATÍCIO');
  const j = t.findIndex((s) => s === 'DO CONTRATO DE TRABALHO');
  console.log(`\n===== ${nome} (tipo ${caso.vinculo?.tipo}, adm ${caso.data_admissao}) =====`);
  console.log(t.slice(i, j).map((s) => s.slice(0, 170)).join('\n'));
  const k = t.findIndex((s) => s === 'DOS PEDIDOS');
  console.log('--- ROL ---\n' + t.slice(k, k + 30).filter((s) => /vínculo|CTPS|previdenci|13º|seguro|despesas|FGTS|dano moral|467|477|férias/i.test(s)).map((s) => s.slice(0, 200)).join('\n'));
  console.log('--- calc ---\n' + calculos.filter((c) => c.valor != null).map((c) => `${c.item}: ${c.valor} | ${c.memoria}`).join('\n'));
  const dm = t.filter((s) => /margem do registro|financiamento/.test(s));
  console.log('--- dano moral itens ---\n' + dm.join('\n'));
  const fg = t.filter((s) => /depósito algum|Súmula nº 462|mora é integral/.test(s)).map((s) => s.slice(0, 120));
  console.log('--- fgts/477 ---\n' + fg.join('\n'));
  console.log('--- conferência ---\n' + conferirDocumentoFinal(zip, dados).join('\n'));
  console.log('--- avisos ---\n' + avisosVinculo(caso, { calculos }).join('\n'));
  console.log('VALOR CAUSA', dados.VALOR_CAUSA_TOTAL, '| exibição:', String(dados.DOCUMENTOS_EXIBICAO).slice(0, 160));
}

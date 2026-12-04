import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';
import { secrets } from 'base44:runtime';
import { calcularVerbasCaso, numeroDaClausula, salarioMinimoEm } from '../../shared/mathUtils.js';
import { avisosAdi6002 } from '../../shared/adi6002.js';
import { mapearCasoDeWebhook } from '../../shared/mapearWebhook.js';
import { classificarGrupo } from '../../shared/grupoFuncao.js';
import { extrairCnpjs, extrairCeps, enriquecerCnpjs, enriquecerCeps, enriquecerCct, extrairPisoCct, pisoDaBaseCct, pisoDaTabelaOficial, categoriaEntidadeCct, categoriaCct, ufDoCaso, casoEmSP, valorDiarioDaBaseCct, auxAlimentacaoDaTabela } from '../../shared/consultas.js';
import { computeFlags, redigirTesesIA, problemasNosBlocos } from '../../shared/redacao.js';
import { avaliarInfortunio } from '../../shared/infortunio.js';
import { avisosVinculo } from '../../shared/vinculo.js';
import { avisosFolgas } from '../../shared/folgas.js';
import { publicarNoOrquestrador } from '../../shared/orquestrador.js';

// ============================================================
// Geração automática de petição a partir de um WebhookEvento
// (evento "entrevista.salva"). Disparada pelo workflow de gatilho
// por entidade — sem usuário autenticado (service role).
// Armazena o resultado pronto numa CasoTrabalhista (status 'gerado')
// com analise_json = { origem:'webhook', caso, calculos, dadosReceita,
// dadosCep, dadosCct, blocos }. O frontend apenas revisa/exporta.
// ============================================================
export default async function(req) {
  // Guardados fora do try para que o catch final consiga liberar a trava de
  // 'processando' — sem isso, um erro no meio deixaria o evento travado para
  // sempre e nem o reprocessamento manual passaria.
  let clienteRef = null;
  let eventoIdRef = null;
  // Painel de agentes (FAV Orchestrator): cada rodada vira um registro lá.
  const inicioRodada = new Date().toISOString();
  let nomeCasoRef = '';
  const espelhar = (status, resumo, erro = null) => publicarNoOrquestrador({
    token: String(secrets.get('ORQUESTRADOR_TOKEN') || '').trim(),
    inicio: inicioRodada, status, resumo, erro,
  }).catch(() => null);
  try {
    const base44 = createClientFromRequest(req);
    clienteRef = base44;
    // Aceita chamada direta ({ evento_id }) e o payload do gatilho por
    // entidade ({ event: { entity_id }, data }).
    const body = await req.json().catch(() => ({}));
    const evento_id = body.evento_id || body.event?.entity_id;
    if (!evento_id) return Response.json({ error: 'evento_id obrigatório' }, { status: 400 });

    // 1) Carrega o evento do webhook
    const evento = await base44.asServiceRole.entities.WebhookEvento.get(evento_id);
    if (!evento) return Response.json({ error: 'evento não encontrado' }, { status: 404 });

    // ACESSO. Quem pode chamar: (a) o webhookReceber, que manda o segredo
    // compartilhado; (b) usuário logado (botões Reprocessar / Gerar mesmo assim);
    // (c) o gatilho automático por entidade, sem usuário — esse só processa
    // evento recém-recebido, uma única vez. Chamada anônima não pode forçar
    // reprocessamento, furar a trava de dados nem refazer evento já tratado.
    const segredoWebhook = String(secrets.get('WEBHOOK_SECRET') || '').trim();
    const tokenInformado = String(body.segredo || req.headers.get('x-webhook-secret') || '').trim();
    const tokenOk = Boolean(segredoWebhook) && tokenInformado === segredoWebhook;
    let usuarioLogado = null;
    if (!tokenOk) { try { usuarioLogado = await base44.auth.me(); } catch { usuarioLogado = null; } }
    if (!tokenOk && !usuarioLogado && (body.forcar || body.gerar_mesmo_assim || evento.status !== 'recebido')) {
      return Response.json({ error: 'Não autorizado' }, { status: 401 });
    }
    // IDEMPOTÊNCIA. O mesmo evento chega aqui por DOIS caminhos: a invocação
    // direta do webhookReceber e o workflow "Gerar Peça do Webhook" (gatilho por
    // entidade), que dispara com atraso de ~1 min a quase 1 h. Sem esta guarda a
    // mesma entrevista era redigida duas vezes: custo de IA dobrado e, pior, a
    // segunda execução sobrescrevia a Petition que o advogado já podia ter
    // revisado nesse intervalo. Reenviar o evento de propósito cria um
    // WebhookEvento NOVO, então o reprocessamento legítimo segue funcionando;
    // para reprocessar o mesmo registro, chame com { forcar: true }.
    // A trava precisa ser TOMADA ANTES do trabalho pesado. Antes, o status só
    // virava 'processado' no passo 9 — depois da chamada de IA, ~30 s adiante.
    // Nessa janela os DOIS disparos (o invoke direto do webhookReceber e o
    // workflow por gatilho) liam 'recebido' e ambos seguiam: saíam duas Petitions
    // por entrevista, com segundos de diferença e custo de IA dobrado. Marcando
    // 'processando' logo na entrada, a janela cai de ~30 s para um round-trip.
    if (['processado', 'processando'].includes(evento.status) && !body.forcar) {
      return Response.json({
        ok: true, ignorado: true, evento_id, status: evento.status,
        motivo: 'evento já processado ou em processamento (disparo duplicado) — use forcar:true para refazer',
      });
    }
    await base44.asServiceRole.entities.WebhookEvento.update(evento_id, { status: 'processando' })
      .catch(() => {});
    eventoIdRef = evento_id;
    const payload = evento.payload || {};
    const data = payload.data || {};
    if (!data || !Object.keys(data).length) {
      await base44.asServiceRole.entities.WebhookEvento.update(evento_id, { status: 'erro', erro_mensagem: 'payload sem data', processado_em: new Date().toISOString() });
      return Response.json({ error: 'payload sem data' }, { status: 400 });
    }

    // Identidade estável do lead de origem (payload.id, igual em reenvios) —
    // usada para ATUALIZAR a mesma CasoTrabalhista/Petition em reprocessamentos
    // (ex.: botão "Reenviar evento" no app que envia) em vez de duplicar.
    // evento.id (a linha do WebhookEvento) muda a cada envio; evento.evento_id
    // (o campo do payload) é o identificador estável do caso de origem.
    const origemEventoId = evento.evento_id || evento_id;
    const casosExistentes = origemEventoId
      ? await base44.asServiceRole.entities.CasoTrabalhista.filter({ origem_evento_id: origemEventoId }).catch(() => [])
      : [];
    // Correção feita num caso específico (Preencher dados / Refazer peça) vai
    // para ESSE caso; senão, o mais antigo do lead de origem.
    const ordenados = [...(casosExistentes || [])].sort((a, b) => String(a.created_date).localeCompare(String(b.created_date)));
    const casoExistente = ordenados.find((c) => body.caso_id && c.id === body.caso_id) || ordenados[0] || null;
    const petitionIdExistente = casoExistente?.analise_json?.petition_id || null;

    // 2) Mapeia o caso + cria (ou atualiza) o registro "gerando"
    const caso = mapearCasoDeWebhook(data);
    nomeCasoRef = caso.recl_nome || "";

    // 2a) DADOS MÍNIMOS (fase 1, 19/11/2026). Sem salário real, admissão, saída,
    // escala/horário e tipo de dispensa a peça saía sem base de cálculo (Karina:
    // causa R$ 0,00; Suellen: R$ 0,20). Em vez de gerar e jogar na Fila, o caso
    // fica "aguardando_dados" — sem gastar IA — até o comercial completar no Fav
    // Sales (o reenvio refaz tudo). { gerar_mesmo_assim: true } pula a trava.
    const pendenciasDados = [];
    if (!(Number(caso.salario) >= 100)) pendenciasDados.push('Salário-base');
    if (!caso.data_admissao) pendenciasDados.push('Data de admissão');
    if (!caso.data_rescisao && !caso.continua_trabalhando) pendenciasDados.push('Último dia trabalhado');
    if (!caso.escala && !caso.jornada_horario) pendenciasDados.push('Escala / horário');
    if (!caso.tipo_dispensa) pendenciasDados.push('Tipo de dispensa');
    const grupoFuncao = await classificarGrupo(base44, caso.funcao);
    if (pendenciasDados.length && !body.gerar_mesmo_assim) {
      const agora = new Date().toISOString();
      const camposAguardando = {
        titulo: (caso.recl_nome || 'Caso webhook').slice(0, 120),
        status: 'aguardando_dados',
        origem_evento_id: origemEventoId || undefined,
        recl_nome: caso.recl_nome || '',
        recl_cpf: caso.recl_cpf || '',
        recl1_nome: caso.recl1_nome || '',
        funcao: caso.funcao || '',
        grupo_funcao: grupoFuncao,
        analise_json: {
          ...(casoExistente?.analise_json || {}),
          origem: 'webhook',
          evento_id,
          origem_evento_id: origemEventoId,
          caso,
          pendencias_dados: pendenciasDados,
          aguardando_desde: casoExistente?.analise_json?.aguardando_desde || agora,
          verificado_em: agora,
        },
      };
      let casoAguardandoId = casoExistente?.id || null;
      if (casoExistente) {
        await base44.asServiceRole.entities.CasoTrabalhista.update(casoExistente.id, camposAguardando);
      } else {
        casoAguardandoId = (await base44.asServiceRole.entities.CasoTrabalhista.create(camposAguardando)).id;
      }
      await base44.asServiceRole.entities.WebhookEvento.update(evento_id, {
        status: 'aguardando_dados',
        erro_mensagem: `Aguardando dados do Fav Sales: ${pendenciasDados.join(', ')}`,
        processado_em: agora,
      }).catch(() => {});
      await espelhar('parcial', `${caso.recl_nome || 'Entrevista'}: peça não gerada — faltam dados do Fav Sales (${pendenciasDados.join(', ')}).`);
      return Response.json({ ok: true, aguardando_dados: true, caso_id: casoAguardandoId, pendencias: pendenciasDados });
    }

    // 2b) MODELO ÚNICO. A peça inicial sai sempre do template padrão marcado
    // com a tag "blocos" (dialeto de entrevista): a variação por sindicato/
    // função é feita pelos capítulos condicionais ({{BLOCO_*}}), não por um
    // .docx diferente. O template_id/modelo_peticao do payload é ignorado —
    // era a origem da peça sair no modelo errado.
    const ativos = await base44.asServiceRole.entities.PetitionTemplate
      .filter({ is_active: true }).catch(() => []);

    const petitionTemplate = (ativos || []).find(
      (t) => Array.isArray(t.tags) && t.tags.includes('blocos') && t.modelo_docx_url
    ) || null;

    // Os dois dialetos de template convivem no app e NAO sao compativeis:
    //   - entrevista/IA : {{BLOCO_*}} + {{VALOR_*}}  (este pipeline)
    //   - legado        : {{P01}}..{{P87}} + texto juridico fixo (NewPetition)
    // Preencher um com os dados do outro gera peca cheia de token cru sem o
    // docxtemplater reclamar. Marcamos a suspeita em vez de falhar, porque um
    // modelo legado pode ganhar os BLOCO_* depois (basta marcar a tag).
    const ehDialetoEntrevista = (t) => Array.isArray(t?.tags) && t.tags.includes('blocos');

    if (!petitionTemplate) {
      const msg = 'nenhum modelo padrao ativo com .docx e tag "blocos" cadastrado em Modelos de Peticao';
      await base44.asServiceRole.entities.WebhookEvento.update(evento_id, {
        status: 'erro', erro_mensagem: msg, processado_em: new Date().toISOString(),
      });
      await espelhar('erro', `${caso.recl_nome || 'Entrevista'}: peça não gerada.`, msg);
      return Response.json({ error: msg }, { status: 422 });
    }
    const templateId = petitionTemplate.id;
    const configLista = await base44.asServiceRole.entities.IntegracaoConfig.list('-updated_date', 1);
    const config = configLista?.[0] || { cnpj_ativo: true, cep_ativo: true, cct_ativo: true };

    const casoCampos = {
      titulo: (caso.recl_nome || 'Caso webhook').slice(0, 120),
      status: 'em_analise',
      origem_evento_id: origemEventoId || undefined,
      entrevista_texto: caso.entrevista_texto || payload.fatos_narrados || '',
      recl_nome: caso.recl_nome || '',
      recl_cpf: caso.recl_cpf || '',
      recl_rg: caso.recl_rg || '',
      recl_pis: caso.recl_pis || '',
      recl_ctps: caso.recl_ctps || '',
      recl_endereco: caso.recl_endereco || '',
      recl1_nome: caso.recl1_nome || '',
      recl1_cnpj: caso.recl1_cnpj || '',
      recl1_logradouro: caso.recl1_logradouro || '',
      recl2_nome: caso.recl2_nome || '',
      recl2_cnpj: caso.recl2_cnpj || '',
      data_admissao: caso.data_admissao || undefined,
      data_rescisao: caso.data_rescisao || undefined,
      funcao: caso.funcao || '',
      grupo_funcao: grupoFuncao,
      salario: caso.salario || undefined,
      tipo_dispensa: caso.tipo_dispensa || undefined,
      analise_status: 'em_andamento',
      template_id: templateId || undefined,
      analise_json: {
        origem: 'webhook',
        evento_id,
        origem_evento_id: origemEventoId,
        status: 'gerando',
        template_id: templateId || null,
        template_nome: petitionTemplate?.name || null,
        modelo_docx_url: petitionTemplate?.modelo_docx_url || null,
      },
    };
    // Reprocessamento do MESMO lead de origem: atualiza a CasoTrabalhista (e,
    // mais abaixo, a Petition) existentes em vez de criar duplicatas — já
    // aconteceu de o mesmo evento gerar 2 peças diferentes antes deste fix.
    let casoId;
    if (casoExistente) {
      await base44.asServiceRole.entities.CasoTrabalhista.update(casoExistente.id, casoCampos);
      casoId = casoExistente.id;
    } else {
      const casoCriado = await base44.asServiceRole.entities.CasoTrabalhista.create(casoCampos);
      casoId = casoCriado.id;
      // DISPARO DUPLO. O webhookReceber e o workflow chegam aqui quase juntos e
      // os dois criavam o caso (Marco Antonio, Ana Paula, Matheus…). Depois de
      // criar, confere: se outro disparo criou antes, esta execução apaga a
      // própria cópia e para — fica só o caso mais antigo.
      const irmaos = await base44.asServiceRole.entities.CasoTrabalhista
        .filter({ origem_evento_id: origemEventoId }).catch(() => []);
      const primeiro = [...(irmaos || [])].sort((a, b) =>
        String(a.created_date).localeCompare(String(b.created_date)) || String(a.id).localeCompare(String(b.id)))[0];
      if (primeiro && primeiro.id !== casoId) {
        await base44.asServiceRole.entities.CasoTrabalhista.delete(casoId).catch(() => {});
        return Response.json({ ok: true, ignorado: true, motivo: 'disparo duplicado: o caso já está sendo gerado por outra execução', caso_id: primeiro.id });
      }
    }

    // 3) Enriquecimento oficial (CNPJ/CEP/CCT) direto nas APIs
    const cnpjs = config.cnpj_ativo
      ? [...new Set([caso.recl1_cnpj, caso.recl2_cnpj].filter(Boolean).map((c) => String(c).replace(/\D/g, '')).filter((d) => d.length === 14))]
      : [];
    const ceps = config.cep_ativo
      ? [...new Set(extrairCeps([caso.recl_endereco, caso.local_prestacao, caso.recl1_logradouro, caso.recl2_logradouro].filter(Boolean).join(' ')))]
      : [];
    const [dadosReceita, dadosCep, dadosCct] = await Promise.all([
      cnpjs.length ? enriquecerCnpjs(cnpjs) : Promise.resolve([]),
      ceps.length ? enriquecerCeps(ceps) : Promise.resolve([]),
      config.cct_ativo ? enriquecerCct(caso, caso, config, secrets.get('CCT_API_KEY')).catch(() => null) : Promise.resolve(null),
    ]);

    // 4) Auto-preenchimento dos valores. A ordem é deliberada e vale só para o
    // que o FORMULÁRIO não informou (cada passo testa `if (!caso.<campo>)`):
    //   1º formulário  2º base de CCTs cadastradas  3º cláusula da CCT
    //   consultada por API  4º tabela por categoria.
    // A base cadastrada vem antes da API porque é curada e conferida à mão,
    // enquanto a API exige raspar "R$" de texto corrido. Antes deste ponto a
    // entidade CCT só era lida por auditarPeticao — o gerador a ignorava.
    const categoriaEnt = categoriaEntidadeCct(caso);
    // CCT VIGENTE NA DATA DA RESCISÃO. Antes pegava-se o primeiro registro ativo
    // da categoria, sem olhar a vigência: um contrato encerrado em 2025 recebia
    // piso, auxílio e número de cláusula da convenção de 2026. Agora: (1) a que
    // cobre a data da rescisão; (2) na falta, a mais recente iniciada até essa
    // data; (3) na falta, a mais recente — nos casos 2 e 3 com aviso.
    const cctsDaCategoria = categoriaEnt
      ? (await base44.asServiceRole.entities.CCT
          .filter({ categoria: categoriaEnt, ativo: true }).catch(() => [])) || []
      : [];
    const dataRefCct = /^\d{4}-\d{2}-\d{2}$/.test(String(caso.data_rescisao || '')) && !caso.data_rescisao_presumida
      ? String(caso.data_rescisao)
      : new Date().toISOString().slice(0, 10);
    const fimCct = (c) => String(c?.vigencia_fim_economicas || c?.vigencia_fim_sociais || '');
    const iniCct = (c) => String(c?.vigencia_inicio || '');
    const porInicioDesc = (a, b) => iniCct(b).localeCompare(iniCct(a));
    const cctCobre = cctsDaCategoria
      .filter((c) => iniCct(c) && iniCct(c) <= dataRefCct && (!fimCct(c) || dataRefCct <= fimCct(c)))
      .sort(porInicioDesc)[0] || null;
    const cctAnterior = cctCobre ? null
      : cctsDaCategoria.filter((c) => iniCct(c) && iniCct(c) <= dataRefCct).sort(porInicioDesc)[0] || null;
    const cctCadastrada = cctCobre || cctAnterior || [...cctsDaCategoria].sort(porInicioDesc)[0] || null;
    const avisoCct = [];
    // "Sem CCT" depende da CATEGORIA do banco de CCTs (vigilância, asseio,
    // terceirizados, carro-forte, bombeiro civil), não da base curada: esta só
    // tem SP, e um caso de RJ/SC/PE ficaria marcado como sem convenção mesmo
    // com a CCT do estado no banco.
    const categoriaBanco = config.cct_categoria || categoriaCct(caso);
    const ufCaso = ufDoCaso(caso);
    const emSP = casoEmSP(caso);
    if (!categoriaBanco) {
      caso.sem_cct = true;
      avisoCct.push(`CATEGORIA SEM CCT CADASTRADA (função "${caso.funcao || 'não informada'}"): nenhuma convenção foi aplicada — sem piso, sem auxílio-alimentação convencional e sem cláusulas. Os capítulos que dependem de convenção coletiva (multas convencionais, adicionais convencionais, benefícios) precisam de REDAÇÃO MANUAL com a CCT da categoria.`);
    } else if (!dadosCct?.clausulas?.length && !cctCadastrada) {
      caso.sem_cct = true;
      avisoCct.push(`CCT NÃO ENCONTRADA: nenhuma convenção de ${categoriaBanco.replace(/_/g, ' ')}${ufCaso ? ` em ${ufCaso}` : ''} foi localizada no banco de CCTs para a data do caso. Os capítulos que dependem de convenção coletiva precisam de REDAÇÃO MANUAL.`);
    } else if (cctCadastrada && !cctCobre) {
      avisoCct.push(`CCT: a convenção cadastrada usada (${cctCadastrada.nome}, vigência a partir de ${iniCct(cctCadastrada)}) NÃO cobre a data de referência ${dataRefCct}. Valores e números de cláusula podem ser de outro ano — CONFERIR na convenção vigente à época.`);
    }
    if (cctCadastrada) {
      if (!caso.cct_ano && cctCadastrada.vigencia_inicio) {
        caso.cct_ano = String(cctCadastrada.vigencia_inicio).slice(0, 4);
      }
      if (!caso.sindicato && cctCadastrada.sindicatos_laborais) {
        caso.sindicato = cctCadastrada.sindicatos_laborais;
      }
      if (!caso.valor_aux_alimentacao) {
        const achado = valorDiarioDaBaseCct(cctCadastrada, 'alimentacao');
        if (achado) {
          caso.valor_aux_alimentacao = achado.valor;
          caso.valor_aux_alim_origem = `base de CCTs cadastradas (${cctCadastrada.nome})`;
        }
      }
      if (!caso.val_conducao) {
        const achado = valorDiarioDaBaseCct(cctCadastrada, 'conducao');
        if (achado) {
          caso.val_conducao = achado.valor;
          caso.val_conducao_origem = `base de CCTs cadastradas (${cctCadastrada.nome})`;
        }
      }
    }

    if (dadosCct?.clausulas?.length) {
      if (!caso.cct_ano && dadosCct.meta?.ano_base) caso.cct_ano = String(dadosCct.meta.ano_base);
      if (!caso.sindicato && dadosCct.meta?.sindicato_laboral) caso.sindicato = dadosCct.meta.sindicato_laboral;
      if (!caso.val_conducao) {
        const cl = dadosCct.clausulas.find((c) => /vale.transporte|condu[çc][ãa]o/i.test(c.ementa || c.texto || ''));
        if (cl) {
          const m = (cl.ementa || cl.texto || '').match(/R\$\s*([\d.,]+)/i);
          if (m) { const v = parseFloat(m[1].replace(/\./g, '').replace(',', '.')); if (v > 0 && v < 30) caso.val_conducao = v; }
        }
      }
      if (!caso.valor_aux_alimentacao) {
        const cl = dadosCct.clausulas.find((c) => /alimenta[çc][ãa]o|refei[çc][ãa]o/i.test(c.ementa || c.texto || c.clausula_titulo || ''));
        if (cl) {
          const m = (cl.ementa || cl.texto || cl.conteudo || '').match(/R\$\s*([\d.,]+)/i);
          if (m) { const v = parseFloat(m[1].replace(/\./g, '').replace(',', '.')); if (v > 0 && v < 100) caso.valor_aux_alimentacao = v; }
        }
      }
      if (!caso.cct_clausula_multa) {
        // "PENAS COMINATÓRIAS" é como a CCT de vigilância chama a multa normativa
        // — sem esse termo o find não achava a cláusula certa.
        const cl = dadosCct.clausulas.find((c) => /\bmulta\b|penalidade|cominat[óo]ria|descumprimento/i
          .test(`${c.clausula_titulo || ''} ${c.ementa || ''} ${c.texto || ''} ${c.conteudo || ''}`));
        if (cl) {
          // A API numera por extenso e parte o ordinal entre ref e título
          // ("CLÁUSULA SEPTAGÉSIMA" + "PRIMEIRA - PENAS COMINATÓRIAS"): sem ler os
          // dois juntos, a peça citava "a cláusula de penalidade" sem número.
          const n = numeroDaClausula(`${cl.clausula_ref || ''} ${cl.clausula_titulo || ''}`);
          caso.cct_clausula_multa = n ? `${n}ª` : (cl.clausula_ref || '');
        }
      }
    }
    // SALÁRIO-BASE. É a entrada mais importante da peça: dano moral (10x),
    // aviso, 13º, férias, FGTS, multas 467/477, desvio/acúmulo e hora normal
    // derivam dele. Duas peças reais saíram calculadas sobre o piso "chapado"
    // de PISOS_FALLBACK (R$ 1.699,23) quando o salário real era R$ 1.912,07 —
    // ~11% a menos em tudo, sem aviso nenhum. Agora: piso só vale se vier de
    // cláusula da CCT consultada, sempre com aviso; sem isso, é pendência.
    // Fora de SP: as teses e números próprios da CCT de vigilância de SP ficam
    // desligados até o jurídico definir (26/11/2026) — o advogado completa com a
    // CCT do estado. Ver regrasVigilanciaSP (shared/consultas.js).
    if (!emSP) {
      avisoCct.push(`CASO EM ${ufCaso}: aplicada a CCT de ${ufCaso} do banco de CCTs (a base conferida de SP NÃO foi usada). As teses do vigilante entram, mas percentuais e cláusulas são SÓ os lidos na CCT de ${ufCaso} (adicional de HE, 10 minutos, desvio, gratificação); o que ela não trouxe saiu "a apurar" ou pelo mínimo legal. CONFERIR cada percentual e cláusula na convenção de ${ufCaso}.`);
    }
    // Qual CCT a peça usou — vai para o caso (analise_json) e para a revisão.
    const cctAplicada = cctCadastrada
      ? { origem: 'base conferida', nome: cctCadastrada.nome, uf: 'SP', vigencia_inicio: cctCadastrada.vigencia_inicio || null }
      : dadosCct?.meta
        ? { origem: 'banco de CCTs', nome: dadosCct.meta.titulo, uf: dadosCct.meta.uf || dadosCct.uf || ufCaso || null, vigencia_inicio: dadosCct.meta.vigencia_inicio || null, vigencia_fim: dadosCct.meta.vigencia_fim || null, sindicato: dadosCct.meta.sindicato_laboral || null }
        : null;
    const avisosDados = [];
    if (cctAplicada) {
      const vig = [cctAplicada.vigencia_inicio, cctAplicada.vigencia_fim].filter(Boolean).join(' a ');
      avisosDados.push(`CCT usada (${cctAplicada.origem}): ${cctAplicada.nome || 'sem título'}${cctAplicada.uf ? ` — ${cctAplicada.uf}` : ''}${vig ? ` — vigência ${vig}` : ''}.`);
    }
    avisosDados.push(...avisoCct);
    if (caso.tem_doenca || caso.tem_estabilidade) {
      const inf = avaliarInfortunio(caso);
      if (inf.aviso) avisosDados.push(inf.aviso);
    }
    if (caso.desvio_descartado) {
      avisosDados.push(`Desvio de função NÃO pedido: a entrevista diz "${String(caso.desvio_descartado).trim().slice(0, 160)}", que é tese de porteiro/controlador, mas a função informada é vigilante. CONFERIR a função registrada na CTPS.`);
    }
    if (!caso.salario) {
      // Prioridade: o campo `pisos` da CCT cadastrada, curado por função. O valor
      // raspado da cláusula da API pegava o piso de outra função (vigilantes
      // saíram com R$ 1.703,91 em vez de R$ 2.271,74). A API vira reserva.
      const pisoBase = pisoDaBaseCct(cctCadastrada, caso.funcao);
      // 2ª fonte: tabela oficial de cálculo (exata, por cargo/UF/data) — só
      // quando a base curada não tem o piso. Entra antes do regex de cláusula,
      // que foi quem já pegou piso de outra função em peça real.
      const pisoTabela = pisoBase ? null : await pisoDaTabelaOficial({
        categoria: dadosCct?.categoria,
        uf: dadosCct?.uf,
        data_fato: dadosCct?.data_fato,
        funcao: caso.funcao,
        apiKey: secrets.get('CCT_API_KEY'),
      });
      const piso = (pisoBase || pisoTabela) ? null : (dadosCct ? extrairPisoCct(dadosCct, caso.funcao) : null);
      if (piso || pisoBase || pisoTabela) {
        const valor = pisoBase?.valor ?? pisoTabela?.valor ?? piso;
        const fonte = pisoBase
          ? `piso da CCT cadastrada (${pisoBase.chave})`
          : pisoTabela
            ? `tabela oficial de cálculo da CCT ${pisoTabela.uf} (cargo "${pisoTabela.cargo}")`
            : 'piso da CCT consultada';
        caso.salario = valor;
        caso.salario_origem = fonte;
        avisosDados.push(
          `Salário não informado no evento: adotado o ${fonte} (R$ ${Number(valor).toFixed(2).replace('.', ',')}). CONFIRMAR com holerite/CTPS antes de protocolar — todo o rol de pedidos depende deste valor.`
        );
      } else {
        caso.salario_origem = 'ausente';
        avisosDados.push(
          'Salário não informado no evento e piso não localizado (nem nas cláusulas da CCT consultada, nem na base de CCTs cadastradas): a peça está SEM base de cálculo. Preencher o salário antes de exportar.'
        );
      }
    } else if (caso.salario_origem_evento) {
      // Estimativa mantida no "Preencher dados": preserva a fonte e o alerta.
      caso.salario_origem = caso.salario_origem_evento;
      avisosDados.push(`Salário não informado na entrevista: mantido o valor do ${caso.salario_origem} (R$ ${Number(caso.salario).toFixed(2).replace('.', ',')}). CONFIRMAR com holerite/CTPS antes de protocolar.`);
    } else {
      caso.salario_origem = 'informado no evento';
    }
    const salarioConfiavel = caso.salario_origem === 'informado no evento';
    // Vigilância com folgas: VT/VA nas folgas são devidos (CCT) e não pagos
    const ehVig = /vigilante|vigil/i.test(caso.funcao || '');
    if (ehVig && caso.tem_ft) {
      caso.tem_vale_transporte = true;
      caso.tem_auxilio_alimentacao = true;
    }
    // ÚLTIMO recurso do auxílio-alimentação: a tabela por categoria. Só chega
    // aqui quem não teve valor no formulário, nem na base de CCTs cadastradas,
    // nem na cláusula consultada. Antes eram dois números fixos soltos no meio
    // do código (R$ 42 vigilância / R$ 23,30 demais) e o da vigilância entrava
    // SEM aviso nenhum; agora os três saem da tabela e sempre com aviso.
    if (caso.tem_auxilio_alimentacao && !caso.valor_aux_alimentacao) {
      const daTabela = auxAlimentacaoDaTabela(categoriaEnt);
      if (daTabela) {
        caso.valor_aux_alimentacao = daTabela;
        caso.valor_aux_alim_origem = `tabela por categoria (${categoriaEnt})`;
        avisosDados.push(
          `Auxílio-alimentação: valor não informado, ausente da base de CCTs cadastradas e não localizado na cláusula consultada — adotado R$ ${daTabela.toFixed(2).replace('.', ',')}/dia da tabela de ${categoriaEnt}. CONFERIR na CCT vigente.`
        );
      } else {
        avisosDados.push('Auxílio-alimentação: marcado como devido, mas sem valor no evento, na base de CCTs, na cláusula consultada nem na tabela — o item NÃO será liquidado no rol. Informar o valor antes de exportar.');
      }
    }
    // Rastreio da procedência, para a revisão saber de onde saiu cada número.
    if (caso.valor_aux_alimentacao && !caso.valor_aux_alim_origem) caso.valor_aux_alim_origem = 'informado no evento';
    if (caso.val_conducao && !caso.val_conducao_origem) caso.val_conducao_origem = 'informado no evento';
    if (dadosCct?.municipio_nao_filtrado) {
      avisosDados.push(`CCT: nenhuma cláusula encontrada para o município "${dadosCct.municipio}"; as cláusulas citadas vieram da busca por categoria, sem filtro territorial. CONFERIR a abrangência da convenção antes de protocolar.`);
    }
    // DATA DE RESCISÃO sem confirmação. Presumida na data da elaboração (contrato
    // sem fim informado) ou derivada do período — nos dois casos todo o cálculo
    // por tempo depende dela, e até aqui a peça saía sem aviso nenhum.
    if (caso.data_rescisao_presumida && !caso.continua_trabalhando) {
      avisosDados.push('Data de rescisão NÃO informada no evento e sem período de onde derivá-la: adotada a data da elaboração. CONFIRMAR o último dia trabalhado antes de protocolar — aviso, 13º, férias, FGTS e verbas por hora dependem desta data.');
    } else if (caso.data_rescisao_origem) {
      avisosDados.push(`Data de rescisão ${caso.data_rescisao_origem}.`);
    }
    if (caso.data_admissao && !/^\d{4}-\d{2}-\d{2}$/.test(String(caso.data_admissao))) {
      avisosDados.push(`Data de admissão em formato não reconhecido ("${String(caso.data_admissao).slice(0, 40)}"): as verbas por tempo de contrato NÃO foram calculadas. Corrigir a data na entrevista e reenviar.`);
    }
    if (caso.gratificacao_ignorada) {
      avisosDados.push(`Gratificação de função NÃO foi pedida: a tese é do vigilante-condutor (cl. 3º da CCT de vigilância) e a função aqui é "${caso.funcao || 'não informada'}". O evento mencionava: "${caso.gratificacao_ignorada}". Revisar se cabe outra verba.`);
    }

    // 5) Cálculo determinístico das verbas (usa a CCT já consultada para
    // corrigir cláusula/percentual de desvio/acúmulo/gratificação por categoria)
    const calculos = calcularVerbasCaso(caso, dadosCct);

    // 6) Flags para acender os capítulos da redação
    const flags = computeFlags(caso, caso, dadosReceita);

    // 7) Redação por IA dos capítulos ativos (uma chamada)
    let blocos = {};
    let especialistasUsados = [];
    let redacaoErro = null;
    let redacaoExcecao = false;
    try {
      const configs = await base44.asServiceRole.entities.EspecialistaConfig.filter({ ativo: true });
      // Peças de referência revisadas: até aqui este caminho não carregava
      // nenhuma, e a IA escrevia os capítulos sem nunca ter visto uma peça do
      // escritório — só a tela mandava referência. Falha na busca não pode
      // derrubar a geração: sem modelos, a redação segue como antes.
      let modelos = [];
      try {
        modelos = await base44.asServiceRole.entities.ModeloReferencia.filter({ ativo: true });
      } catch (e) {
        modelos = [];
      }
      const res = await redigirTesesIA({
        // cctCadastrada entra no grounding: é dela que saem os números de
        // cláusula conferidos. Sem isso a IA só via o retorno da API e, quando
        // o tema não vinha, inventava cláusula e termo aditivo inexistentes.
        caso, calculos, dadosCct, cctCadastrada, dados: flags, configs, modelos,
        invokeLLM: (r) => base44.asServiceRole.integrations.Core.InvokeLLM(r),
      });
      blocos = res.blocos || {};
      especialistasUsados = res.especialistasUsados || [];
      redacaoErro = res.erro || null;
      if (!Object.keys(blocos).length && !redacaoErro) redacaoErro = 'IA retornou 0 blocos (obj vazio ou sem campos esperados)';
      // Capítulo com envelope JSON cru, \n literal ou placeholder não resolvido
      // JAMAIS pode sair como peça pronta — já foi protocolado com
      // '{ "BLOCO_SUMULA_331": "..." }' impresso no meio do texto. Aqui o
      // capítulo defeituoso é DESCARTADO (o template tem fallback determinístico
      // para cada BLOCO_*) e a peça vai para revisão com o motivo registrado.
      const defeitos = problemasNosBlocos(blocos);
      if (defeitos.length) {
        for (const d of defeitos) {
          const campo = String(d).split(':')[0];
          if (campo && campo in blocos) delete blocos[campo];
        }
        redacaoErro = [redacaoErro, `capítulos descartados por defeito — ${defeitos.join(' | ')}`]
          .filter(Boolean).join(' | ');
      }
    } catch (e) {
      redacaoErro = e?.message || 'erro redação';
      redacaoExcecao = true;
    }

    // 7b) Falha da IA (limite mensal de integrações, timeout etc.) NÃO pode
    // apagar capítulos já redigidos numa geração anterior: em 17/11/2026 um
    // reprocessamento bateu o limite e 22 peças perderam dano moral, desvio e
    // multas sem cópia. Aqui, todo capítulo que a IA tentou e falhou (nomeado
    // no erro) volta da versão anterior; falha total restaura todos.
    let blocosMantidos = [];
    const blocosAnteriores = casoExistente?.analise_json?.blocos || {};
    if (redacaoErro && blocosAnteriores && typeof blocosAnteriores === 'object') {
      // Só exceção (a chamada inteira caiu) restaura tudo; "0 blocos" sem
      // exceção pode ser legítimo (nenhum tema se aplica, ou regra nova tirou
      // o tema, p.ex. desvio de vigilante) e não deve ressuscitar capítulo.
      const falhaTotal = redacaoExcecao || /limit of integrations|rate limit|timeout/i.test(String(redacaoErro));
      for (const [campo, texto] of Object.entries(blocosAnteriores)) {
        if (campo in blocos) continue;
        if (!texto || !String(texto).trim()) continue;
        if (falhaTotal || String(redacaoErro).includes(`${campo}:`)) {
          blocos[campo] = texto;
          blocosMantidos.push(campo);
        }
      }
      if (blocosMantidos.length) {
        redacaoErro = `${redacaoErro} | MANTIDA a redação da geração anterior em: ${blocosMantidos.join(', ')} (IA indisponível agora; reprocessar depois para atualizar)`;
      }
    }

    // 8) Atualiza a CasoTrabalhista com o resultado pronto
    const analiseJsonFinal = {
      origem: 'webhook',
      evento_id,
      origem_evento_id: origemEventoId,
      template_id: templateId,
      template_nome: petitionTemplate?.name || null,
      modelo_docx_url: petitionTemplate?.modelo_docx_url || null,
      caso,
      calculos,
      dadosReceita,
      dadosCep,
      cct_aplicada: cctAplicada,
      dadosCct: dadosCct ? {
        categoria: dadosCct.categoria,
        uf: dadosCct.uf || null,
        meta: dadosCct.meta,
        clausulas: (dadosCct.clausulas || []).slice(0, 12).map((c) => ({
          clausula_ref: c.clausula_ref, titulo: c.titulo, ementa: c.ementa, conteudo: c.conteudo, fonte_url: c.fonte_url,
        })),
      } : null,
      blocos,
      especialistasUsados,
      redacaoErro,
      gerado_em: new Date().toISOString(),
    };
    await base44.asServiceRole.entities.CasoTrabalhista.update(casoId, {
      status: 'gerado',
      analise_status: 'concluida',
      auditado_em: new Date().toISOString(),
      // A CasoTrabalhista é criada ANTES de o piso da CCT ser resolvido (o
      // salário só é adotado na etapa 7), então a coluna ficava com o null que
      // veio do evento para sempre — foi o que apareceu no caso do Aluizio, dando
      // a impressão de que o piso não tinha sido usado. A peça, montada a partir
      // de analise_json.caso, já usava o piso; a coluna é que ficava atrasada.
      salario: caso.salario || undefined,
      data_rescisao: caso.data_rescisao || undefined,
      analise_json: analiseJsonFinal,
    });

    // 8b) Espelha em Petition para a peca aparecer em "Minhas Peticoes" e
    // entrar no fluxo de revisao que o app ja tem.
    const dialetoOk = ehDialetoEntrevista(petitionTemplate);
    const avisos = [...avisosDados];
    if (!dialetoOk) {
      avisos.push(
        `O modelo "${petitionTemplate.name}" nao esta marcado como dialeto de entrevista ` +
        `(tag "blocos"). Se ele usa P01..P87, a peca sairia com tokens crus.`
      );
    }
    if (redacaoErro) avisos.push(`Redacao por IA: ${redacaoErro}`);
    // ADI 6.002 (regra FAV 27/11/2026): tabela L/E/S, pedidos sem valor,
    // vigência e alerta do sumaríssimo, para conferência do advogado.
    try {
      const soma = (calculos || []).reduce((s, c) => s + (c.foraDaCausa || /^Honorários/.test(c.item || '') ? 0 : (Number(c.valor) || 0)), 0);
      // Rito sempre ordinário (regra do Luis, 01/12/2026); dentro da alçada, só aviso.
      const rito = 'ordinário';
      const dentroAlcada = soma > 0 && soma <= 40 * salarioMinimoEm(new Date());
      const pedidosSemValor = [];
      if (caso.tem_pensao) pedidosSemValor.push('pensão mensal vitalícia');
      if ((calculos || []).some((c) => /a apurar/i.test(c.item || ''))) pedidosSemValor.push('10 minutos de descanso');
      avisos.push(...avisosAdi6002({ calculos, rito, dentroAlcada, pedidosSemValor }));
    } catch (e) {
      avisos.push(`ADI 6.002: falha ao montar a tabela de pedidos (${e?.message || e}).`);
    }
    // FOLGAS TRABALHADAS (módulo v1, 01/12/2026): variante, divisor, CCT, Súmula 444, bis in idem.
    try {
      avisos.push(...avisosFolgas(caso, calculos || [], { escala12x36: /12\s*x\s*36/i.test(String(caso.escala || '')) }));
    } catch (e) {
      avisos.push(`Folgas trabalhadas: falha ao montar os avisos (${e?.message || e}).`);
    }
    // VÍNCULO (módulo v2, 01/12/2026): checklist e alertas permanentes.
    if (caso.vinculo) {
      try {
        avisos.push(...avisosVinculo(caso, { calculos }));
      } catch (e) {
        avisos.push(`Vínculo: falha ao montar os avisos (${e?.message || e}).`);
      }
    }

    const ORDEM_BLOCOS = [
      ['BLOCO_ESPINHA_RESCISAO', 'DA MODALIDADE DE RESCISAO'],
      ['BLOCO_JORNADA', 'DA JORNADA DE TRABALHO'],
      ['BLOCO_ENQUADRAMENTO', 'DO ENQUADRAMENTO FUNCIONAL'],
      ['BLOCO_INSALUBRIDADE', 'DA INSALUBRIDADE'],
      ['BLOCO_DANO_MORAL', 'DO DANO MORAL'],
      ['BLOCO_SUMULA_331', 'DA RESPONSABILIDADE SUBSIDIARIA'],
      ['BLOCO_MULTAS_CONVENCIONAIS', 'DAS MULTAS CONVENCIONAIS'],
    ];
    const textoRedigido = ORDEM_BLOCOS
      .filter(([k]) => blocos?.[k] && String(blocos[k]).trim())
      .map(([k, titulo]) => `${titulo}\n\n${String(blocos[k]).trim()}`)
      .join('\n\n');

    const totalCausa = (calculos || [])
      .filter((c) => Number(c?.valor) > 0)
      .reduce((acc, c) => acc + Number(c.valor), 0);

    // Texto grande estoura o limite do campo generated_content — sobe como
    // .txt e guarda a URL (o PetitionView já resolve URLs http).
    let generatedContent = textoRedigido || undefined;
    if (generatedContent && generatedContent.length > 4000) {
      const file = new File([generatedContent], 'peticao.txt', { type: 'text/plain' });
      const { file_url } = await base44.asServiceRole.integrations.Core.UploadFile({ file });
      generatedContent = file_url;
    }

    let petitionId = petitionIdExistente || null;
    // Releitura tardia: o petition_id só é gravado no analise_json DEPOIS que a
    // Petition nasce, então um disparo concorrente que tenha passado pela trava
    // no começo ainda leria null aqui. Reler agora aproveita a Petition que ele
    // acabou de criar em vez de abrir uma segunda.
    if (!petitionId) {
      const casoAtual = await base44.asServiceRole.entities.CasoTrabalhista.get(casoId).catch(() => null);
      petitionId = casoAtual?.analise_json?.petition_id || null;
    }
    const vaiAtualizar = Boolean(petitionId);
    const petitionCampos = {
      title: `${caso.recl_nome || 'Reclamante'} x ${caso.recl1_nome || 'Reclamada'}`.slice(0, 200),
      case_type: 'trabalhista',
      claimant_name: caso.recl_nome || 'A PREENCHER',
      defendant_name: caso.recl1_nome || 'A PREENCHER',
      claimant_cpf: caso.recl_cpf || undefined,
      claimant_rg: caso.recl_rg || undefined,
      claimant_pis: caso.recl_pis || undefined,
      claimant_ctps: caso.recl_ctps || undefined,
      claimant_address: caso.recl_endereco || undefined,
      claimant_role: caso.funcao || undefined,
      grupo_funcao: grupoFuncao,
      defendant_cnpj: caso.recl1_cnpj || undefined,
      defendant_address: caso.recl1_logradouro || undefined,
      contract_start: caso.data_admissao || undefined,
      contract_end: caso.data_rescisao || undefined,
      salary: Number(caso.salario) || undefined,
      work_schedule: caso.jornada_horario || caso.escala || undefined,
      jurisdiction: caso.comarca_uf || undefined,
      estimated_value: totalCausa > 0 ? totalCausa : undefined,
      template_used: templateId || undefined,
      generated_content: generatedContent,
      additional_facts: avisos.length ? avisos.join(' | ') : undefined,
      // Sem dialeto confirmado, com falha de redacao ou com salario nao
      // confirmado nao afirmamos que esta pronta: vai para revisao explicita.
      status: (dialetoOk && !redacaoErro && salarioConfiavel && !caso.sem_cct) ? 'concluida' : 'revisao_necessaria',
    };
    try {
      if (vaiAtualizar) {
        await base44.asServiceRole.entities.Petition.update(petitionId, petitionCampos);
      } else {
        const petition = await base44.asServiceRole.entities.Petition.create(petitionCampos);
        petitionId = petition.id;
      }
      await base44.asServiceRole.entities.CasoTrabalhista.update(casoId, {
        analise_json: { ...analiseJsonFinal, petition_id: petitionId },
      });
    } catch (e) {
      avisos.push(`Falha ao ${vaiAtualizar ? 'atualizar' : 'criar'} a Petition: ${e?.message || e}`);
    }

    // 9) Marca o evento como processado
    await base44.asServiceRole.entities.WebhookEvento.update(evento_id, {
      status: 'processado',
      processado_em: new Date().toISOString(),
      erro_mensagem: avisos.length ? avisos.join(' | ') : undefined,
    });

    await espelhar(
      redacaoErro ? 'parcial' : 'sucesso',
      `${caso.recl_nome || 'Caso'}: inicial ${casoExistente ? 'refeita' : 'gerada'} — ${(calculos || []).filter((c) => c.valor != null).length} verbas calculadas, ${avisos.length} aviso(s) ao advogado.`,
      redacaoErro ? `Redação por IA: ${redacaoErro}` : null,
    );
    return Response.json({
      ok: true,
      caso_id: casoId,
      regenerado: Boolean(casoExistente),
      petition_id: petitionId,
      template: petitionTemplate.name,
      dialeto_entrevista: dialetoOk,
      blocos_redigidos: Object.keys(blocos).length,
      especialistas: especialistasUsados,
      calculos: (calculos || []).filter((c) => c.valor != null).length,
      avisos,
    });
  } catch (error) {
    // Libera a trava: um evento deixado em 'processando' bloquearia até o
    // reprocessamento legítimo do mesmo registro.
    if (clienteRef && eventoIdRef) {
      await clienteRef.asServiceRole.entities.WebhookEvento.update(eventoIdRef, {
        status: 'erro',
        erro_mensagem: `Falha na geração: ${error?.message || error}`,
        processado_em: new Date().toISOString(),
      }).catch(() => {});
    }
    await espelhar('erro', `${nomeCasoRef || 'Entrevista'}: falha na geração da inicial.`, error?.message || String(error));
    return Response.json({ error: error.message || 'erro interno' }, { status: 500 });
  }
}
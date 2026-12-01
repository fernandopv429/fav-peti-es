// PAINEL DE AGENTES (FAV Orchestrator) — 01/12/2026.
// O agente deste app é a geração automática da inicial a cada entrevista que
// chega do Fav Sales (workflow "Gerar peça ao receber entrevista" →
// gerarPecaWebhook). Cada rodada é espelhada no FAV Orchestrator do mesmo jeito
// que a rotina do Ploomes faz (registrar_execucao.py → publicar_no_orquestrador):
//   1. cria o AgentExecution (histórico);
//   2. atualiza o Agent (last_execution, status e totais).
// DELIBERADAMENTE SILENCIOSO: falha aqui nunca derruba a geração da peça — o
// orquestrador é só um espelho. Sem o segredo ORQUESTRADOR_TOKEN (token pessoal
// do Base44, cadastrado pelo administrador nos segredos do app) não faz nada.

export const ORQUESTRADOR_APP_ID = '6a286df55c8e1300a1671dac';
export const SLUG_AGENTE = 'juridico-iniciais';
const STATUS = { sucesso: 'success', parcial: 'partial', erro: 'error' };

export async function publicarNoOrquestrador({ token, appId = ORQUESTRADOR_APP_ID, inicio, status, resumo = null, erro = null, itens = 1 }) {
  if (!token) return { ok: false, motivo: 'sem ORQUESTRADOR_TOKEN' };
  const raiz = `https://base44.app/api/apps/${appId}/entities`;
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const comPrazo = (url, opts = {}) => {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 10000);
    return fetch(url, { ...opts, headers, signal: ctl.signal }).finally(() => clearTimeout(t));
  };
  try {
    const lista = await (await comPrazo(`${raiz}/Agent?limit=200`)).json();
    const agente = (Array.isArray(lista) ? lista : []).find((a) => a?.slug === SLUG_AGENTE);
    if (!agente) return { ok: false, motivo: `agente '${SLUG_AGENTE}' não cadastrado no orquestrador` };
    const ok = status === 'sucesso';
    const fim = new Date().toISOString();
    const exec = {
      agent_id: agente.id,
      status: STATUS[status] || 'error',
      started_at: inicio,
      finished_at: fim,
      duration_seconds: inicio ? Math.max(0, Math.round((Date.parse(fim) - Date.parse(inicio)) / 1000)) : null,
      items_processed: itens,
      items_success: ok || status === 'parcial' ? itens : 0,
      items_error: ok || status === 'parcial' ? 0 : itens,
      summary: resumo ? String(resumo).slice(0, 500) : null,
      error_message: erro ? String(erro).slice(0, 500) : null,
      ambiente: 'oficial',
    };
    const r = await comPrazo(`${raiz}/AgentExecution`, { method: 'POST', body: JSON.stringify(exec) });
    if (!r.ok) return { ok: false, motivo: `AgentExecution HTTP ${r.status}` };
    // Status do agente segue a última rodada (quem olha quer saber como está AGORA).
    const patch = {
      last_execution: fim,
      status: status === 'erro' ? 'erro' : 'ativo',
      total_processed: (agente.total_processed || 0) + itens,
      total_success: (agente.total_success || 0) + exec.items_success,
      total_errors: (agente.total_errors || 0) + exec.items_error,
    };
    const r2 = await comPrazo(`${raiz}/Agent/${agente.id}`, { method: 'PUT', body: JSON.stringify(patch) });
    return { ok: r2.ok, motivo: r2.ok ? '' : `Agent HTTP ${r2.status}` };
  } catch (e) {
    return { ok: false, motivo: `rede: ${e?.message || e}` };
  }
}

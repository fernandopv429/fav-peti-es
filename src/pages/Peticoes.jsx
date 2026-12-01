import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Inbox, Hourglass, BadgeCheck, Send, Search, Loader2, MoreHorizontal, Pencil, RefreshCw, ChevronDown, ChevronUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { base44 } from '@/api/base44Client';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useCasosWebhook } from '@/features/entrevista/useCasosWebhook';
import SeloCompletude from '@/features/entrevista/components/SeloCompletude';
import DadosEventoWebhook from '@/features/entrevista/components/DadosEventoWebhook';
import PreencherDadosCaso from '@/features/entrevista/components/PreencherDadosCaso';

// PETIÇÕES (01/12/2026): página inteira com abas e tabela no lugar das janelas
// que abriam por cima da tela (Fila, Aguardando dados, Revisadas, Protocoladas).
// Uma linha por caso; "Revisar/Abrir" leva à tela de Entrevistas com o caso
// aberto (/entrevista?caso=ID). Pedido do Luis: a janela era apertada, com
// cartões grandes e rolagem para o lado.
const ABAS = [
  { id: 'fila', label: 'Fila', icon: Inbox, vazio: 'Nenhuma petição pendente de revisão.' },
  { id: 'aguardando', label: 'Aguardando dados', icon: Hourglass, vazio: 'Nenhum caso parado por falta de dados.' },
  { id: 'revisadas', label: 'Revisadas', icon: BadgeCheck, vazio: 'Nenhuma petição com revisão confirmada.' },
  { id: 'protocoladas', label: 'Protocoladas', icon: Send, vazio: 'Nenhuma inicial marcada como protocolada.' },
];

const dataCurta = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—');
const diasDesde = (iso) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)) : null);

function cctDoCaso(c) {
  const a = c.analise_json || {};
  const cct = a.cct_aplicada || (a.dadosCct?.meta ? { nome: a.dadosCct.meta.titulo, uf: a.dadosCct.meta.uf || a.dadosCct.uf } : null);
  return cct?.nome ? `${cct.uf ? `${cct.uf} · ` : ''}${cct.nome}` : '';
}

export default function Peticoes() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const aba = ABAS.some((a) => a.id === params.get('aba')) ? params.get('aba') : 'fila';
  const { loading, naFila, gerando, revisadas, aguardando, protocoladas, recarregar } = useCasosWebhook({ intervaloMs: 15000 });
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState(null);
  const [preenchendo, setPreenchendo] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    base44.auth.me().then((u) => setIsAdmin(u?.role === 'admin')).catch(() => setIsAdmin(false));
  }, []);

  const listas = {
    fila: [...gerando, ...naFila],
    aguardando,
    revisadas,
    protocoladas,
  };
  const termo = busca.trim().toLowerCase();
  const digitos = termo.replace(/\D/g, '');
  const linhas = useMemo(() => {
    const base = listas[aba] || [];
    if (!termo) return base;
    return base.filter((c) => {
      const nome = `${c.recl_nome || ''} ${c.titulo || ''} ${c.recl1_nome || ''}`.toLowerCase();
      const cpf = (c.recl_cpf || '').replace(/\D/g, '');
      return nome.includes(termo) || (digitos && cpf.includes(digitos));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba, termo, naFila, gerando, revisadas, aguardando, protocoladas]);

  const trocarAba = (id) => { setParams({ aba: id }, { replace: true }); setAberto(null); };
  const abrirCaso = (c) => navigate(`/entrevista?caso=${c.id}`);

  const protocolar = async (c, marcar) => {
    if (!marcar && !window.confirm(`Desmarcar a inicial de ${c.recl_nome || 'reclamante'} como protocolada?`)) return;
    setOcupado(c.id);
    try {
      const eu = await base44.auth.me().catch(() => null);
      await base44.entities.CasoTrabalhista.update(c.id, marcar
        ? { protocolada: true, protocolada_em: new Date().toISOString(), protocolada_por: eu?.email || '' }
        : { protocolada: false, protocolada_em: '', protocolada_por: '' });
      toast.success(marcar ? 'Inicial marcada como protocolada.' : 'Marcação de protocolada retirada.');
      recarregar();
    } catch (e) {
      toast.error(e?.message || 'Não foi possível alterar a marcação.');
    } finally {
      setOcupado(null);
    }
  };

  const gerarPeca = async (c, { urgencia = false } = {}) => {
    const eventoId = c.analise_json?.evento_id;
    if (!eventoId) { toast.error('Este caso não tem o evento de origem.'); return; }
    if (!urgencia && !window.confirm(`Refazer a peça de ${c.recl_nome || 'reclamante'}? O texto atual sai da tela, mas o arquivo anterior fica guardado.`)) return;
    setOcupado(c.id);
    const t = toast.loading(`${urgencia ? 'Gerando' : 'Refazendo'} a peça de ${c.recl_nome || 'reclamante'}…`);
    try {
      const r = await base44.functions.invoke('gerarPecaWebhook', { evento_id: eventoId, forcar: true, ...(urgencia ? { gerar_mesmo_assim: true } : {}) });
      if (r?.data?.error) throw new Error(r.data.error);
      toast.success(urgencia ? 'Peça gerada com pendências. Ela está na Fila.' : 'Peça refeita.', { id: t });
      recarregar();
    } catch (e) {
      toast.error(e?.message || 'Não foi possível gerar a peça.', { id: t });
    } finally {
      setOcupado(null);
    }
  };

  const btn = 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-border bg-card hover:bg-muted transition-colors disabled:opacity-50';
  const btnPrim = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-primary text-primary-foreground hover:brightness-95 disabled:opacity-50';

  return (
    <div className="px-4 lg:px-8 py-5 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h1 className="text-lg font-semibold">Petições</h1>
          <p className="text-xs text-muted-foreground">Iniciais geradas a partir das entrevistas do Fav Sales.</p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Pesquisar por nome, CPF ou reclamada"
            className="w-full pl-8 pr-3 py-2 text-sm border border-border rounded-lg bg-card focus:outline-none focus:border-primary"
          />
        </div>
      </div>

      {/* Abas */}
      <div className="flex gap-1 border-b border-border overflow-x-auto no-scrollbar mb-3">
        {ABAS.map((a) => {
          const Icone = a.icon;
          const n = (listas[a.id] || []).length;
          const ativa = a.id === aba;
          return (
            <button
              key={a.id}
              onClick={() => trocarAba(a.id)}
              className={`flex items-center gap-1.5 px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors ${
                ativa ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icone className={`h-4 w-4 ${a.id === 'aguardando' && n > 0 ? 'text-destructive' : ''}`} />
              {a.label}
              <span className={`text-xs ${ativa ? 'text-foreground' : 'text-muted-foreground'}`}>{n}</span>
            </button>
          );
        })}
      </div>

      {aba === 'aguardando' && (
        <p className="text-xs text-muted-foreground mb-3">
          A peça destes casos não foi gerada porque a entrevista chegou sem dados essenciais. Complete em "Preencher dados" ou aguarde o comercial completar no Fav Sales.
        </p>
      )}

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : linhas.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground py-16">
          {termo ? 'Nenhuma petição encontrada para esta busca.' : ABAS.find((a) => a.id === aba).vazio}
        </p>
      ) : (
        <div className="border border-border rounded-lg bg-card overflow-hidden">
          <table className="w-full text-sm table-fixed">
            <thead className="bg-muted/50 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left font-medium px-3 py-2">Reclamante</th>
                <th className="text-left font-medium px-3 py-2 hidden md:table-cell">Reclamada</th>
                <th className="text-left font-medium px-3 py-2 hidden xl:table-cell">CCT</th>
                <th className="text-left font-medium px-3 py-2 w-24 hidden sm:table-cell">{aba === 'protocoladas' ? 'Protocolada' : 'Recebida'}</th>
                <th className="text-left font-medium px-3 py-2 w-44 hidden lg:table-cell">Situação</th>
                <th className="text-right font-medium px-3 py-2 w-56">Ações</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((c) => {
                const gerandoPeca = c.status === 'em_analise';
                const eventoId = c.analise_json?.evento_id;
                const expandido = aberto === c.id;
                const pend = c.analise_json?.pendencias_dados || [];
                const dias = diasDesde(c.analise_json?.aguardando_desde || c.updated_date);
                return (
                  <React.Fragment key={c.id}>
                    <tr className="border-t border-border align-middle hover:bg-muted/30">
                      <td className="px-3 py-2.5 min-w-0">
                        <p className="font-medium truncate" title={c.recl_nome || c.titulo}>{c.recl_nome || c.titulo || '(sem nome)'}</p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {c.recl_cpf ? `CPF ${c.recl_cpf}` : ''}
                          <span className="md:hidden">{c.recl1_nome ? ` · ${c.recl1_nome}` : ''}</span>
                        </p>
                      </td>
                      <td className="px-3 py-2.5 hidden md:table-cell">
                        <p className="truncate" title={c.recl1_nome}>{c.recl1_nome || '—'}</p>
                      </td>
                      <td className="px-3 py-2.5 hidden xl:table-cell">
                        <p className="text-[11px] text-muted-foreground truncate" title={cctDoCaso(c)}>{cctDoCaso(c) || '—'}</p>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground hidden sm:table-cell">
                        {dataCurta(aba === 'protocoladas' ? (c.protocolada_em || c.updated_date) : c.created_date)}
                      </td>
                      <td className="px-3 py-2.5 hidden lg:table-cell">
                        {gerandoPeca ? (
                          <span className="inline-flex items-center gap-1 text-xs text-primary-ink"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Gerando…</span>
                        ) : aba === 'aguardando' ? (
                          <span className="text-[11px] text-destructive" title={pend.join(', ')}>
                            {pend.length ? `Falta: ${pend.slice(0, 2).join(', ')}${pend.length > 2 ? '…' : ''}` : 'Dados incompletos'}
                            {dias != null ? ` · ${dias}d` : ''}
                          </span>
                        ) : (
                          <SeloCompletude analise={c.analise_json} />
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          {aba === 'aguardando' ? (
                            <>
                              <button className={btnPrim} onClick={() => setPreenchendo(c)}>Preencher dados</button>
                              <button className={btn} disabled={ocupado === c.id} onClick={() => gerarPeca(c, { urgencia: true })} title="Para urgências: gera a peça agora, com as pendências marcadas">
                                {ocupado === c.id ? 'Gerando…' : 'Gerar mesmo assim'}
                              </button>
                            </>
                          ) : (
                            <>
                              {!gerandoPeca && (
                                <button className={aba === 'fila' ? btnPrim : btn} onClick={() => abrirCaso(c)}>
                                  {aba === 'fila' ? 'Revisar' : 'Abrir'}
                                </button>
                              )}
                              {!gerandoPeca && (
                                <button
                                  className={btn}
                                  disabled={ocupado === c.id}
                                  onClick={() => protocolar(c, !c.protocolada)}
                                  title={c.protocolada ? 'Desfazer a marcação' : 'Separa esta inicial na aba Protocoladas'}
                                >
                                  <Send className="h-3.5 w-3.5" />
                                  <span className="hidden sm:inline">{c.protocolada ? 'Desmarcar' : 'Protocolada'}</span>
                                </button>
                              )}
                            </>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button className="p-1.5 rounded-md hover:bg-muted text-muted-foreground" aria-label="Mais ações">
                                <MoreHorizontal className="h-4 w-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {eventoId && (
                                <DropdownMenuItem onClick={() => setAberto(expandido ? null : c.id)}>
                                  {expandido ? <ChevronUp className="h-3.5 w-3.5 mr-2" /> : <ChevronDown className="h-3.5 w-3.5 mr-2" />}
                                  {expandido ? 'Ocultar dados recebidos' : 'Ver dados recebidos'}
                                </DropdownMenuItem>
                              )}
                              {eventoId && !gerandoPeca && aba !== 'aguardando' && (
                                <DropdownMenuItem onClick={() => setPreenchendo(c)}>
                                  <Pencil className="h-3.5 w-3.5 mr-2" /> Editar dados
                                </DropdownMenuItem>
                              )}
                              {isAdmin && eventoId && !gerandoPeca && aba !== 'aguardando' && (
                                <DropdownMenuItem onClick={() => gerarPeca(c)}>
                                  <RefreshCw className="h-3.5 w-3.5 mr-2" /> Refazer peça
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                    {expandido && eventoId && (
                      <tr className="border-t border-border bg-muted/20">
                        <td colSpan={6} className="px-3 py-3"><DadosEventoWebhook eventoId={eventoId} /></td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <PreencherDadosCaso caso={preenchendo} onClose={() => setPreenchendo(null)} onSalvo={recarregar} />
    </div>
  );
}

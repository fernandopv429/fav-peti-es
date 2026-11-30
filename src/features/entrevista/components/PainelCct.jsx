import React from 'react';
import { Scale, ExternalLink, AlertTriangle } from 'lucide-react';

const fmt = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');

// Painel lateral da revisão: qual CCT a peça usou e as cláusulas consultadas.
export default function PainelCct({ analise }) {
  const aj = analise || {};
  const meta = aj.dadosCct?.meta || {};
  const cct = aj.cct_aplicada
    || (meta.titulo ? { origem: 'banco de CCTs', nome: meta.titulo, uf: meta.uf || aj.dadosCct?.uf, vigencia_inicio: meta.vigencia_inicio, vigencia_fim: meta.vigencia_fim, sindicato: meta.sindicato_laboral } : null);
  const clausulas = aj.dadosCct?.clausulas || [];
  const vig = cct ? [fmt(cct.vigencia_inicio), fmt(cct.vigencia_fim)].filter(Boolean).join(' a ') : '';

  return (
    <aside className="hidden lg:flex flex-col w-72 flex-shrink-0 border-l border-border bg-card overflow-y-auto">
      <div className="px-4 py-3 border-b border-border flex items-center gap-2">
        <Scale className="w-4 h-4 text-primary-ink" />
        <p className="text-sm font-semibold">CCT em uso</p>
      </div>
      {cct ? (
        <div className="px-4 py-3 space-y-2 text-xs">
          <p className="font-medium text-foreground leading-snug">{cct.nome || 'Sem título'}</p>
          {cct.sindicato && <p className="text-muted-foreground">{cct.sindicato}</p>}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-muted-foreground">
            {cct.uf && (<><dt>Estado</dt><dd className="text-foreground">{cct.uf}</dd></>)}
            {vig && (<><dt>Vigência</dt><dd className="text-foreground">{vig}</dd></>)}
            {aj.dadosCct?.categoria && (<><dt>Categoria</dt><dd className="text-foreground">{aj.dadosCct.categoria}</dd></>)}
            {cct.origem && (<><dt>Fonte</dt><dd className="text-foreground">{cct.origem}</dd></>)}
          </dl>
        </div>
      ) : (
        <div className="px-4 py-3 text-xs text-muted-foreground flex gap-2">
          <AlertTriangle className="w-4 h-4 text-warning flex-shrink-0" />
          <span>Nenhuma CCT foi encontrada para este caso. Os capítulos que dependem da convenção precisam de redação manual.</span>
        </div>
      )}
      {clausulas.length > 0 && (
        <div className="px-4 py-3 border-t border-border space-y-2">
          <p className="label-caps">Cláusulas consultadas</p>
          {clausulas.map((c, i) => (
            <div key={i} className="text-xs">
              <p className="font-medium text-foreground">{c.clausula_ref || 'Cláusula'}{c.titulo ? ` · ${c.titulo}` : ''}</p>
              {c.ementa && <p className="text-muted-foreground line-clamp-3">{c.ementa}</p>}
              {c.fonte_url && (
                <a href={c.fonte_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary-ink hover:underline">
                  Ver fonte <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
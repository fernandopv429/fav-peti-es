import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { secrets } from 'base44:runtime';

// Envia ao sistema externo (formulário FAV) a aprovação/reprovação de uma
// entrevista já revisada aqui. Aceita `entrevista_id` direto ou `caso_id`
// (CasoTrabalhista) — neste caso o id da entrevista é o origem_evento_id.
const URL_EXTERNA = 'https://formulariofav.base44.app/functions/atualizarAprovacaoEntrevista';

export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ erro: 'Unauthorized' }, { status: 401 });

    const { entrevista_id, caso_id, status, motivo } = await req.json();

    if (status !== 'aprovado' && status !== 'reprovado') {
      return Response.json({ erro: "status deve ser 'aprovado' ou 'reprovado'" }, { status: 400 });
    }
    if (status === 'reprovado' && !String(motivo || '').trim()) {
      return Response.json({ erro: 'motivo é obrigatório quando reprovado' }, { status: 400 });
    }

    let idEntrevista = entrevista_id;
    let caso = null;
    if (caso_id) {
      caso = await base44.entities.CasoTrabalhista.get(caso_id);
      if (!idEntrevista) idEntrevista = caso?.origem_evento_id;
    }

    // Tenta enviar ao Fav Sales. Falha no envio NÃO impede o registro local:
    // o endereço externo está fora do ar (30/11/2026) e a aprovação fica salva
    // no caso, marcada como não enviada, para reenvio depois.
    let enviado = false;
    let erroEnvio = '';
    let dados = null;
    if (idEntrevista) {
      const body = { entrevista_id: idEntrevista, status };
      if (motivo) body.motivo = motivo;
      try {
        const res = await fetch(URL_EXTERNA, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': secrets.get('APROVACAO_API_KEY') },
          body: JSON.stringify(body),
        });
        const texto = await res.text();
        try { dados = JSON.parse(texto); } catch { dados = { resposta: texto }; }
        enviado = res.ok;
        if (!res.ok) erroEnvio = `sistema externo respondeu ${res.status}`;
      } catch (e) {
        erroEnvio = e.message;
      }
    } else {
      erroEnvio = 'id da entrevista não encontrado no caso';
    }

    if (caso) {
      await base44.entities.CasoTrabalhista.update(caso.id, {
        analise_json: {
          ...(caso.analise_json || {}),
          aprovacao: {
            status,
            motivo: motivo || null,
            por: user.email,
            em: new Date().toISOString(),
            enviado_fav_sales: enviado,
            erro_envio: erroEnvio || null,
          },
        },
      });
    } else if (!enviado) {
      return Response.json({ erro: erroEnvio, detalhe: dados }, { status: 502 });
    }

    return Response.json({ ok: true, enviado, erro_envio: erroEnvio || null, entrevista_id: idEntrevista, status });
  } catch (error) {
    return Response.json({ erro: error.message }, { status: 500 });
  }
}
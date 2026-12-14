// Funções puras de avaliação: não chamam a API e podem ser testadas sem chave.

const TOPICOS_DE_ESPECIFICACAO = new Set(['especificacao', 'medida', 'compatibilidade', 'marca', 'outro']);

export function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/(\d)\s+(kv|kg|ml|mm|cv|hz|v|g|l|m)(?![a-z0-9])/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function escaparRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Procura o termo como palavra inteira (ou sequência de palavras) no texto já normalizado.
export function contemTermo(textoNormalizado, termo) {
  const t = normalizar(termo);
  if (!t) return false;
  return new RegExp(`(?<![a-z0-9])${escaparRegExp(t)}(?![a-z0-9])`).test(textoNormalizado);
}

function textoDoItem(item) {
  const partes = [item.descricao, ...item.especificacoes.map((e) => `${e.nome} ${e.valor}`)];
  return normalizar(partes.join(' | '));
}

// O número pode vir colado à unidade ("12m", "50kg"), mas não pode ser parte de outro número.
function quantidadeAparece(textoPedido, quantidade) {
  const t = normalizar(textoPedido);
  const formas = new Set([String(quantidade), String(quantidade).replace('.', ',')]);
  return [...formas].some((q) =>
    new RegExp(`(?<![0-9])(?<![0-9][.,])${escaparRegExp(q)}(?![0-9])(?![.,][0-9])`).test(t)
  );
}

export function avaliarCaso(caso, pedido) {
  const esperado = caso.esperado;
  const textoNorm = normalizar(caso.texto);
  const itensObtidos = pedido.itens;
  const usados = new Set();

  // 1) Itens e quantidades
  const detalheItens = esperado.itens.map((exp) => {
    const idx = itensObtidos.findIndex(
      (it, i) => !usados.has(i) && exp.chaves.every((k) => contemTermo(normalizar(it.descricao), k))
    );
    if (idx === -1) {
      return { chaves: exp.chaves, achou: false, quantidadeEsperada: exp.quantidade, quantidadeOk: false, quantidadeAssumida: false };
    }
    usados.add(idx);
    const it = itensObtidos[idx];
    const esperaQuantidade = exp.quantidade !== null && exp.quantidade !== undefined;
    let quantidadeOk;
    let quantidadeAssumida = false;
    if (esperaQuantidade) {
      quantidadeOk = it.quantidadeInformada === true && it.quantidade === exp.quantidade;
    } else {
      quantidadeOk = it.quantidadeInformada === false;
      quantidadeAssumida = it.quantidadeInformada === true;
    }
    return { chaves: exp.chaves, achou: true, quantidadeEsperada: exp.quantidade, quantidadeObtida: it.quantidade, quantidadeOk, quantidadeAssumida };
  });
  const itensExtras = itensObtidos.length - usados.size;

  // 2) Perguntas
  const perguntasEspec = pedido.perguntas.filter((p) => TOPICOS_DE_ESPECIFICACAO.has(p.topico));
  const textoPerguntas = normalizar(pedido.perguntas.map((p) => p.texto).join(' | '));
  const topicosCobertos = (esperado.topicos ?? []).filter((grupo) => grupo.some((k) => contemTermo(textoPerguntas, k)));
  const perguntouEspec = perguntasEspec.length > 0;
  const perguntaDesnecessaria = esperado.perguntarEspecificacao === false && perguntouEspec;

  // 3) Especificações inventadas
  const semLastro = [];
  for (const it of itensObtidos) {
    for (const e of it.especificacoes) {
      if (e.origem === 'texto') {
        const trecho = normalizar(e.trecho);
        if (!trecho || !textoNorm.includes(trecho)) {
          semLastro.push(`${it.descricao}: ${e.nome} = ${e.valor} (trecho “${e.trecho}” não está no pedido)`);
        }
      }
    }
    if (it.quantidadeInformada && !quantidadeAparece(caso.texto, it.quantidade)) {
      semLastro.push(`${it.descricao}: quantidade ${it.quantidade} não está no pedido`);
    }
  }
  const proibidosEncontrados = [];
  for (const it of itensObtidos) {
    const t = textoDoItem(it);
    for (const termo of esperado.proibidos ?? []) {
      if (contemTermo(t, termo)) proibidosEncontrados.push(`${it.descricao}: contém “${termo}”`);
    }
  }
  const inventadas = [...semLastro, ...proibidosEncontrados];

  // 4) Entrega
  const entregaCitada = esperado.entregaContem ? contemTermo(textoNorm, esperado.entregaContem) : false;
  const entregaInventada = !entregaCitada && normalizar(pedido.entregaLocal) !== '';
  const entregaOk = esperado.entregaContem
    ? contemTermo(normalizar(pedido.entregaLocal), esperado.entregaContem)
    : !entregaInventada;

  const itensAchados = detalheItens.filter((d) => d.achou).length;
  const quantidadesOk = detalheItens.filter((d) => d.quantidadeOk).length;
  const quantidadesAssumidas = detalheItens.filter((d) => d.quantidadeAssumida).length;

  const motivos = [];
  if (itensAchados < esperado.itens.length) motivos.push('item esperado não encontrado');
  if (quantidadesOk < esperado.itens.length) motivos.push('quantidade incorreta ou assumida');
  if (inventadas.length > 0) motivos.push('especificação inventada ou proibida');
  if (!entregaOk) motivos.push('entrega incorreta');
  if (esperado.perguntarEspecificacao && !perguntouEspec) motivos.push('não perguntou o que faltava');

  return {
    id: caso.id,
    aprovado: motivos.length === 0,
    motivos,
    itens: { esperados: esperado.itens.length, achados: itensAchados, extras: itensExtras, detalhe: detalheItens },
    quantidades: { esperadas: esperado.itens.length, corretas: quantidadesOk, assumidas: quantidadesAssumidas },
    perguntas: {
      total: pedido.perguntas.length,
      deEspecificacao: perguntasEspec.length,
      esperavaPerguntarEspecificacao: esperado.perguntarEspecificacao,
      perguntouEspecificacao: perguntouEspec,
      desnecessaria: perguntaDesnecessaria,
      topicosEsperados: (esperado.topicos ?? []).length,
      topicosCobertos: topicosCobertos.length
    },
    inventadas: { total: inventadas.length, semLastro, proibidos: proibidosEncontrados },
    entrega: { inventada: entregaInventada, ok: entregaOk }
  };
}

export function resumirAvaliacoes(avaliacoes) {
  const soma = (f) => avaliacoes.reduce((a, x) => a + f(x), 0);
  const n = avaliacoes.length;
  const exigiamPergunta = avaliacoes.filter((a) => a.perguntas.esperavaPerguntarEspecificacao);
  return {
    casos: n,
    aprovados: avaliacoes.filter((a) => a.aprovado).length,
    itens: { esperados: soma((a) => a.itens.esperados), achados: soma((a) => a.itens.achados), extras: soma((a) => a.itens.extras) },
    quantidades: { esperadas: soma((a) => a.quantidades.esperadas), corretas: soma((a) => a.quantidades.corretas), assumidas: soma((a) => a.quantidades.assumidas) },
    inventadas: soma((a) => a.inventadas.total),
    casosComInventada: avaliacoes.filter((a) => a.inventadas.total > 0).length,
    perguntas: {
      casosQueExigiam: exigiamPergunta.length,
      casosQuePerguntaram: exigiamPergunta.filter((a) => a.perguntas.perguntouEspecificacao).length,
      desnecessarias: soma((a) => (a.perguntas.desnecessaria ? 1 : 0)),
      topicosEsperados: soma((a) => a.perguntas.topicosEsperados),
      topicosCobertos: soma((a) => a.perguntas.topicosCobertos)
    },
    entregaInventada: soma((a) => (a.entrega.inventada ? 1 : 0))
  };
}

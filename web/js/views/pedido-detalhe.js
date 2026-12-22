import { h, limpar, dataHora, numero } from '../util.js';
import { blocoDeErro, selo } from '../ui.js';
import { STATUS_PEDIDO, TOPICOS, rotulo } from '../rotulos.js';

export async function telaPedidoDetalhe({ api, raiz, params }) {
  limpar(raiz);
  let p;
  try {
    p = await api.chamar('GET', `/api/pedidos/${params.id}`);
  } catch (e) {
    if (e.status === 401) throw e;
    raiz.append(h('h1', {}, 'Pedido'), blocoDeErro(e), h('p', {}, h('a', { href: '#/pedidos' }, 'Voltar para os pedidos')));
    return;
  }

  const itens = h('table', {},
    h('caption', {}, 'Itens do pedido'),
    h('thead', {}, h('tr', {}, ['#', 'Descrição', 'Quantidade', 'Especificações', 'Faltando'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, p.itens.map((i) => h('tr', {},
      h('th', { scope: 'row' }, i.posicao),
      h('td', {}, i.descricao),
      h('td', {}, i.quantidadeInformada ? `${numero(i.quantidade)} ${i.unidade}`.trim() : selo('não informada', 'aviso')),
      h('td', {}, i.especificacoes.length
        ? h('ul', { class: 'sem-marcador' }, i.especificacoes.map((e) => h('li', {}, `${e.nome}: ${e.valor} `, selo(e.origem === 'texto' ? 'do texto' : 'inferido', e.origem === 'texto' ? 'ok' : 'aviso'))))
        : '—'),
      h('td', {}, i.faltando.length ? i.faltando.join(', ') : '—')))));

  const perguntas = p.perguntas.length
    ? h('ul', {}, p.perguntas.map((q) => h('li', {},
      h('strong', {}, `${rotulo(TOPICOS, q.topico)}: `), q.texto, ' ',
      q.resposta ? h('em', {}, `Resposta: ${q.resposta}`) : selo('sem resposta', 'aviso'))))
    : h('p', { class: 'vazio' }, 'Nenhuma pergunta.');

  raiz.append(
    h('p', {}, h('a', { href: '#/pedidos' }, '← Pedidos')),
    h('h1', {}, `Pedido #${p.id}`),
    h('p', {}, selo(rotulo(STATUS_PEDIDO, p.status), p.status === 'encerrado' ? 'ok' : 'neutro')),
    h('dl', { class: 'dados' },
      h('dt', {}, 'Texto original'), h('dd', {}, p.textoOriginal),
      h('dt', {}, 'Entrega'), h('dd', {}, p.entregaLocal || 'não informada'),
      h('dt', {}, 'Prazo'), h('dd', {}, p.prazo || 'não informado'),
      h('dt', {}, 'Criado'), h('dd', {}, `${dataHora(p.criadoEm)}${p.criadoPor ? ` por ${p.criadoPor}` : ''}`),
      h('dt', {}, 'Aprovado'), h('dd', {}, p.aprovadoPor ? `${dataHora(p.aprovadoEm)} por ${p.aprovadoPor}` : 'ainda não')),
    h('div', { class: 'tabela-rolavel' }, itens),
    h('h2', {}, 'Perguntas'), perguntas,
    p.avisos.length ? h('div', {}, h('h2', {}, 'Avisos'), h('ul', {}, p.avisos.map((a) => h('li', {}, a)))) : null);
}

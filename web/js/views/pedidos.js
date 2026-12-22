import { h, limpar, dataHora, limitar } from '../util.js';
import { blocoDeErro, selecao, selo } from '../ui.js';
import { STATUS_PEDIDO, rotulo } from '../rotulos.js';

const TIPO_SELO = { interpretado: 'neutro', aprovado: 'aviso', enviado: 'aviso', comparado: 'aviso', encerrado: 'ok', cancelado: 'erro' };

export async function telaPedidos({ api, raiz }) {
  limpar(raiz);
  const mensagem = h('div', {});
  const lista = h('div', { class: 'tabela-rolavel' });
  raiz.append(
    h('h1', {}, 'Pedidos'),
    h('div', { class: 'filtros' },
      selecao('filtro-status-pedido', 'Status', STATUS_PEDIDO, { vazio: 'Todos' }),
      h('a', { class: 'botao', href: '#/pedidos/novo' }, 'Novo pedido')),
    mensagem, lista);

  async function carregar() {
    limpar(mensagem);
    limpar(lista);
    const status = raiz.querySelector('#filtro-status-pedido').value;
    try {
      const r = await api.chamar('GET', `/api/pedidos${status ? `?status=${encodeURIComponent(status)}` : ''}`);
      if (r.pedidos.length === 0) {
        lista.append(h('p', { class: 'vazio' }, 'Nenhum pedido ainda. Use “Novo pedido” para criar o primeiro.'));
        return;
      }
      lista.append(h('table', {},
        h('caption', {}, `${r.total} pedido(s), do mais recente ao mais antigo`),
        h('thead', {}, h('tr', {}, ['Nº', 'Status', 'Pedido', 'Itens', 'Criado em'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, r.pedidos.map((p) => h('tr', {},
          h('th', { scope: 'row' }, h('a', { href: `#/pedidos/${p.id}` }, `#${p.id}`)),
          h('td', {}, selo(rotulo(STATUS_PEDIDO, p.status), TIPO_SELO[p.status] ?? 'neutro')),
          h('td', {}, limitar(p.texto, 90)),
          h('td', {}, p.itens),
          h('td', {}, dataHora(p.criadoEm)))))));
    } catch (e) {
      if (e.status === 401) throw e;
      mensagem.append(blocoDeErro(e));
    }
  }

  raiz.querySelector('#filtro-status-pedido').addEventListener('change', carregar);
  await carregar();
}

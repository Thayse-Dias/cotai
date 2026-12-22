import { h, limpar } from './util.js';

// Uma linha de detalhe de erro pode vir como texto, { campo, mensagem } ou { posicao, descricao }.
function textoDoDetalhe(d) {
  if (typeof d === 'string') return d;
  if (d && d.campo) return `${d.campo}: ${d.mensagem}`;
  if (d && d.posicao !== undefined) return `Item ${d.posicao}: ${d.descricao}`;
  return JSON.stringify(d);
}

export function blocoDeErro(erro) {
  const detalhes = Array.isArray(erro?.detalhes) ? erro.detalhes : [];
  return h('div', { class: 'erro', role: 'alert' },
    h('p', {}, erro?.message ?? 'Algo deu errado.'),
    detalhes.length ? h('ul', {}, detalhes.map((d) => h('li', {}, textoDoDetalhe(d)))) : null);
}

// Mostra uma mensagem na região "viva" da página, que leitores de tela anunciam.
export function avisar(texto) {
  const regiao = document.getElementById('avisos');
  if (regiao) {
    limpar(regiao);
    regiao.append(document.createTextNode(texto));
  }
}

export function selecao(id, rotulo, opcoes, { valor = '', vazio = null } = {}) {
  const select = h('select', { id, name: id },
    vazio !== null ? h('option', { value: '' }, vazio) : null,
    Object.entries(opcoes).map(([v, t]) => h('option', { value: v, selected: v === valor }, t)));
  return h('div', { class: 'campo' }, h('label', { for: id }, rotulo), select);
}

export function selo(texto, tipo) {
  return h('span', { class: `selo selo-${tipo}` }, texto);
}

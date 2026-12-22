import { h, limpar } from '../util.js';
import { blocoDeErro } from '../ui.js';
import { EXEMPLOS } from '../exemplos.js';

export async function telaPedidoNovo({ api, raiz, navegar }) {
  limpar(raiz);
  const erro = h('div', { id: 'erro-pedido' });
  const texto = h('textarea', { id: 'texto', name: 'texto', rows: 3, maxlength: 4000, required: true });
  const nome = h('input', { id: 'criado-por', name: 'criadoPor', type: 'text', maxlength: 100, autocomplete: 'name' });
  const json = h('textarea', { id: 'interpretacao', name: 'interpretacao', rows: 12, spellcheck: 'false' });
  const botao = h('button', { type: 'submit' }, 'Criar pedido');

  const exemplos = h('div', { class: 'acoes', role: 'group', 'aria-label': 'Exemplos prontos' },
    EXEMPLOS.map((ex) => h('button', {
      type: 'button', class: 'secundario',
      onclick: () => { texto.value = ex.texto; json.value = JSON.stringify(ex.interpretacao, null, 2); }
    }, ex.rotulo)));

  const form = h('form', { class: 'formulario', novalidate: true },
    h('div', { class: 'campo' },
      h('label', { for: 'texto' }, 'Pedido (como você escreveria no WhatsApp)'), texto),
    h('div', { class: 'campo' }, h('label', { for: 'criado-por' }, 'Seu nome (opcional, fica no registro)'), nome),
    h('p', { class: 'ajuda' }, 'Sem crédito na IA, use um exemplo pronto: ele já traz a interpretação estruturada que a IA devolveria.'),
    exemplos,
    h('details', {},
      h('summary', {}, 'Interpretação estruturada (JSON)'),
      h('div', { class: 'campo' },
        h('label', { for: 'interpretacao' }, 'Deixe vazio para pedir à IA que interprete o texto'), json)),
    erro, botao);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    limpar(erro);
    const corpo = { texto: texto.value.trim() };
    if (!corpo.texto) { erro.append(blocoDeErro({ message: 'Informe o texto do pedido.' })); texto.focus(); return; }
    if (json.value.trim()) {
      try {
        corpo.interpretacao = JSON.parse(json.value);
      } catch (e) {
        erro.append(blocoDeErro({ message: `A interpretação não é um JSON válido: ${e.message}` }));
        return;
      }
    }
    if (nome.value.trim()) corpo.criadoPor = nome.value.trim();

    botao.disabled = true;
    try {
      const pedido = await api.chamar('POST', '/api/pedidos', corpo);
      navegar(`#/pedidos/${pedido.id}`);
    } catch (e) {
      if (e.status === 401) throw e;
      erro.append(blocoDeErro(e));
    } finally {
      botao.disabled = false;
    }
  });

  raiz.append(h('h1', {}, 'Novo pedido'), form);
}

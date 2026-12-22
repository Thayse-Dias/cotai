import { h, limpar } from '../util.js';
import { blocoDeErro } from '../ui.js';

// Tela provisória: pede a chave da API. Só funciona como proteção local; login de verdade vem depois.
export function telaAcesso({ api, raiz, aoEntrar }) {
  limpar(raiz);
  const erro = h('div', { id: 'erro-acesso' });
  const campo = h('input', { id: 'chave', name: 'chave', type: 'password', autocomplete: 'off', required: true });
  const botao = h('button', { type: 'submit' }, 'Entrar');

  const form = h('form', { class: 'formulario', novalidate: true },
    h('div', { class: 'campo' }, h('label', { for: 'chave' }, 'Chave da API'), campo,
      h('p', { class: 'ajuda' }, 'É o valor de API_KEY do arquivo .env do servidor. Ela fica só na memória desta página.')),
    erro, botao);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    limpar(erro);
    const valor = campo.value.trim();
    if (!valor) { erro.append(blocoDeErro({ message: 'Informe a chave da API.' })); return; }
    botao.disabled = true;
    api.definirChave(valor);
    try {
      await api.chamar('GET', '/api/pedidos?limite=1');
      campo.value = '';
      aoEntrar();
    } catch (e) {
      api.definirChave('');
      erro.append(blocoDeErro(e.status === 401 ? { message: 'Chave incorreta.' } : e));
    } finally {
      botao.disabled = false;
    }
  });

  raiz.append(h('h1', {}, 'Acesso'), form);
}

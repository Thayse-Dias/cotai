// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { iniciar, resolverRota } from '../../web/js/main.js';
import { criarApi } from '../../web/js/api.js';
import { telaFornecedores } from '../../web/js/views/fornecedores.js';
import { telaPedidos } from '../../web/js/views/pedidos.js';
import { telaPedidoNovo } from '../../web/js/views/pedido-novo.js';
import { telaPedidoDetalhe } from '../../web/js/views/pedido-detalhe.js';
import { montarPagina, apiFalsa, erroApi, esperar } from './helpers.js';

beforeEach(() => { montarPagina(); });

const resposta = (status, corpo) => ({ ok: status < 400, status, text: async () => JSON.stringify(corpo) });
const listaVazia = { total: 0, pedidos: [] };

describe('rotas', () => {
  it.each([
    ['', telaPedidos, {}], ['#/pedidos', telaPedidos, {}], ['#/fornecedores', telaFornecedores, {}],
    ['#/pedidos/novo', telaPedidoNovo, {}], ['#/pedidos/12', telaPedidoDetalhe, { id: '12' }]
  ])('"%s" abre a tela certa', (hash, tela, params) => {
    const r = resolverRota(hash);
    expect(r.tela).toBe(tela);
    expect(r.params).toEqual(params);
  });

  it.each(['#/pedidos/abc', '#/pedidos/0', '#/pedidos/-1', '#/pedidos/1/2', '#/outra', '#/pedidos/12345678901234567890', '#/pedidos/../x'])
    ('"%s" não é uma rota válida', (hash) => {
      expect(resolverRota(hash)).toBeNull();
    });
});

describe('início e acesso', () => {
  it('abre direto quando a API não pede chave e mostra o menu', async () => {
    const api = apiFalsa(() => listaVazia);
    await iniciar({ api });
    expect(document.getElementById('menu').hidden).toBe(false);
    expect(document.querySelector('#conteudo h1').textContent).toBe('Pedidos');
    expect(document.querySelector('#menu a[data-menu="pedidos"]').getAttribute('aria-current')).toBe('page');
    expect(document.activeElement.tagName).toBe('H1');
  });

  it('pede a chave quando a API responde 401 e esconde o menu', async () => {
    await iniciar({ api: apiFalsa(() => { throw erroApi(401, 'Chave de API ausente ou inválida.'); }) });
    expect(document.getElementById('menu').hidden).toBe(true);
    expect(document.querySelector('#conteudo h1').textContent).toBe('Acesso');
    expect(document.querySelector('label[for="chave"]')).not.toBeNull();
    expect(document.getElementById('chave').type).toBe('password');
  });

  it('entra com a chave certa, enviando-a no cabeçalho, e não deixa a chave na página', async () => {
    const fetchFn = vi.fn(async (url, opcoes) => (opcoes.headers['X-API-Key'] === 'certa' ? resposta(200, listaVazia) : resposta(401, { message: 'Chave de API ausente ou inválida.' })));
    await iniciar({ api: criarApi({ fetchFn }) });
    expect(document.querySelector('#conteudo h1').textContent).toBe('Acesso');
    document.getElementById('chave').value = 'certa';
    document.querySelector('#conteudo form').dispatchEvent(new Event('submit', { cancelable: true }));
    await esperar(); await esperar();
    expect(document.getElementById('menu').hidden).toBe(false);
    expect(document.querySelector('#conteudo h1').textContent).toBe('Pedidos');
    expect(document.body.innerHTML).not.toContain('certa');
    expect(fetchFn.mock.calls.at(-1)[1].headers['X-API-Key']).toBe('certa');
  });

  it('recusa a chave errada com mensagem e esquece o que foi digitado', async () => {
    const api = criarApi({ fetchFn: async () => resposta(401, { message: 'Chave de API ausente ou inválida.' }) });
    await iniciar({ api });
    document.getElementById('chave').value = 'errada';
    document.querySelector('#conteudo form').dispatchEvent(new Event('submit', { cancelable: true }));
    await esperar();
    expect(document.querySelector('#conteudo [role="alert"]').textContent).toBe('Chave incorreta.');
    expect(api.temChave()).toBe(false);
    expect(document.getElementById('menu').hidden).toBe(true);
  });

  it('exige digitar a chave', async () => {
    const api = apiFalsa(() => { throw erroApi(401, 'sem chave'); });
    await iniciar({ api });
    const antes = api.chamadas.length;
    document.querySelector('#conteudo form').dispatchEvent(new Event('submit', { cancelable: true }));
    await esperar();
    expect(document.querySelector('#conteudo [role="alert"]').textContent).toBe('Informe a chave da API.');
    expect(api.chamadas.length).toBe(antes);
  });

  it('explica quando a API está fora do ar', async () => {
    await iniciar({ api: apiFalsa(() => { throw erroApi(0, 'Não foi possível falar com o servidor. Verifique se a API está no ar.'); }) });
    expect(document.querySelector('#conteudo h1').textContent).toBe('Não foi possível abrir o CotAI');
    expect(document.querySelector('#conteudo [role="alert"]').textContent).toContain('API está no ar');
    expect(document.getElementById('menu').hidden).toBe(true);
  });

  it('o botão Sair esquece a chave e volta para o acesso', async () => {
    let exigirChave = false;
    const api = apiFalsa(() => { if (exigirChave) throw erroApi(401, 'sem chave'); return listaVazia; });
    await iniciar({ api });
    exigirChave = true;
    document.getElementById('sair').click();
    await esperar();
    expect(api.definirChave).toHaveBeenCalledWith('');
    expect(document.querySelector('#conteudo h1').textContent).toBe('Acesso');
  });
});

describe('navegação', () => {
  it('troca de tela quando o endereço muda e marca o item do menu', async () => {
    await iniciar({ api: apiFalsa((m, caminho) => (caminho.startsWith('/api/fornecedores') ? { total: 0, fornecedores: [] } : listaVazia)) });
    window.location.hash = '#/fornecedores';
    await vi.waitFor(() => expect(document.querySelector('#conteudo h1').textContent).toBe('Fornecedores'));
    expect(document.querySelector('#menu a[data-menu="fornecedores"]').getAttribute('aria-current')).toBe('page');
    expect(document.querySelector('#menu a[data-menu="pedidos"]').hasAttribute('aria-current')).toBe(false);
  });

  it('mostra "Página não encontrada" para endereço desconhecido', async () => {
    await iniciar({ api: apiFalsa(() => listaVazia) });
    window.location.hash = '#/nao-existe';
    await vi.waitFor(() => expect(document.querySelector('#conteudo h1').textContent).toBe('Página não encontrada'));
  });

  it('volta para o acesso se a chave deixar de valer no meio do uso', async () => {
    let valida = true;
    const api = apiFalsa(() => { if (!valida) throw erroApi(401, 'sem chave'); return { total: 0, fornecedores: [], pedidos: [] }; });
    await iniciar({ api });
    valida = false;
    window.location.hash = '#/fornecedores';
    await vi.waitFor(() => expect(document.querySelector('#conteudo h1').textContent).toBe('Acesso'));
    expect(document.getElementById('menu').hidden).toBe(true);
  });
});

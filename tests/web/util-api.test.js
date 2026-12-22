// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { h, limpar, brl, dataHora, limitar, numero } from '../../web/js/util.js';
import { criarApi, ErroApi } from '../../web/js/api.js';
import { blocoDeErro, avisar } from '../../web/js/ui.js';
import { montarPagina } from './helpers.js';

describe('h (criação de elementos)', () => {
  it('cria elementos com atributos, filhos e ignora vazios', () => {
    const el = h('a', { href: '#/x', class: 'link', hidden: false, 'aria-label': null }, 'Texto ', h('b', {}, 'forte'), null, false, undefined);
    expect(el.outerHTML).toBe('<a href="#/x" class="link">Texto <b>forte</b></a>');
  });

  it('trata atributo verdadeiro como presente e liga eventos', () => {
    const clicar = vi.fn();
    const b = h('button', { required: true, onclick: clicar }, 'ok');
    expect(b.hasAttribute('required')).toBe(true);
    b.click();
    expect(clicar).toHaveBeenCalledTimes(1);
  });

  it('nunca interpreta HTML recebido como texto (proteção contra XSS)', () => {
    const malicioso = '<img src=x onerror="window.invadido=true"><script>window.invadido=true</script>';
    const p = h('p', {}, malicioso);
    expect(p.querySelector('img')).toBeNull();
    expect(p.querySelector('script')).toBeNull();
    expect(p.textContent).toBe(malicioso);
    expect(p.innerHTML).toContain('&lt;img');
  });

  it('aceita listas aninhadas de filhos', () => {
    expect(h('ul', {}, [h('li', {}, 'a'), [h('li', {}, 'b')]]).children).toHaveLength(2);
  });

  it('limpar esvazia o elemento', () => {
    const d = h('div', {}, 'a', h('b'));
    expect(limpar(d).childNodes).toHaveLength(0);
  });
});

describe('formatação', () => {
  it('formata dinheiro, números e textos longos', () => {
    expect(brl(1150).replace(/\u00a0/g, ' ')).toBe('R$ 1.150,00');
    expect(numero(2.4)).toBe('2,4');
    expect(numero(null)).toBe('');
    expect(limitar('abcdef', 4)).toBe('abc…');
    expect(limitar('abc', 4)).toBe('abc');
  });

  it('formata a data no fuso de Maceió e tolera valores inválidos', () => {
    expect(dataHora('2026-12-14T15:30:00.000Z')).toContain('14/12/2026');
    expect(dataHora(null)).toBe('');
    expect(dataHora('lixo')).toBe('lixo');
  });
});

describe('criarApi', () => {
  const resposta = (status, corpo) => ({ ok: status < 400, status, text: async () => (corpo === undefined ? '' : typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) });

  it('envia a chave só depois de definida e o Content-Type só quando há corpo', async () => {
    const fetchFn = vi.fn(async () => resposta(200, { ok: true }));
    const api = criarApi({ fetchFn });
    await api.chamar('GET', '/api/x');
    expect(fetchFn.mock.calls[0][1].headers).toEqual({});
    api.definirChave('segredo');
    expect(api.temChave()).toBe(true);
    await api.chamar('POST', '/api/x', { a: 1 });
    const [url, opcoes] = fetchFn.mock.calls[1];
    expect(url).toBe('/api/x');
    expect(opcoes.headers).toEqual({ 'Content-Type': 'application/json', 'X-API-Key': 'segredo' });
    expect(opcoes.body).toBe('{"a":1}');
  });

  it('devolve o JSON e null quando a resposta é vazia', async () => {
    expect(await criarApi({ fetchFn: async () => resposta(200, { total: 1 }) }).chamar('GET', '/x')).toEqual({ total: 1 });
    expect(await criarApi({ fetchFn: async () => resposta(204) }).chamar('GET', '/x')).toBeNull();
  });

  it('transforma respostas de erro em ErroApi com mensagem, código e detalhes', async () => {
    const api = criarApi({ fetchFn: async () => resposta(400, { message: 'Dados inválidos.', codigo: 'requisicao_invalida', detalhes: [{ campo: 'texto', mensagem: 'obrigatório' }] }) });
    await expect(api.chamar('POST', '/x', {})).rejects.toMatchObject({ name: 'ErroApi', status: 400, message: 'Dados inválidos.', codigo: 'requisicao_invalida', detalhes: [{ campo: 'texto', mensagem: 'obrigatório' }] });
  });

  it('usa mensagem genérica quando o erro não vem em JSON e trata falha de rede', async () => {
    await expect(criarApi({ fetchFn: async () => resposta(502, '<html>Bad gateway</html>') }).chamar('GET', '/x')).rejects.toMatchObject({ status: 502, message: 'Erro 502 do servidor.' });
    const semRede = criarApi({ fetchFn: async () => { throw new TypeError('fetch failed'); } });
    await expect(semRede.chamar('GET', '/x')).rejects.toMatchObject({ status: 0, codigo: 'rede' });
    await expect(semRede.chamar('GET', '/x')).rejects.toBeInstanceOf(ErroApi);
  });

  it('não guarda a chave em armazenamento do navegador', async () => {
    const api = criarApi({ fetchFn: async () => resposta(200, {}) });
    api.definirChave('segredo-na-memoria');
    expect(JSON.stringify({ ...localStorage })).not.toContain('segredo');
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('segredo');
    expect(document.cookie).not.toContain('segredo');
  });
});

describe('ui', () => {
  it('mostra o erro e os detalhes dos três formatos, como texto', () => {
    const bloco = blocoDeErro({ message: 'Dados inválidos.', detalhes: [{ campo: 'texto', mensagem: 'obrigatório' }, { posicao: 2, descricao: 'Tubo' }, 'F01 ainda não verificado', '<b>x</b>'] });
    expect(bloco.getAttribute('role')).toBe('alert');
    const itens = [...bloco.querySelectorAll('li')].map((li) => li.textContent);
    expect(itens).toEqual(['texto: obrigatório', 'Item 2: Tubo', 'F01 ainda não verificado', '<b>x</b>']);
    expect(bloco.querySelector('b')).toBeNull();
  });

  it('anuncia mensagens na região viva da página', () => {
    montarPagina();
    avisar('Verificação atualizada.');
    expect(document.getElementById('avisos').textContent).toBe('Verificação atualizada.');
    avisar('Outra.');
    expect(document.getElementById('avisos').textContent).toBe('Outra.');
  });
});

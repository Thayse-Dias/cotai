// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { telaPedidos } from '../../web/js/views/pedidos.js';
import { telaPedidoNovo } from '../../web/js/views/pedido-novo.js';
import { telaPedidoDetalhe } from '../../web/js/views/pedido-detalhe.js';
import { EXEMPLOS } from '../../web/js/exemplos.js';
import { montarPagina, apiFalsa, erroApi, esperar, pedidoCompleto } from './helpers.js';

let raiz;
beforeEach(() => { raiz = montarPagina(); });

describe('lista de pedidos', () => {
  const resposta = { total: 2, pedidos: [
    { id: 8, status: 'aprovado', texto: 'tubo esgoto 100 3m', itens: 1, criadoEm: '2026-12-14T15:00:00.000Z' },
    { id: 7, status: 'encerrado', texto: 'x'.repeat(200), itens: 3, criadoEm: '2026-12-13T12:00:00.000Z' }
  ] };

  it('mostra os pedidos com link, status escrito, texto limitado e data', async () => {
    await telaPedidos({ api: apiFalsa(() => resposta), raiz });
    const linhas = raiz.querySelectorAll('tbody tr');
    expect(linhas).toHaveLength(2);
    expect(linhas[0].querySelector('a').getAttribute('href')).toBe('#/pedidos/8');
    expect(linhas[0].querySelector('.selo').textContent).toBe('Aprovado');
    expect(linhas[1].children[2].textContent.length).toBeLessThanOrEqual(90);
    expect(linhas[0].textContent).toContain('14/12/2026');
    expect(raiz.querySelector('a.botao').getAttribute('href')).toBe('#/pedidos/novo');
  });

  it('orienta quando ainda não há pedidos e filtra por status', async () => {
    const api = apiFalsa(() => ({ total: 0, pedidos: [] }));
    await telaPedidos({ api, raiz });
    expect(raiz.textContent).toContain('Nenhum pedido ainda');
    const filtro = raiz.querySelector('#filtro-status-pedido');
    filtro.value = 'aprovado';
    filtro.dispatchEvent(new Event('change'));
    await esperar();
    expect(api.chamadas.map((c) => c.caminho)).toEqual(['/api/pedidos', '/api/pedidos?status=aprovado']);
  });

  it('mostra erro de carga e repassa o 401', async () => {
    await telaPedidos({ api: apiFalsa(() => { throw erroApi(500, 'Erro interno do servidor'); }), raiz });
    expect(raiz.querySelector('[role="alert"]').textContent).toBe('Erro interno do servidor');
    await expect(telaPedidos({ api: apiFalsa(() => { throw erroApi(401, 'sem chave'); }), raiz })).rejects.toMatchObject({ status: 401 });
  });
});

describe('novo pedido', () => {
  const enviar = async () => { raiz.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true })); await esperar(); };
  const montar = async (api, navegar = vi.fn()) => { await telaPedidoNovo({ api, raiz, navegar }); return navegar; };

  it('tem rótulos nos campos e um botão por exemplo pronto', async () => {
    await montar(apiFalsa(() => ({})));
    for (const id of ['texto', 'criado-por', 'interpretacao']) expect(raiz.querySelector(`label[for="${id}"]`)).not.toBeNull();
    expect([...raiz.querySelectorAll('[role="group"] button')].map((b) => b.textContent)).toEqual(EXEMPLOS.map((e) => e.rotulo));
  });

  it('os exemplos preenchem o texto e a interpretação com um JSON válido', async () => {
    await montar(apiFalsa(() => ({})));
    raiz.querySelectorAll('[role="group"] button')[0].click();
    expect(raiz.querySelector('#texto').value).toBe(EXEMPLOS[0].texto);
    expect(JSON.parse(raiz.querySelector('#interpretacao').value)).toEqual(EXEMPLOS[0].interpretacao);
  });

  it('todos os exemplos seguem o formato que a API exige', () => {
    for (const ex of EXEMPLOS) {
      expect(ex.interpretacao.itens.length).toBeGreaterThan(0);
      for (const i of ex.interpretacao.itens) {
        expect(typeof i.quantidadeInformada).toBe('boolean');
        expect(i.quantidadeInformada ? i.quantidade > 0 : i.quantidade === 0).toBe(true);
        for (const e of i.especificacoes) expect(['texto', 'inferido']).toContain(e.origem);
      }
      for (const p of ex.interpretacao.perguntas) expect(['quantidade', 'entrega', 'especificacao', 'medida', 'compatibilidade', 'marca', 'outro']).toContain(p.topico);
    }
  });

  it('cria o pedido com a interpretação e o nome e abre o detalhe', async () => {
    const api = apiFalsa(() => ({ id: 12 }));
    const navegar = await montar(api);
    raiz.querySelectorAll('[role="group"] button')[1].click();
    raiz.querySelector('#criado-por').value = ' thays ';
    await enviar();
    const chamada = api.chamadas[0];
    expect(chamada).toMatchObject({ metodo: 'POST', caminho: '/api/pedidos' });
    expect(chamada.corpo).toEqual({ texto: EXEMPLOS[1].texto, interpretacao: EXEMPLOS[1].interpretacao, criadoPor: 'thays' });
    expect(navegar).toHaveBeenCalledWith('#/pedidos/12');
  });

  it('envia só o texto quando a interpretação está vazia (a IA interpretaria)', async () => {
    const api = apiFalsa(() => ({ id: 3 }));
    await montar(api);
    raiz.querySelector('#texto').value = 'tubo esgoto 100 3m';
    await enviar();
    expect(api.chamadas[0].corpo).toEqual({ texto: 'tubo esgoto 100 3m' });
  });

  it('não chama a API com texto vazio nem com JSON inválido', async () => {
    const api = apiFalsa(() => ({ id: 1 }));
    await montar(api);
    await enviar();
    expect(raiz.querySelector('[role="alert"]').textContent).toContain('Informe o texto do pedido');
    raiz.querySelector('#texto').value = 'cimento';
    raiz.querySelector('#interpretacao').value = '{ isto não é json';
    await enviar();
    expect(raiz.querySelector('[role="alert"]').textContent).toContain('não é um JSON válido');
    expect(api.chamadas).toHaveLength(0);
  });

  it('mostra os campos recusados pelo servidor', async () => {
    const api = apiFalsa(() => { throw erroApi(400, 'Dados inválidos.', [{ campo: 'interpretacao.itens.0.origem', mensagem: 'valor inválido' }]); });
    const navegar = await montar(api);
    raiz.querySelector('#texto').value = 'x';
    await enviar();
    expect(raiz.querySelector('[role="alert"]').textContent).toContain('interpretacao.itens.0.origem: valor inválido');
    expect(navegar).not.toHaveBeenCalled();
  });

  it('explica quando a IA está indisponível e reabilita o botão', async () => {
    const api = apiFalsa(() => { throw erroApi(503, 'Interpretação automática indisponível: configure ANTHROPIC_API_KEY ou envie a interpretação pronta no campo “interpretacao”.'); });
    await montar(api);
    raiz.querySelector('#texto').value = 'tubo';
    await enviar();
    expect(raiz.querySelector('[role="alert"]').textContent).toContain('Interpretação automática indisponível');
    expect(raiz.querySelector('button[type="submit"]').disabled).toBe(false);
  });

  it('desabilita o botão enquanto envia, para não criar pedido duplicado', async () => {
    let liberar;
    const api = apiFalsa(() => new Promise((resolve) => { liberar = () => resolve({ id: 5 }); }));
    await montar(api);
    raiz.querySelector('#texto').value = 'cimento';
    raiz.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
    await esperar();
    expect(raiz.querySelector('button[type="submit"]').disabled).toBe(true);
    liberar();
    await esperar();
    expect(raiz.querySelector('button[type="submit"]').disabled).toBe(false);
  });
});

describe('detalhe do pedido', () => {
  it('mostra itens, quantidade, origem das especificações e perguntas', async () => {
    const api = apiFalsa(() => pedidoCompleto());
    await telaPedidoDetalhe({ api, raiz, params: { id: '7' } });
    expect(api.chamadas[0].caminho).toBe('/api/pedidos/7');
    expect(raiz.querySelector('h1').textContent).toBe('Pedido #7');
    const linhas = raiz.querySelectorAll('tbody tr');
    expect(linhas[0].textContent).toContain('20 sacos');
    expect(linhas[0].textContent).toContain('embalagem: 50 kg');
    const selos = [...linhas[0].querySelectorAll('.selo')].map((s) => s.textContent);
    expect(selos).toEqual(['do texto', 'inferido']);
    expect(linhas[1].textContent).toContain('não informada');
    expect(linhas[1].textContent).toContain('série');
    const perguntas = raiz.querySelectorAll('h2 + ul li');
    expect(perguntas[0].textContent).toContain('Quantidade: Quantas barras?');
    expect(perguntas[0].textContent).toContain('sem resposta');
    expect(perguntas[1].textContent).toContain('Resposta: CP II');
    expect(raiz.textContent).toContain('Texto corrigido');
    expect(raiz.textContent).toContain('Aprovado');
    expect(raiz.textContent).toContain('ainda não');
  });

  it('mostra o pedido aprovado com quem aprovou', async () => {
    await telaPedidoDetalhe({ api: apiFalsa(() => pedidoCompleto({ status: 'aprovado', aprovadoPor: 'thays', aprovadoEm: '2026-12-14T17:00:00.000Z' })), raiz, params: { id: '7' } });
    expect(raiz.textContent).toContain('por thays');
    expect(raiz.querySelector('.selo').textContent).toBe('Aprovado');
  });

  it('mostra erro com link de volta quando o pedido não existe', async () => {
    await telaPedidoDetalhe({ api: apiFalsa(() => { throw erroApi(404, 'Pedido não encontrado.'); }), raiz, params: { id: '99' } });
    expect(raiz.querySelector('[role="alert"]').textContent).toBe('Pedido não encontrado.');
    expect(raiz.querySelector('a[href="#/pedidos"]')).not.toBeNull();
  });

  it('repassa o 401', async () => {
    await expect(telaPedidoDetalhe({ api: apiFalsa(() => { throw erroApi(401, 'sem chave'); }), raiz, params: { id: '7' } })).rejects.toMatchObject({ status: 401 });
  });

  it('mostra conteúdo do pedido com HTML como texto puro', async () => {
    const mal = '<img src=x onerror="window.invadido=true">';
    const p = pedidoCompleto({ textoOriginal: mal, entregaLocal: mal, avisos: [mal] });
    p.itens[0].descricao = mal;
    p.itens[0].especificacoes[0].valor = mal;
    p.perguntas[0].texto = mal;
    await telaPedidoDetalhe({ api: apiFalsa(() => p), raiz, params: { id: '7' } });
    expect(raiz.querySelector('img')).toBeNull();
    expect(raiz.textContent).toContain(mal);
    expect(window.invadido).toBeUndefined();
  });
});

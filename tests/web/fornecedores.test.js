// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { telaFornecedores } from '../../web/js/views/fornecedores.js';
import { montarPagina, apiFalsa, erroApi, esperar, fornecedor } from './helpers.js';

let raiz;
beforeEach(() => { raiz = montarPagina(); });

const lista = (fornecedores) => ({ total: fornecedores.length, fornecedores });
const texto = () => raiz.textContent;

describe('tela de fornecedores', () => {
  it('lista os fornecedores com rótulos em português e o status escrito (não só em cor)', async () => {
    const api = apiFalsa(() => lista([fornecedor(), fornecedor({ codigo: 'F04', nome: 'Home Center Tupan', categoria: 'home_center', statusGeral: 'pendente' })]));
    await telaFornecedores({ api, raiz, avisar: vi.fn() });
    const linhas = raiz.querySelectorAll('tbody tr');
    expect(linhas).toHaveLength(2);
    expect(linhas[0].textContent).toContain('Construção geral');
    expect(linhas[0].querySelector('.selo').textContent).toBe('Em verificação');
    expect(linhas[1].querySelector('.selo').textContent).toBe('Pendente');
    expect(raiz.querySelector('caption').textContent).toBe('2 fornecedor(es)');
    expect(raiz.querySelector('h1').textContent).toBe('Fornecedores');
  });

  it('cada campo de filtro tem rótulo associado', async () => {
    await telaFornecedores({ api: apiFalsa(() => lista([])), raiz, avisar: vi.fn() });
    for (const id of ['filtro-categoria', 'filtro-status']) {
      expect(raiz.querySelector(`label[for="${id}"]`)).not.toBeNull();
    }
  });

  it('mostra mensagem quando não há resultado', async () => {
    await telaFornecedores({ api: apiFalsa(() => lista([])), raiz, avisar: vi.fn() });
    expect(texto()).toContain('Nenhum fornecedor encontrado');
  });

  it('refaz a consulta com os filtros escolhidos', async () => {
    const api = apiFalsa(() => lista([fornecedor()]));
    await telaFornecedores({ api, raiz, avisar: vi.fn() });
    const cat = raiz.querySelector('#filtro-categoria');
    cat.value = 'home_center';
    cat.dispatchEvent(new Event('change'));
    await esperar();
    const sta = raiz.querySelector('#filtro-status');
    sta.value = 'verificado';
    sta.dispatchEvent(new Event('change'));
    await esperar();
    expect(api.chamadas.map((c) => c.caminho)).toEqual([
      '/api/fornecedores',
      '/api/fornecedores?categoria=home_center',
      '/api/fornecedores?categoria=home_center&status=verificado'
    ]);
  });

  it('mostra os dados e os alertas do fornecedor ao abrir a verificação', async () => {
    await telaFornecedores({ api: apiFalsa(() => lista([fornecedor()])), raiz, avisar: vi.fn() });
    const botao = raiz.querySelector('tbody button');
    expect(botao.getAttribute('aria-expanded')).toBe('false');
    botao.click();
    expect(raiz.querySelector('tbody button').getAttribute('aria-expanded')).toBe('true');
    const detalhe = raiz.querySelector('tr.detalhe');
    expect(detalhe.textContent).toContain('04112582000159');
    expect(detalhe.textContent).toContain('Capacidade confirmada só para três itens.');
    expect(detalhe.querySelector('#ver-capacidade-F01').value).toBe('confirmada');
    expect(detalhe.querySelector('label[for="ver-resp-F01"]')).not.toBeNull();
  });

  it('exige quem fez a verificação e não chama a API sem isso', async () => {
    const api = apiFalsa(() => lista([fornecedor()]));
    await telaFornecedores({ api, raiz, avisar: vi.fn() });
    raiz.querySelector('tbody button').click();
    raiz.querySelector('tr.detalhe form').dispatchEvent(new Event('submit', { cancelable: true }));
    await esperar();
    expect(raiz.querySelector('tr.detalhe [role="alert"]').textContent).toContain('Informe quem fez a verificação');
    expect(api.chamadas.filter((c) => c.metodo === 'PATCH')).toHaveLength(0);
  });

  it('envia a verificação, anuncia o novo status e recarrega a lista', async () => {
    const avisar = vi.fn();
    const api = apiFalsa((metodo) => (metodo === 'PATCH' ? fornecedor({ statusGeral: 'verificado' }) : lista([fornecedor()])));
    await telaFornecedores({ api, raiz, avisar });
    raiz.querySelector('tbody button').click();
    raiz.querySelector('#ver-existencia-F01').value = 'ok';
    raiz.querySelector('#ver-contato-F01').value = 'ok';
    raiz.querySelector('#ver-resp-F01').value = '  thays ';
    raiz.querySelector('tr.detalhe form').dispatchEvent(new Event('submit', { cancelable: true }));
    await esperar();
    const patch = api.chamadas.find((c) => c.metodo === 'PATCH');
    expect(patch.caminho).toBe('/api/fornecedores/F01/verificacao');
    expect(patch.corpo).toEqual({ existencia: 'ok', contato: 'ok', capacidade: 'confirmada', responsavel: 'thays' });
    expect(avisar).toHaveBeenCalledWith('Verificação de F01 atualizada. Status: Verificado.');
    expect(raiz.querySelector('tr.detalhe')).toBeNull(); // o formulário fecha depois de salvar
    expect(api.chamadas.filter((c) => c.metodo === 'GET')).toHaveLength(2);
  });

  it('mostra o erro do servidor dentro do formulário e o mantém aberto', async () => {
    const api = apiFalsa((metodo) => {
      if (metodo === 'PATCH') throw erroApi(400, 'Dados inválidos.', [{ campo: 'responsavel', mensagem: 'muito longo' }]);
      return lista([fornecedor()]);
    });
    await telaFornecedores({ api, raiz, avisar: vi.fn() });
    raiz.querySelector('tbody button').click();
    raiz.querySelector('#ver-resp-F01').value = 'thays';
    raiz.querySelector('tr.detalhe form').dispatchEvent(new Event('submit', { cancelable: true }));
    await esperar();
    const alerta = raiz.querySelector('tr.detalhe [role="alert"]');
    expect(alerta.textContent).toContain('Dados inválidos.');
    expect(alerta.textContent).toContain('responsavel: muito longo');
  });

  it('Cancelar fecha o formulário sem enviar nada', async () => {
    const api = apiFalsa(() => lista([fornecedor()]));
    await telaFornecedores({ api, raiz, avisar: vi.fn() });
    raiz.querySelector('tbody button').click();
    [...raiz.querySelectorAll('tr.detalhe button')].find((b) => b.textContent === 'Cancelar').click();
    await esperar();
    expect(raiz.querySelector('tr.detalhe')).toBeNull();
    expect(api.chamadas.filter((c) => c.metodo === 'PATCH')).toHaveLength(0);
  });

  it('mostra dados com HTML como texto puro', async () => {
    const nome = '<img src=x onerror="window.invadido=true">Loja';
    await telaFornecedores({ api: apiFalsa(() => lista([fornecedor({ nome, alertas: '<script>window.invadido=true</script>' })])), raiz, avisar: vi.fn() });
    raiz.querySelector('tbody button').click();
    expect(raiz.querySelector('img')).toBeNull();
    expect(raiz.querySelector('script')).toBeNull();
    expect(raiz.textContent).toContain(nome);
    expect(window.invadido).toBeUndefined();
  });

  it('mostra erro de carga e repassa o 401 para a tela de acesso', async () => {
    await telaFornecedores({ api: apiFalsa(() => { throw erroApi(500, 'Erro interno do servidor'); }), raiz, avisar: vi.fn() });
    expect(raiz.querySelector('[role="alert"]').textContent).toBe('Erro interno do servidor');
    await expect(telaFornecedores({ api: apiFalsa(() => { throw erroApi(401, 'Chave de API ausente ou inválida.'); }), raiz, avisar: vi.fn() }))
      .rejects.toMatchObject({ status: 401 });
  });
});

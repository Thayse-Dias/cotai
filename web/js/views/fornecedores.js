import { h, limpar } from '../util.js';
import { blocoDeErro, selecao, selo } from '../ui.js';
import { CATEGORIAS, STATUS_FORNECEDOR, VERIF_EXISTENCIA, VERIF_CONTATO, VERIF_CAPACIDADE, rotulo } from '../rotulos.js';

const TIPO_SELO = { verificado: 'ok', em_verificacao: 'aviso', pendente: 'neutro', sem_resposta: 'aviso', inativo: 'erro' };

export async function telaFornecedores({ api, raiz, avisar }) {
  limpar(raiz);
  const mensagem = h('div', { id: 'mensagem-tela' });
  const lista = h('div', { class: 'tabela-rolavel' });
  raiz.append(
    h('h1', {}, 'Fornecedores'),
    h('p', { class: 'ajuda' }, 'Todos os cadastros são dados fornecidos. Um fornecedor só vira “Verificado” depois das três verificações: existência, contato e capacidade.'),
    h('div', { class: 'filtros' },
      selecao('filtro-categoria', 'Categoria', CATEGORIAS, { vazio: 'Todas' }),
      selecao('filtro-status', 'Status', STATUS_FORNECEDOR, { vazio: 'Todos' })),
    mensagem, lista);

  const abertos = new Set();

  async function carregar() {
    limpar(mensagem);
    const q = new URLSearchParams();
    const categoria = raiz.querySelector('#filtro-categoria').value;
    const status = raiz.querySelector('#filtro-status').value;
    if (categoria) q.set('categoria', categoria);
    if (status) q.set('status', status);
    try {
      const r = await api.chamar('GET', `/api/fornecedores${q.size ? `?${q}` : ''}`);
      desenhar(r.fornecedores, r.total);
    } catch (e) {
      limpar(lista);
      if (e.status === 401) throw e;
      mensagem.append(blocoDeErro(e));
    }
  }

  function formularioDeVerificacao(f) {
    const erro = h('div', {});
    const form = h('form', { class: 'formulario' },
      h('fieldset', {},
        h('legend', {}, `Verificação de ${f.codigo}`),
        selecao(`ver-existencia-${f.codigo}`, 'Existência (CNPJ e endereço)', VERIF_EXISTENCIA, { valor: f.verificacao.existencia }),
        selecao(`ver-contato-${f.codigo}`, 'Contato (telefone de teste)', VERIF_CONTATO, { valor: f.verificacao.contato }),
        selecao(`ver-capacidade-${f.codigo}`, 'Capacidade (cotação real)', VERIF_CAPACIDADE, { valor: f.verificacao.capacidade }),
        h('div', { class: 'campo' }, h('label', { for: `ver-resp-${f.codigo}` }, 'Quem fez a verificação'),
          h('input', { id: `ver-resp-${f.codigo}`, name: 'responsavel', type: 'text', maxlength: 100, required: true }))),
      erro,
      h('div', { class: 'acoes' },
        h('button', { type: 'submit' }, 'Salvar verificação'),
        h('button', { type: 'button', class: 'secundario', onclick: () => { abertos.delete(f.codigo); carregar(); } }, 'Cancelar')));

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      limpar(erro);
      const responsavel = form.querySelector('input[name="responsavel"]').value.trim();
      if (!responsavel) { erro.append(blocoDeErro({ message: 'Informe quem fez a verificação.' })); return; }
      try {
        const r = await api.chamar('PATCH', `/api/fornecedores/${f.codigo}/verificacao`, {
          existencia: form.querySelector(`#ver-existencia-${f.codigo}`).value,
          contato: form.querySelector(`#ver-contato-${f.codigo}`).value,
          capacidade: form.querySelector(`#ver-capacidade-${f.codigo}`).value,
          responsavel
        });
        avisar(`Verificação de ${f.codigo} atualizada. Status: ${rotulo(STATUS_FORNECEDOR, r.statusGeral)}.`);
        abertos.delete(f.codigo);
        await carregar();
      } catch (e) {
        if (e.status === 401) throw e;
        erro.append(blocoDeErro(e));
      }
    });
    return form;
  }

  function desenhar(fornecedores, total) {
    limpar(lista);
    if (fornecedores.length === 0) {
      lista.append(h('p', { class: 'vazio' }, 'Nenhum fornecedor encontrado com esses filtros.'));
      return;
    }
    const corpo = h('tbody', {});
    for (const f of fornecedores) {
      const aberto = abertos.has(f.codigo);
      corpo.append(h('tr', {},
        h('th', { scope: 'row' }, f.codigo),
        h('td', {}, f.nome),
        h('td', {}, rotulo(CATEGORIAS, f.categoria)),
        h('td', {}, f.bairro ?? ''),
        h('td', {}, f.telefone ?? ''),
        h('td', {}, selo(rotulo(STATUS_FORNECEDOR, f.statusGeral), TIPO_SELO[f.statusGeral] ?? 'neutro')),
        h('td', {}, h('button', {
          type: 'button', class: 'secundario', 'aria-expanded': String(aberto),
          onclick: () => { if (abertos.has(f.codigo)) abertos.delete(f.codigo); else abertos.add(f.codigo); desenhar(fornecedores, total); }
        }, aberto ? 'Fechar' : 'Verificar'))));
      if (aberto) {
        corpo.append(h('tr', { class: 'detalhe' }, h('td', { colspan: 7 },
          h('dl', { class: 'dados' },
            h('dt', {}, 'Endereço'), h('dd', {}, [f.logradouro, f.bairro, `${f.cidade}/${f.uf}`, f.cep].filter(Boolean).join(', ')),
            h('dt', {}, 'CNPJ'), h('dd', {}, f.cnpj ?? 'não informado'),
            h('dt', {}, 'Produtos'), h('dd', {}, f.produtosAtendidos ?? ''),
            h('dt', {}, 'Alertas sobre os dados'), h('dd', {}, f.alertas ?? 'nenhum')),
          formularioDeVerificacao(f))));
      }
    }
    lista.append(h('table', {},
      h('caption', {}, `${total} fornecedor(es)`),
      h('thead', {}, h('tr', {}, ['Código', 'Nome', 'Categoria', 'Bairro', 'Telefone', 'Status', 'Ação'].map((t) => h('th', { scope: 'col' }, t)))),
      corpo));
  }

  raiz.querySelector('#filtro-categoria').addEventListener('change', carregar);
  raiz.querySelector('#filtro-status').addEventListener('change', carregar);
  await carregar();
}

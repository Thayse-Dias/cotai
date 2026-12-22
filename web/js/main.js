import { criarApi } from './api.js';
import { h, limpar } from './util.js';
import { avisar, blocoDeErro } from './ui.js';
import { telaAcesso } from './views/acesso.js';
import { telaFornecedores } from './views/fornecedores.js';
import { telaPedidos } from './views/pedidos.js';
import { telaPedidoNovo } from './views/pedido-novo.js';
import { telaPedidoDetalhe } from './views/pedido-detalhe.js';

// Rotas por hash (#/pedidos/12). Cada rota diz qual tela desenhar.
export function resolverRota(hash) {
  const caminho = (hash || '').replace(/^#/, '') || '/pedidos';
  if (caminho === '/fornecedores') return { tela: telaFornecedores, params: {}, menu: 'fornecedores' };
  if (caminho === '/pedidos') return { tela: telaPedidos, params: {}, menu: 'pedidos' };
  if (caminho === '/pedidos/novo') return { tela: telaPedidoNovo, params: {}, menu: 'pedidos' };
  const m = /^\/pedidos\/([1-9][0-9]{0,14})$/.exec(caminho);
  if (m) return { tela: telaPedidoDetalhe, params: { id: m[1] }, menu: 'pedidos' };
  return null;
}

export async function iniciar({ doc = document, janela = window, api = criarApi() } = {}) {
  const raiz = doc.getElementById('conteudo');
  const menu = doc.getElementById('menu');

  function navegar(hash) { janela.location.hash = hash; }

  function mostrarMenu(visivel) { menu.hidden = !visivel; }

  function destacarMenu(chave) {
    for (const a of menu.querySelectorAll('a[data-menu]')) {
      if (a.dataset.menu === chave) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  }

  function focarTitulo() {
    const titulo = raiz.querySelector('h1');
    if (titulo) { titulo.setAttribute('tabindex', '-1'); titulo.focus(); }
  }

  function pedirAcesso() {
    mostrarMenu(false);
    telaAcesso({ api, raiz, aoEntrar: () => { mostrarMenu(true); mostrarRota(); } });
    focarTitulo();
  }

  async function mostrarRota() {
    const rota = resolverRota(janela.location.hash);
    if (!rota) {
      limpar(raiz);
      raiz.append(h('h1', {}, 'Página não encontrada'), h('p', {}, h('a', { href: '#/pedidos' }, 'Ir para os pedidos')));
      focarTitulo();
      return;
    }
    destacarMenu(rota.menu);
    try {
      await rota.tela({ api, raiz, navegar, avisar, params: rota.params });
    } catch (e) {
      if (e.status === 401) { api.definirChave(''); pedirAcesso(); return; }
      limpar(raiz);
      raiz.append(h('h1', {}, 'Erro'), blocoDeErro(e));
    }
    focarTitulo();
  }

  async function entrar() {
    try {
      await api.chamar('GET', '/api/pedidos?limite=1');
      mostrarMenu(true);
      await mostrarRota();
    } catch (e) {
      if (e.status === 401) { pedirAcesso(); return; }
      mostrarMenu(false);
      limpar(raiz);
      raiz.append(h('h1', {}, 'Não foi possível abrir o CotAI'), blocoDeErro(e));
      focarTitulo();
    }
  }

  doc.getElementById('sair')?.addEventListener('click', () => { api.definirChave(''); entrar(); });
  janela.addEventListener('hashchange', () => { if (!menu.hidden) mostrarRota(); });

  await entrar();
  return { mostrarRota, entrar };
}

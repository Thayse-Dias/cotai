import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import { ErroApi } from '../../web/js/api.js';

// Monta a página real (web/index.html) dentro do jsdom, para os testes usarem os mesmos ids da produção.
export function montarPagina() {
  // No jsdom a classe URL é a do navegador simulado e o fs não a aceita: usa-se um caminho comum.
  const caminho = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'index.html');
  const html = fs.readFileSync(caminho, 'utf-8');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.body.innerHTML = doc.body.innerHTML;
  window.location.hash = '';
  return document.getElementById('conteudo');
}

// API falsa: o manipulador devolve o corpo da resposta ou lança ErroApi.
export function apiFalsa(manipulador) {
  const chamadas = [];
  return {
    chamadas,
    definirChave: vi.fn(),
    temChave: () => false,
    chamar: vi.fn(async (metodo, caminho, corpo) => {
      chamadas.push({ metodo, caminho, corpo });
      return manipulador(metodo, caminho, corpo);
    })
  };
}

export const erroApi = (status, mensagem, detalhes) => new ErroApi(status, mensagem, { detalhes });
export const esperar = () => new Promise((resolve) => setTimeout(resolve, 0));

export const fornecedor = (extra = {}) => ({
  codigo: 'F01', nome: 'Bento Construções', categoria: 'construcao_geral', logradouro: 'Av. Juca Sampaio, 1793', bairro: 'Barro Duro',
  cidade: 'Maceió', uf: 'AL', cep: '57040-600', telefone: '(82) 3320-8080', cnpj: '04112582000159',
  produtosAtendidos: 'Cimento, tijolo e treliça', alertas: 'Capacidade confirmada só para três itens.',
  verificacao: { existencia: 'pendente', contato: 'pendente', capacidade: 'confirmada' }, statusGeral: 'em_verificacao', ...extra
});

export const pedidoCompleto = (extra = {}) => ({
  id: 7, status: 'interpretado', textoOriginal: 'preciso de cimento e tubo', entregaLocal: 'Tabuleiro do Martins', prazo: '',
  avisos: ['Texto corrigido: “latão” virou “lata”.'], modeloIa: null, criadoPor: 'thays', aprovadoPor: null, aprovadoEm: null,
  criadoEm: '2026-12-14T15:00:00.000Z',
  itens: [
    { posicao: 1, chave: 'cimento-1', descricao: 'Cimento CP II', quantidadeInformada: true, quantidade: 20, unidade: 'sacos',
      especificacoes: [{ nome: 'embalagem', valor: '50 kg', origem: 'texto', trecho: '50kg' }, { nome: 'tipo', valor: 'CP II', origem: 'inferido', trecho: '' }], faltando: [] },
    { posicao: 2, chave: 'tubo-2', descricao: 'Tubo de esgoto 100 mm', quantidadeInformada: false, quantidade: null, unidade: '', especificacoes: [], faltando: ['série'] }
  ],
  perguntas: [
    { id: 1, topico: 'quantidade', itemPosicao: 2, texto: 'Quantas barras?', resposta: null, respondidaEm: null },
    { id: 2, topico: 'especificacao', itemPosicao: 1, texto: 'Qual o tipo?', resposta: 'CP II', respondidaEm: '2026-12-14T16:00:00.000Z' }
  ],
  ...extra
});

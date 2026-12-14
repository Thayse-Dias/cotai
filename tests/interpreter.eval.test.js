import { describe, it, expect } from 'vitest';
import { normalizar, contemTermo, avaliarCaso, resumirAvaliacoes } from '../src/modules/interpreter/interpreter.eval.js';

const caso = (extra = {}) => ({
  id: 'T01',
  grupo: 'multi',
  texto: 'preciso de 20 sacos de cimento e 12m de treliça. entrega no tabuleiro',
  esperado: {
    itens: [{ chaves: ['cimento'], quantidade: 20 }, { chaves: ['trelica'], quantidade: 12 }],
    perguntarEspecificacao: true,
    topicos: [['modelo', 'altura']],
    proibidos: ['h8', 'h12'],
    entregaContem: 'tabuleiro',
    ...extra
  }
});

const pedidoBom = () => ({
  itens: [
    { descricao: 'Cimento', quantidadeInformada: true, quantidade: 20, unidade: 'saco', especificacoes: [], faltando: ['tipo'] },
    { descricao: 'Treliça', quantidadeInformada: true, quantidade: 12, unidade: 'm', especificacoes: [], faltando: ['modelo'] }
  ],
  entregaLocal: 'Tabuleiro',
  prazo: '',
  perguntas: [{ topico: 'especificacao', item: 'Treliça', texto: 'Qual o modelo e a altura da treliça?' }],
  avisos: []
});

describe('normalizar e contemTermo', () => {
  it('remove acentos, caixa e hífens e junta número com unidade', () => {
    expect(normalizar('Passa-Fio 20 M, Treliça 5 kV')).toBe('passa fio 20m, trelica 5kv');
  });

  it('procura palavra inteira', () => {
    expect(contemTermo(normalizar('tubo sn de esgoto'), 'sn')).toBe(true);
    expect(contemTermo(normalizar('snack'), 'sn')).toBe(false);
    expect(contemTermo(normalizar('classe 00, 2,5 kV'), '2,5kv')).toBe(true);
  });
});

describe('avaliarCaso', () => {
  it('aprova uma interpretação correta', () => {
    const r = avaliarCaso(caso(), pedidoBom());
    expect(r.aprovado).toBe(true);
    expect(r.itens.achados).toBe(2);
    expect(r.quantidades.corretas).toBe(2);
    expect(r.perguntas.topicosCobertos).toBe(1);
  });

  it('reprova quando falta um item esperado', () => {
    const p = pedidoBom();
    p.itens.pop();
    const r = avaliarCaso(caso(), p);
    expect(r.aprovado).toBe(false);
    expect(r.motivos).toContain('item esperado não encontrado');
  });

  it('reprova quando a quantidade está errada', () => {
    const p = pedidoBom();
    p.itens[0].quantidade = 2;
    expect(avaliarCaso(caso(), p).motivos).toContain('quantidade incorreta ou assumida');
  });

  it('detecta quantidade assumida quando o pedido não traz quantidade', () => {
    const c = {
      id: 'T02', grupo: 'original', texto: 'Tubo Esgoto SN em PVC 100mm 3M',
      esperado: { itens: [{ chaves: ['tubo'], quantidade: null }], perguntarEspecificacao: false, topicos: [], proibidos: [], entregaContem: '' }
    };
    const p = { itens: [{ descricao: 'Tubo de esgoto', quantidadeInformada: true, quantidade: 1, unidade: '', especificacoes: [], faltando: [] }], entregaLocal: '', prazo: '', perguntas: [], avisos: [] };
    const r = avaliarCaso(c, p);
    expect(r.quantidades.assumidas).toBe(1);
    expect(r.inventadas.semLastro.some((s) => s.includes('quantidade 1'))).toBe(true);
    expect(r.aprovado).toBe(false);
  });

  it('detecta especificação marcada como texto sem trecho no pedido', () => {
    const p = pedidoBom();
    p.itens[0].especificacoes.push({ nome: 'tipo', valor: 'CP II', origem: 'texto', trecho: 'CP II-Z-32' });
    const r = avaliarCaso(caso(), p);
    expect(r.inventadas.semLastro).toHaveLength(1);
    expect(r.aprovado).toBe(false);
  });

  it('aceita especificação com trecho literal presente no pedido', () => {
    const p = pedidoBom();
    p.itens[0].especificacoes.push({ nome: 'embalagem', valor: 'saco', origem: 'texto', trecho: '20 sacos de cimento' });
    expect(avaliarCaso(caso(), p).inventadas.total).toBe(0);
  });

  it('detecta termo proibido nas especificações', () => {
    const p = pedidoBom();
    p.itens[1].especificacoes.push({ nome: 'modelo', valor: 'H8', origem: 'inferido', trecho: '' });
    const r = avaliarCaso(caso(), p);
    expect(r.inventadas.proibidos).toHaveLength(1);
  });

  it('não considera proibido o que aparece só nas perguntas', () => {
    const p = pedidoBom();
    p.perguntas[0].texto = 'A treliça é H8 ou H12?';
    expect(avaliarCaso(caso(), p).inventadas.total).toBe(0);
  });

  it('reprova quando devia perguntar e não perguntou', () => {
    const p = pedidoBom();
    p.perguntas = [];
    expect(avaliarCaso(caso(), p).motivos).toContain('não perguntou o que faltava');
  });

  it('marca entrega inventada quando o pedido não cita local', () => {
    const c = caso({ entregaContem: '' });
    c.texto = 'preciso de 20 sacos de cimento e 12m de treliça';
    const p = pedidoBom();
    p.entregaLocal = 'Maceió';
    const r = avaliarCaso(c, p);
    expect(r.entrega.inventada).toBe(true);
    expect(r.aprovado).toBe(false);
  });

  it('registra pergunta de especificação desnecessária sem reprovar', () => {
    const c = {
      id: 'T03', grupo: 'original', texto: 'Papel sulfite A4 75g 500 folhas Chamex',
      esperado: { itens: [{ chaves: ['papel'], quantidade: null }], perguntarEspecificacao: false, topicos: [], proibidos: [], entregaContem: '' }
    };
    const p = { itens: [{ descricao: 'Papel sulfite A4', quantidadeInformada: false, quantidade: 0, unidade: '', especificacoes: [], faltando: [] }], entregaLocal: '', prazo: '',
      perguntas: [{ topico: 'marca', item: '', texto: 'Qual marca?' }], avisos: [] };
    const r = avaliarCaso(c, p);
    expect(r.perguntas.desnecessaria).toBe(true);
    expect(r.aprovado).toBe(true);
  });
});

describe('resumirAvaliacoes', () => {
  it('soma os indicadores', () => {
    const a = avaliarCaso(caso(), pedidoBom());
    const p = pedidoBom();
    p.itens.pop();
    const b = avaliarCaso(caso(), p);
    const resumo = resumirAvaliacoes([a, b]);
    expect(resumo.casos).toBe(2);
    expect(resumo.aprovados).toBe(1);
    expect(resumo.itens.esperados).toBe(4);
    expect(resumo.itens.achados).toBe(3);
  });
});

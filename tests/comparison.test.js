import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { converterPreco, normalizarUnidade } from '../src/modules/comparison/units.js';
import { compararPropostas, diasEntre } from '../src/modules/comparison/compare.js';
import { ehErroFatal } from '../src/modules/interpreter/interpreter.errors.js';

const exemplo = JSON.parse(fs.readFileSync(new URL('../data/propostas.exemplo.json', import.meta.url), 'utf-8'));
const comparar = (propostas = exemplo.propostas, extra = {}) => compararPropostas(exemplo.pedido, propostas, { hoje: exemplo.hoje, ...extra });
const clone = () => structuredClone(exemplo.propostas);

describe('converterPreco', () => {
  it('mantém o preço quando a unidade é a mesma', () => {
    const r = converterPreco({ precoUnitario: 51, unidadeDoPreco: 'saco', unidadeBase: 'saco' });
    expect(r).toMatchObject({ ok: true, precoBase: 51, convertido: false });
  });

  it('converte milheiro para unidade', () => {
    const r = converterPreco({ precoUnitario: 1150, unidadeDoPreco: 'milheiro', unidadeBase: 'un' });
    expect(r.precoBase).toBe(1.15);
    expect(r.convertido).toBe(true);
  });

  it('usa o fator informado (barra de 1,20 m)', () => {
    const r = converterPreco({ precoUnitario: 19.2, unidadeDoPreco: 'barra', unidadeBase: 'm', fatorParaBase: 1.2 });
    expect(r.precoBase).toBe(16);
  });

  it('recusa unidade desconhecida em vez de chutar', () => {
    const r = converterPreco({ precoUnitario: 10, unidadeDoPreco: 'barra', unidadeBase: 'm' });
    expect(r.ok).toBe(false);
    expect(r.motivo).toContain('fator de conversão');
  });

  it('recusa preço ausente ou negativo', () => {
    expect(converterPreco({ precoUnitario: null, unidadeBase: 'un' }).ok).toBe(false);
    expect(converterPreco({ precoUnitario: -1, unidadeBase: 'un' }).ok).toBe(false);
  });
});

describe('normalização de unidades', () => {
  it.each([
    ['sacos', 'saco'], ['Saco', 'saco'], ['sc', 'saco'],
    ['metros', 'm'], ['MT', 'm'], ['mts', 'm'],
    ['unidades', 'un'], ['Und.', 'un'], ['pç', 'un'], ['peças', 'un'],
    ['quilos', 'kg'], ['litros', 'l'], ['barras', 'barra'], ['milheiros', 'milheiro'], ['latas', 'lata']
  ])('%s vira %s', (entrada, esperado) => {
    expect(normalizarUnidade(entrada)).toBe(esperado);
  });

  it('trata plural e singular como a mesma unidade ao converter', () => {
    expect(converterPreco({ precoUnitario: 51, unidadeDoPreco: 'saco', unidadeBase: 'sacos' })).toMatchObject({ ok: true, precoBase: 51, convertido: false });
    expect(converterPreco({ precoUnitario: 16, unidadeDoPreco: 'm', unidadeBase: 'metros' })).toMatchObject({ ok: true, precoBase: 16 });
  });

  it('converte milheiros mesmo quando o pedido diz “unidades”', () => {
    const r = converterPreco({ precoUnitario: 1150, unidadeDoPreco: 'Milheiros', unidadeBase: 'unidades' });
    expect(r).toMatchObject({ ok: true, precoBase: 1.15, convertido: true });
  });

  it('continua recusando unidades diferentes que não sabe converter', () => {
    expect(converterPreco({ precoUnitario: 10, unidadeDoPreco: 'caixa', unidadeBase: 'm' }).ok).toBe(false);
    expect(converterPreco({ precoUnitario: 10, unidadeDoPreco: 'saco', unidadeBase: 'barra' }).ok).toBe(false);
  });
});

describe('compararPropostas com dados fictícios', () => {
  it('calcula subtotais, fretes e totais', () => {
    const r = comparar();
    const por = Object.fromEntries(r.propostas.map((p) => [p.id, p]));
    expect(por.A.subtotal).toBe(1572);
    expect(por.A.total).toBe(1612);
    expect(por.B.total).toBe(1679);
    expect(por.D.subtotal).toBe(1521);
    expect(por.D.total).toBe(1566);
  });

  it('aplica frete grátis acima do mínimo', () => {
    const c = comparar().propostas.find((p) => p.id === 'C');
    expect(c.frete).toBe(0);
    expect(c.total).toBe(1725);
    expect(c.alertas.some((a) => a.includes('Frete 0,00'))).toBe(false);
  });

  it('calcula o preço à vista por percentual, sem descontar o frete', () => {
    const a = comparar().propostas.find((p) => p.id === 'A');
    expect(a.totalAVista).toBe(1533.4); // 1572 × 0,95 = 1493,40; mais o frete de 40
  });

  it('converte o milheiro e avisa', () => {
    const d = comparar().propostas.find((p) => p.id === 'D');
    expect(d.linhas.find((l) => l.chave === 'tijolo').precoUnitarioBase).toBe(1.15);
    expect(d.alertas.some((a) => a.includes('convertido'))).toBe(true);
  });

  it('ranqueia só propostas completas e vigentes e recomenda a de menor total', () => {
    const r = comparar();
    expect(r.ranking).toEqual(['D', 'A', 'B', 'C']);
    expect(r.recomendacao.id).toBe('D');
    expect(r.recomendacao.economiaSobreSegunda).toBe(46);
    expect(r.recomendacao.observacao).toContain('humana');
  });

  it('trata a proposta que não cotou tudo como parcial e não comparável', () => {
    const r = comparar();
    expect(r.propostas.find((p) => p.id === 'E').comparavel).toBe(false);
    expect(r.propostas.find((p) => p.id === 'A').comparavel).toBe(true);
    expect(r.parciais).toEqual([{ id: 'E', faltando: ['cimento', 'tijolo', 'trelica'] }]);
    expect(r.ranking).not.toContain('E');
  });

  it('exclui proposta vencida da recomendação, mas a mantém na lista', () => {
    const ps = clone();
    ps.find((p) => p.id === 'D').validade = '2026-12-13';
    const r = comparar(ps);
    expect(r.vencidas).toEqual(['D']);
    expect(r.ranking).not.toContain('D');
    expect(r.recomendacao.id).toBe('A');
    expect(r.propostas.find((p) => p.id === 'D').alertas.some((a) => a.includes('vencida'))).toBe(true);
  });

  it('avisa quando a validade ou o prazo não foram informados', () => {
    const b = comparar().propostas.find((p) => p.id === 'B');
    expect(b.alertas).toContain('Validade da proposta não informada.');
  });

  it('inclui o aviso de fornecedor não verificado nas ressalvas', () => {
    const r = comparar();
    expect(r.recomendacao.ressalvas.some((x) => x.includes('não verificado'))).toBe(true);
  });

  it('não recomenda quando nenhuma proposta serve', () => {
    const r = comparar([exemplo.propostas.find((p) => p.id === 'E')]);
    expect(r.recomendacao).toBeNull();
    expect(r.motivoSemRecomendacao).toContain('Nenhuma');
  });

  it('muda a recomendação pelo critério à vista', () => {
    const r = comparar(exemplo.propostas, { criterio: 'avista' });
    expect(r.recomendacao.criterio).toBe('avista');
    expect(r.ranking[0]).toBe('A'); // A: 1533,40 à vista contra D: 1566 sem desconto
  });

  it('monta a matriz de preços e o menor preço por item', () => {
    const r = comparar();
    expect(r.matrizPrecos.cimento.D).toBe(49.5);
    expect(r.menorPrecoPorItem.tijolo).toEqual({ id: 'D', preco: 1.15 });
    expect(r.menorPrecoPorItem.trelica).toEqual({ id: 'D', preco: 15.5 });
  });

  it('é determinística e não altera os dados de entrada', () => {
    const antes = JSON.stringify(exemplo);
    const r1 = comparar();
    const r2 = comparar();
    expect(r1).toEqual(r2);
    expect(JSON.stringify(exemplo)).toBe(antes);
  });

  it('avisa quando o fornecedor cotou quantidade diferente da pedida', () => {
    const ps = clone();
    ps.find((p) => p.id === 'A').itens[0].quantidade = 10;
    const a = comparar(ps).propostas.find((p) => p.id === 'A');
    expect(a.alertas.some((x) => x.includes('cotou 10'))).toBe(true);
  });

  it('exige a data de hoje e um pedido com itens', () => {
    expect(() => compararPropostas(exemplo.pedido, [])).toThrow('hoje');
    expect(() => compararPropostas({ itens: [] }, [], { hoje: '2026-12-14' })).toThrow('itens');
    expect(() => compararPropostas(exemplo.pedido, [], { hoje: '14/12/2026' })).not.toThrow(); // sem propostas, não calcula validade
  });
});

describe('orçamento real nº 328918 (Bento Construções, 18/11/2026)', () => {
  const pedido = {
    itens: [
      { chave: 'cimento', descricao: 'Cimento CP-II Z32 50 kg', quantidade: 1, unidadeBase: 'saco' },
      { chave: 'tijolo', descricao: 'Tijolo 8 furos 9x19x19', quantidade: 15, unidadeBase: 'un' },
      { chave: 'trelica', descricao: 'Treliça concretada', quantidade: 2.4, unidadeBase: 'm' }
    ]
  };
  const p01 = {
    id: 'P01', fornecedor: 'Bento Construções', statusFornecedor: 'Em verificação',
    validade: '2026-11-27', prazoEntregaDias: null, frete: 0, freteIncluso: null, precoAVistaTotal: 102,
    itens: [
      { chave: 'cimento', precoUnitario: 51, unidadeDoPreco: 'saco' },
      { chave: 'tijolo', precoUnitario: 1.2, unidadeDoPreco: 'un' },
      { chave: 'trelica', precoUnitario: 16, unidadeDoPreco: 'm', ambiguidade: 'quantidade 2,4 sem unidade na tabela; a observação diz “2 TRELIÇA DE 1,20 MTS”, então entendi metros.' }
    ]
  };

  it('reproduz os totais do documento e os alertas conhecidos', () => {
    const r = compararPropostas(pedido, [p01], { hoje: '2026-12-14' });
    const p = r.propostas[0];
    expect(p.subtotal).toBe(107.4);
    expect(p.total).toBe(107.4);
    expect(p.totalAVista).toBe(102);
    expect(p.descontoAVistaPct).toBe(5.03);
    expect(p.validade).toMatchObject({ dias: -17, vencida: true });
    expect(p.alertas.some((a) => a.includes('Frete 0,00 sem dizer'))).toBe(true);
    expect(p.alertas.some((a) => a.includes('Prazo de entrega não informado'))).toBe(true);
    expect(p.alertas.some((a) => a.includes('Treliça concretada: quantidade 2,4 sem unidade'))).toBe(true);
    expect(r.recomendacao).toBeNull();
  });
});

describe('diasEntre', () => {
  it('conta dias corridos entre datas ISO', () => {
    expect(diasEntre('2026-12-14', '2026-12-23')).toBe(9);
    expect(diasEntre('2026-12-14', '2026-12-13')).toBe(-1);
    expect(() => diasEntre('14/12/2026', '2026-12-23')).toThrow('Data inválida');
  });
});

describe('ehErroFatal', () => {
  it('reconhece crédito insuficiente e chave inválida', () => {
    expect(ehErroFatal({ status: 400, message: '400 Your credit balance is too low to access the Anthropic API.' })).toBe(true);
    expect(ehErroFatal({ status: 401, message: 'x' })).toBe(true);
    expect(ehErroFatal({ status: 403, message: 'x' })).toBe(true);
  });

  it('não trata erro comum como fatal', () => {
    expect(ehErroFatal({ status: 429, message: 'rate limit' })).toBe(false);
    expect(ehErroFatal(new Error('A resposta foi cortada por max_tokens'))).toBe(false);
    expect(ehErroFatal(undefined)).toBe(false);
  });
});

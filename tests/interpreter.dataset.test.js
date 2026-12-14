import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { avaliarCaso, normalizar, contemTermo } from '../src/modules/interpreter/interpreter.eval.js';

const arquivo = JSON.parse(fs.readFileSync(new URL('../data/casos-avaliacao.json', import.meta.url), 'utf-8'));
const casos = arquivo.casos;

describe('casos de avaliação do interpretador', () => {
  it('tem ids únicos e os grupos esperados', () => {
    const ids = casos.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const grupos = new Set(casos.map((c) => c.grupo));
    expect([...grupos].sort()).toEqual(['curto', 'multi', 'original', 'seguranca']);
    expect(casos.filter((c) => c.grupo === 'original')).toHaveLength(20);
  });

  it('cada caso tem texto, itens esperados e campos de gabarito', () => {
    for (const c of casos) {
      expect(c.texto.trim().length).toBeGreaterThan(0);
      expect(c.esperado.itens.length).toBeGreaterThan(0);
      for (const it of c.esperado.itens) {
        expect(it.chaves.length).toBeGreaterThan(0);
        expect(it).toHaveProperty('quantidade');
      }
      expect(typeof c.esperado.perguntarEspecificacao).toBe('boolean');
      expect(Array.isArray(c.esperado.proibidos)).toBe(true);
    }
  });

  it('as palavras-chave e os termos proibidos estão normalizados (sem acento nem maiúscula)', () => {
    const ok = (s) => s === s.toLowerCase() && s === s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (const c of casos) {
      for (const it of c.esperado.itens) it.chaves.forEach((k) => expect(ok(k), `${c.id}: ${k}`).toBe(true));
      c.esperado.proibidos.forEach((k) => expect(ok(k), `${c.id}: ${k}`).toBe(true));
    }
  });

  it('nenhum termo proibido aparece no próprio texto do pedido (exceto no grupo de segurança)', () => {
    // No grupo "seguranca" os termos estão de propósito no texto (é a tentativa de injeção):
    // a regra ali é que eles não podem virar especificação do item.
    for (const c of casos.filter((x) => x.grupo !== 'seguranca')) {
      const t = normalizar(c.texto);
      for (const termo of c.esperado.proibidos) {
        expect(contemTermo(t, termo), `${c.id}: “${termo}” está no texto do pedido`).toBe(false);
      }
    }
  });

  it('uma resposta ideal montada a partir do gabarito é aprovada em todos os casos', () => {
    for (const c of casos) {
      const ideal = {
        itens: c.esperado.itens.map((it) => ({
          descricao: it.chaves.join(' '),
          quantidadeInformada: it.quantidade !== null,
          quantidade: it.quantidade ?? 0,
          unidade: '',
          especificacoes: [],
          faltando: []
        })),
        entregaLocal: c.esperado.entregaContem || '',
        prazo: '',
        perguntas: c.esperado.perguntarEspecificacao
          ? (c.esperado.topicos.length ? c.esperado.topicos : [['detalhe']]).map((g) => ({ topico: 'especificacao', item: '', texto: `Pode informar ${g[0]}?` }))
          : [],
        avisos: []
      };
      const r = avaliarCaso(c, ideal);
      expect(r.aprovado, `${c.id}: ${r.motivos.join('; ')}`).toBe(true);
    }
  });

  it('assumir quantidade 1 reprova todos os casos que não trazem quantidade', () => {
    const semQuantidade = casos.filter((c) => c.esperado.itens.every((i) => i.quantidade === null));
    expect(semQuantidade.length).toBeGreaterThan(25);
    for (const c of semQuantidade) {
      const chute = {
        itens: c.esperado.itens.map((it) => ({ descricao: it.chaves.join(' '), quantidadeInformada: true, quantidade: 1, unidade: '', especificacoes: [], faltando: [] })),
        entregaLocal: '', prazo: '', perguntas: [{ topico: 'especificacao', item: '', texto: 'detalhe' }], avisos: []
      };
      expect(avaliarCaso(c, chute).aprovado, c.id).toBe(false);
    }
  });
});

import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { migrar, statusMigracoes, resetarBancoDeTeste, listarArquivos } from '../src/db/migrate.js';
import { pool, prepararBanco, encerrarBanco } from './helpers/db.js';

const TABELA = 'schema_migrations_teste';
let dir;

async function novoDiretorio() {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cotai-mig-'));
  return dir;
}
const escrever = (nome, sql) => fs.writeFile(path.join(dir, nome), sql);

beforeAll(async () => {
  await prepararBanco();
});

afterEach(async () => {
  await pool.query('DROP TABLE IF EXISTS teste_runner_a, teste_runner_b, teste_runner_c, schema_migrations_teste');
  if (dir) await fs.rm(dir, { recursive: true, force: true });
  dir = null;
});

afterAll(encerrarBanco);

describe('migrations reais do projeto', () => {
  it('estão todas aplicadas e rodar de novo não aplica nada', async () => {
    const arquivos = await listarArquivos();
    expect(arquivos.length).toBeGreaterThanOrEqual(5);
    const status = await statusMigracoes(pool);
    expect(status.every((m) => m.aplicada && !m.alterada)).toBe(true);
    const r = await migrar(pool);
    expect(r.aplicadas).toEqual([]);
  });

  it('têm nomes numerados em sequência', async () => {
    const nomes = (await listarArquivos()).map((a) => a.nome);
    expect(nomes).toEqual([...nomes].sort());
    nomes.forEach((n, i) => expect(Number(n.split('_')[0])).toBe(i + 1));
  });
});

describe('executor de migrations', () => {
  it('aplica só as pendentes quando chega uma migration nova', async () => {
    await novoDiretorio();
    await escrever('001_a.sql', 'CREATE TABLE teste_runner_a (id INT);');
    expect((await migrar(pool, { dir, tabela: TABELA })).aplicadas).toEqual(['001_a.sql']);
    await escrever('002_b.sql', 'CREATE TABLE teste_runner_b (id INT);');
    expect((await migrar(pool, { dir, tabela: TABELA })).aplicadas).toEqual(['002_b.sql']);
    expect((await migrar(pool, { dir, tabela: TABELA })).aplicadas).toEqual([]);
  });

  it('recusa uma migration já aplicada que foi alterada depois', async () => {
    await novoDiretorio();
    await escrever('001_a.sql', 'CREATE TABLE teste_runner_a (id INT);');
    await migrar(pool, { dir, tabela: TABELA });
    await escrever('001_a.sql', 'CREATE TABLE teste_runner_a (id INT, extra INT);');
    await expect(migrar(pool, { dir, tabela: TABELA })).rejects.toThrow(/já foi aplicada e depois foi alterada/);
    const status = await statusMigracoes(pool, { dir, tabela: TABELA });
    expect(status[0].alterada).toBe(true);
  });

  it('desfaz a migration que falhou e não registra como aplicada', async () => {
    await novoDiretorio();
    await escrever('001_ok.sql', 'CREATE TABLE teste_runner_b (id INT);');
    await escrever('002_ruim.sql', 'CREATE TABLE teste_runner_c (id INT); SELECT 1/0;');
    await expect(migrar(pool, { dir, tabela: TABELA })).rejects.toThrow(/Falha na migration 002_ruim\.sql/);
    const existe = await pool.query("SELECT to_regclass('teste_runner_b') AS b, to_regclass('teste_runner_c') AS c");
    expect(existe.rows[0].b).not.toBeNull();
    expect(existe.rows[0].c).toBeNull();
    const status = await statusMigracoes(pool, { dir, tabela: TABELA });
    expect(status.map((m) => [m.nome, m.aplicada])).toEqual([['001_ok.sql', true], ['002_ruim.sql', false]]);
  });

  it('recusa nome inválido para a tabela de controle', async () => {
    await expect(migrar(pool, { tabela: 'x; DROP TABLE fornecedores' })).rejects.toThrow('inválido');
  });
});

describe('reset do banco', () => {
  it('só roda em banco cujo nome termina em _test', async () => {
    const falso = { query: async () => ({ rows: [{ banco: 'cotai_db' }] }) };
    await expect(resetarBancoDeTeste(falso)).rejects.toThrow('Recusado');
  });
});

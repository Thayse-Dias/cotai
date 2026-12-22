import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import app from '../../src/app.js';

const raizWeb = path.resolve(process.cwd(), 'web');
function arquivos(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? arquivos(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
const js = arquivos(path.join(raizWeb, 'js'));

// O varredor olha só o código: comentários que explicam a regra ("não use innerHTML") não contam.
const semComentarios = (codigo) => codigo.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');

describe('regras de segurança do código da interface', () => {
  it.each([
    ['innerHTML', /\binnerHTML\b/], ['outerHTML', /\bouterHTML\b/], ['insertAdjacentHTML', /insertAdjacentHTML/],
    ['document.write', /document\.write/], ['eval', /\beval\s*\(/], ['new Function', /new\s+Function/],
    ['armazenamento do navegador', /localStorage|sessionStorage|indexedDB/], ['cookies', /document\.cookie/]
  ])('nenhum arquivo de web/js usa %s', (_nome, padrao) => {
    for (const arq of js) {
      expect(padrao.test(semComentarios(fs.readFileSync(arq, 'utf-8'))), `${path.relative(raizWeb, arq)} usa ${_nome}`).toBe(false);
    }
  });

  it('a página não tem script, estilo nem evento inline (compatível com a CSP)', () => {
    const html = fs.readFileSync(path.join(raizWeb, 'index.html'), 'utf-8');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
    expect(html).not.toMatch(/\sstyle\s*=/i);
    expect(html).not.toMatch(/<style/i);
    expect(html).not.toMatch(/https?:\/\//i); // nenhum recurso externo
  });

  it('a página tem os pontos de acessibilidade básicos', () => {
    const html = fs.readFileSync(path.join(raizWeb, 'index.html'), 'utf-8');
    expect(html).toMatch(/<html lang="pt-BR">/);
    expect(html).toMatch(/name="viewport"/);
    expect(html).toMatch(/<main id="conteudo"/);
    expect(html).toMatch(/role="status" aria-live="polite"/);
    expect(html).toMatch(/class="pular"/);
    expect(html).toMatch(/<nav id="menu" aria-label=/);
  });

  it('o CSS não carrega nada de fora', () => {
    expect(fs.readFileSync(path.join(raizWeb, 'css', 'estilo.css'), 'utf-8')).not.toMatch(/@import|url\(\s*['"]?https?:/i);
  });
});

describe('o varredor de segurança', () => {
  it('ignora comentários, mas pega o uso real', () => {
    expect(/\binnerHTML\b/.test(semComentarios('// nunca use innerHTML\n/* nem innerHTML */\nconst a = 1;'))).toBe(false);
    expect(/\binnerHTML\b/.test(semComentarios('// ok\nel.innerHTML = dado;'))).toBe(true);
    expect(/localStorage/.test(semComentarios('window.localStorage.setItem("k", v);'))).toBe(true);
  });
});

describe('arquivos servidos pelo Express', () => {
  const chaveGuardada = process.env.API_KEY;
  afterEach(() => { if (chaveGuardada === undefined) delete process.env.API_KEY; else process.env.API_KEY = chaveGuardada; });

  it('serve a página inicial com os cabeçalhos de segurança', async () => {
    const r = await request(app).get('/');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
    expect(r.headers['content-security-policy']).toContain("default-src 'self'");
    expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['referrer-policy']).toBe('no-referrer');
    expect(r.text).toContain('<title>CotAI</title>');
  });

  it('serve o JavaScript e o CSS com o tipo certo', async () => {
    const boot = await request(app).get('/js/boot.js');
    expect(boot.status).toBe(200);
    expect(boot.headers['content-type']).toMatch(/javascript/);
    const css = await request(app).get('/css/estilo.css');
    expect(css.status).toBe(200);
    expect(css.headers['content-type']).toContain('text/css');
  });

  it('não entrega arquivos fora da pasta web', async () => {
    for (const caminho of ['/..%2fpackage.json', '/%2e%2e/package.json', '/js/..%2f..%2f.env', '/.env']) {
      const r = await request(app).get(caminho);
      expect(r.status, caminho).not.toBe(200);
      expect(r.text).not.toContain('cotai-backend');
    }
  });

  it('a interface é servida sem chave, mas a API continua protegida', async () => {
    process.env.API_KEY = 'chave-do-teste';
    expect((await request(app).get('/')).status).toBe(200);
    expect((await request(app).get('/api/pedidos')).status).toBe(401);
  });

  it('rota de API inexistente continua devolvendo JSON 404, e o /health segue funcionando', async () => {
    delete process.env.API_KEY;
    const r = await request(app).get('/api/nao-existe');
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ status: 'error', message: 'Rota não encontrada' });
    expect((await request(app).get('/health')).status).toBe(200);
  });
});

// Caminhos dos módulos importados por cada arquivo (só os relativos).
function importsRelativos(arquivo) {
  const codigo = semComentarios(fs.readFileSync(arquivo, 'utf-8'));
  const achados = [...codigo.matchAll(/(?:from|import)\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map((m) => m[1]);
  return achados.map((rel) => path.resolve(path.dirname(arquivo), rel));
}

// Confere, nome por nome, que o caminho existe com a MESMA caixa de letras (no Windows, não faz diferença;
// no Linux do CI, sim).
function existeComCaixaExata(caminho) {
  const partes = path.relative(path.parse(caminho).root, caminho).split(path.sep);
  let atual = path.parse(caminho).root;
  for (const parte of partes) {
    if (!fs.readdirSync(atual).includes(parte)) return false;
    atual = path.join(atual, parte);
  }
  return true;
}

describe('módulos da interface', () => {
  it('todo import aponta para um arquivo que existe, com a caixa de letras exata', () => {
    const problemas = [];
    for (const arq of js) {
      for (const alvo of importsRelativos(arq)) {
        if (!existeComCaixaExata(alvo)) problemas.push(`${path.relative(raizWeb, arq)} -> ${path.relative(raizWeb, alvo)}`);
      }
    }
    expect(problemas).toEqual([]);
  });

  it('o Express entrega cada módulo de web/js como JavaScript', async () => {
    for (const arq of js) {
      const url = '/' + path.relative(raizWeb, arq).split(path.sep).join('/');
      const r = await request(app).get(url);
      expect(r.status, url).toBe(200);
      expect(r.headers['content-type'], url).toMatch(/javascript/);
    }
  });

  it('a página carrega o ponto de entrada certo e ele existe', () => {
    const html = fs.readFileSync(path.join(raizWeb, 'index.html'), 'utf-8');
    const m = /<script type="module" src="([^"]+)"/.exec(html);
    expect(m).not.toBeNull();
    expect(existeComCaixaExata(path.join(raizWeb, m[1]))).toBe(true);
    const css = /<link rel="stylesheet" href="([^"]+)"/.exec(html);
    expect(existeComCaixaExata(path.join(raizWeb, css[1]))).toBe(true);
  });
});

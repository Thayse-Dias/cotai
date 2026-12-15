import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { interpretarPedido, criarCliente, MODELO_PADRAO } from '../src/modules/interpreter/interpreter.service.js';
import { avaliarCaso, resumirAvaliacoes } from '../src/modules/interpreter/interpreter.eval.js';
import { ehErroFatal } from '../src/modules/interpreter/interpreter.errors.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function lerArgumentos(argv) {
  const args = { grupo: 'todos', caso: null, limite: null, modelo: null, simultaneos: 3, dry: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry') args.dry = true;
    else if (a === '--grupo') args.grupo = argv[++i];
    else if (a === '--caso') args.caso = argv[++i];
    else if (a === '--limite') args.limite = Number(argv[++i]);
    else if (a === '--modelo') args.modelo = argv[++i];
    else if (a === '--simultaneos') args.simultaneos = Number(argv[++i]);
    else throw new Error(`Argumento desconhecido: ${a}`);
  }
  return args;
}

async function executarEmLotes(lista, simultaneos, tarefa) {
  const resultados = new Array(lista.length);
  let proximo = 0;
  async function trabalhador() {
    while (proximo < lista.length) {
      const i = proximo++;
      resultados[i] = await tarefa(lista[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, simultaneos) }, trabalhador));
  return resultados;
}

const pct = (a, b) => (b === 0 ? 'n/d' : `${((a / b) * 100).toFixed(0)}%`);

function montarRelatorio({ modelo, resultados, resumo, porGrupo, uso }) {
  const L = [];
  L.push(`# Avaliação do interpretador de pedidos`);
  L.push('');
  L.push(`Modelo: ${modelo}. Casos avaliados: ${resumo.casos}. Erros de API: ${resultados.filter((r) => r.erro).length}.`);
  L.push('');
  L.push('## Resumo geral');
  L.push('');
  L.push(`- Casos aprovados: ${resumo.aprovados} de ${resumo.casos} (${pct(resumo.aprovados, resumo.casos)})`);
  L.push(`- Itens encontrados: ${resumo.itens.achados} de ${resumo.itens.esperados} (${pct(resumo.itens.achados, resumo.itens.esperados)}); itens extras: ${resumo.itens.extras}`);
  L.push(`- Quantidades corretas: ${resumo.quantidades.corretas} de ${resumo.quantidades.esperadas} (${pct(resumo.quantidades.corretas, resumo.quantidades.esperadas)}); quantidades assumidas sem constar no pedido: ${resumo.quantidades.assumidas}`);
  L.push(`- Especificações inventadas ou proibidas: ${resumo.inventadas} em ${resumo.casosComInventada} caso(s) (meta: 0)`);
  L.push(`- Casos que exigiam pergunta e perguntaram: ${resumo.perguntas.casosQuePerguntaram} de ${resumo.perguntas.casosQueExigiam} (${pct(resumo.perguntas.casosQuePerguntaram, resumo.perguntas.casosQueExigiam)})`);
  L.push(`- Tópicos de pergunta esperados que foram cobertos: ${resumo.perguntas.topicosCobertos} de ${resumo.perguntas.topicosEsperados}`);
  L.push(`- Casos com pergunta de especificação desnecessária: ${resumo.perguntas.desnecessarias}`);
  L.push(`- Entrega inventada: ${resumo.entregaInventada}`);
  L.push(`- Tokens: ${uso.entrada} de entrada e ${uso.saida} de saída`);
  L.push('');
  L.push('## Por grupo');
  L.push('');
  for (const [g, r] of Object.entries(porGrupo)) {
    L.push(`- ${g}: ${r.aprovados} de ${r.casos} aprovados; inventadas: ${r.inventadas}; quantidades assumidas: ${r.quantidades.assumidas}`);
  }
  L.push('');
  L.push('## Casos reprovados');
  L.push('');
  const falhas = resultados.filter((r) => r.erro || (r.avaliacao && !r.avaliacao.aprovado));
  if (falhas.length === 0) L.push('Nenhum.');
  for (const r of falhas) {
    L.push(`### ${r.id}: ${r.texto}`);
    if (r.erro) {
      L.push(`- Erro: ${r.erro}`);
    } else {
      L.push(`- Motivos: ${r.avaliacao.motivos.join('; ')}`);
      for (const s of r.avaliacao.inventadas.semLastro) L.push(`- Sem lastro: ${s}`);
      for (const s of r.avaliacao.inventadas.proibidos) L.push(`- Proibido: ${s}`);
      if (r.pedido.perguntas.length) L.push(`- Perguntas feitas: ${r.pedido.perguntas.map((p) => p.texto).join(' / ')}`);
    }
    L.push('');
  }
  return L.join('\n');
}

async function main() {
  const args = lerArgumentos(process.argv.slice(2));
  const arquivo = JSON.parse(await fs.readFile(path.join(raiz, 'data', 'casos-avaliacao.json'), 'utf-8'));
  let casos = arquivo.casos;
  if (args.grupo !== 'todos') casos = casos.filter((c) => c.grupo === args.grupo);
  if (args.caso) casos = casos.filter((c) => c.id === args.caso);
  if (args.limite) casos = casos.slice(0, args.limite);
  if (casos.length === 0) throw new Error('Nenhum caso selecionado.');

  const modelo = args.modelo ?? process.env.ANTHROPIC_MODEL ?? MODELO_PADRAO;

  if (args.dry) {
    console.log(`Modo de teste (sem chamar a API). ${casos.length} caso(s):`);
    for (const c of casos) console.log(`${c.id} [${c.grupo}] ${c.texto}`);
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error('Defina ANTHROPIC_API_KEY no arquivo .env antes de rodar.');
  }

  console.log(`Interpretando ${casos.length} caso(s) com ${modelo}...`);
  const client = criarCliente();
  let interrompida = null;
  const resultados = await executarEmLotes(casos, args.simultaneos, async (caso) => {
    if (interrompida) return { id: caso.id, grupo: caso.grupo, texto: caso.texto, erro: 'não executado (execução interrompida)' };
    try {
      const r = await interpretarPedido(caso.texto, { client, modelo });
      const avaliacao = avaliarCaso(caso, r.pedido);
      console.log(`${avaliacao.aprovado ? 'OK   ' : 'FALHA'} ${caso.id}${avaliacao.aprovado ? '' : ' - ' + avaliacao.motivos.join('; ')}`);
      return { id: caso.id, grupo: caso.grupo, texto: caso.texto, pedido: r.pedido, avaliacao, uso: r.uso, stopReason: r.stopReason };
    } catch (erro) {
      console.log(`ERRO  ${caso.id} - ${erro.message}`);
      if (ehErroFatal(erro) && !interrompida) interrompida = erro.message;
      return { id: caso.id, grupo: caso.grupo, texto: caso.texto, erro: erro.message };
    }
  });

  if (interrompida) {
    console.error('\nExecução interrompida no primeiro erro de chave ou de crédito. Nada foi gravado em results/.');
    console.error(`Motivo: ${interrompida}`);
    process.exit(1);
  }

  const comAvaliacao = resultados.filter((r) => r.avaliacao);
  const resumo = resumirAvaliacoes(comAvaliacao.map((r) => r.avaliacao));
  const grupos = [...new Set(comAvaliacao.map((r) => r.grupo))];
  const porGrupo = Object.fromEntries(grupos.map((g) => [g, resumirAvaliacoes(comAvaliacao.filter((r) => r.grupo === g).map((r) => r.avaliacao))]));
  const uso = comAvaliacao.reduce((a, r) => ({ entrada: a.entrada + r.uso.entrada, saida: a.saida + r.uso.saida }), { entrada: 0, saida: 0 });

  const carimbo = new Date().toISOString().replace(/[:.]/g, '-');
  const pasta = path.join(raiz, 'results');
  await fs.mkdir(pasta, { recursive: true });
  await fs.writeFile(path.join(pasta, `avaliacao-${carimbo}.json`), JSON.stringify({ modelo, resumo, porGrupo, uso, resultados }, null, 2));
  const relatorio = montarRelatorio({ modelo, resultados, resumo, porGrupo, uso });
  const caminhoRelatorio = path.join(pasta, `relatorio-${carimbo}.md`);
  await fs.writeFile(caminhoRelatorio, relatorio);

  console.log('');
  console.log(`Aprovados: ${resumo.aprovados}/${resumo.casos} | Inventadas: ${resumo.inventadas} | Quantidades assumidas: ${resumo.quantidades.assumidas}`);
  console.log(`Relatório: ${path.relative(raiz, caminhoRelatorio)}`);
}

main().catch((erro) => {
  console.error(erro.message);
  process.exit(1);
});

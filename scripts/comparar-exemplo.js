import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compararPropostas, brl } from '../src/modules/comparison/compare.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dados = JSON.parse(await fs.readFile(path.join(raiz, 'data', 'propostas.exemplo.json'), 'utf-8'));
const criterio = process.argv.includes('--avista') ? 'avista' : 'total';

const r = compararPropostas(dados.pedido, dados.propostas, { hoje: dados.hoje, criterio });

console.log(`\n${dados.aviso}`);
console.log(`Data de referência: ${dados.hoje} | critério: ${criterio}\n`);
console.log('Pedido:');
for (const i of dados.pedido.itens) console.log(`  - ${i.quantidade} ${i.unidadeBase} de ${i.descricao}`);

console.log('\nPropostas:');
for (const p of r.propostas) {
  const status = !p.cobertura.completa ? 'PARCIAL' : p.validade.vencida ? 'VENCIDA' : 'ok';
  console.log(`\n  [${p.id}] ${p.fornecedor} (${p.statusFornecedor}) - ${status}`);
  if (p.comparavel) {
    console.log(`      itens cotados: ${p.cobertura.cotados}/${p.cobertura.total} | subtotal ${brl(p.subtotal)} | frete ${brl(p.frete)} | total ${brl(p.total)}${p.totalAVista !== null ? ` | à vista ${brl(p.totalAVista)}` : ''}`);
  } else {
    console.log(`      itens cotados: ${p.cobertura.cotados}/${p.cobertura.total} | não comparável pelo total (faltam: ${p.faltando.join(', ')})`);
  }
  for (const a of p.alertas) console.log(`      ! ${a}`);
}

console.log(`\nRanking (propostas completas e vigentes): ${r.ranking.join(' > ') || 'nenhum'}`);
if (r.recomendacao) {
  const x = r.recomendacao;
  console.log(`\nSugestão: ${x.fornecedor} (${brl(x.valor)})${x.economiaSobreSegunda !== null ? `, ${brl(x.economiaSobreSegunda)} (${String(x.economiaPercentual).replace('.', ',')}%) mais barato que a segunda` : ''}.`);
  for (const rs of x.ressalvas) console.log(`   ressalva: ${rs}`);
  console.log(`   ${x.observacao}`);
} else {
  console.log(`\nSem sugestão: ${r.motivoSemRecomendacao}`);
}

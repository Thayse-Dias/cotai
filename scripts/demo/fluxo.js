import http from 'node:http';
import { semearFornecedores } from '../../src/modules/suppliers/suppliers.repository.js';

// Demonstração do fluxo completo pela API, com fornecedores e preços FICTÍCIOS.
// Roda só em banco de teste (nome terminado em _test): zera as tabelas antes de começar.

const TABELAS = [
  'audit_log', 'aprovacoes', 'proposta_ambiguidades', 'proposta_itens', 'propostas',
  'envios', 'pedido_perguntas', 'pedido_itens', 'pedidos', 'fornecedores'
];

export const FORNECEDORES_DEMO = [
  { codigo: 'F91', nome: 'Depósito Modelo A (fictício)', categoria: 'construcao_geral', bairro: 'Barro Duro', verificacaoContato: 'ok' },
  { codigo: 'F92', nome: 'Construções Modelo B (fictício)', categoria: 'construcao_geral', bairro: 'Jacintinho' },
  { codigo: 'F93', nome: 'Centro de Materiais C (fictício)', categoria: 'construcao_geral', bairro: 'Pinheiro' }
].map((f) => ({ ...f, fonte: 'Demonstração: dados fictícios', produtosAtendidos: 'Dados fictícios para demonstração' }));

const brl = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function maisDias(isoHoje, dias) {
  const [a, m, d] = isoHoje.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

export async function executarDemo({ app, pool, saida = console.log, pausar = async () => {}, chave = process.env.API_KEY }) {
  const { rows } = await pool.query('SELECT current_database() AS banco');
  if (!rows[0].banco.endsWith('_test')) {
    throw new Error(`Recusado: a demonstração só roda em banco de teste (nome terminado em _test). Banco atual: ${rows[0].banco}.`);
  }
  await pool.query(`TRUNCATE ${TABELAS.join(', ')} RESTART IDENTITY CASCADE`);
  await semearFornecedores(pool, FORNECEDORES_DEMO);

  const servidor = http.createServer(app);
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${servidor.address().port}`;

  async function chamar(metodo, caminho, corpo) {
    const r = await fetch(base + caminho, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(chave ? { 'X-API-Key': chave } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo)
    });
    const texto = await r.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { /* resposta sem JSON */ }
    return { status: r.status, corpo: json };
  }
  function exigir(resp, esperado, o_que) {
    if (resp.status !== esperado) {
      throw new Error(`Passo falhou (${o_que}): esperava ${esperado} e veio ${resp.status}: ${JSON.stringify(resp.corpo)}`);
    }
    return resp.corpo;
  }
  const titulo = async (n, texto) => { await pausar(); saida(`\n=== ${n}. ${texto} ===`); };
  const recusado = (resp, o_que) => saida(`   Recusado como esperado (${resp.status}): ${o_que} -> ${resp.corpo?.message}`);

  try {
    saida('CotAI: demonstração do fluxo completo (dados fictícios, banco de teste)');
    const hoje = app.locals.hoje();

    await titulo(1, 'Fornecedores cadastrados (só o contato de A já foi confirmado)');
    const lista = exigir(await chamar('GET', '/api/fornecedores'), 200, 'listar fornecedores');
    for (const f of lista.fornecedores) saida(`   ${f.codigo}  ${f.nome.padEnd(36)} status: ${f.statusGeral}`);

    await titulo(2, 'Um pedido sem quantidade não pode ser aprovado (o sistema nunca assume quantidade)');
    const semQtd = exigir(await chamar('POST', '/api/pedidos', {
      texto: 'tubo esgoto 100 3m',
      criadoPor: 'demo',
      interpretacao: {
        itens: [{ descricao: 'Tubo de esgoto 100 mm, 3 m', quantidadeInformada: false, quantidade: 0, unidade: '', especificacoes: [], faltando: ['série', 'quantidade'] }],
        entregaLocal: '', prazo: '', perguntas: [{ topico: 'quantidade', item: 'Tubo de esgoto', texto: 'Quantas barras?' }], avisos: []
      }
    }), 201, 'criar pedido sem quantidade');
    recusado(await chamar('POST', `/api/pedidos/${semQtd.id}/aprovar`, { aprovadoPor: 'demo' }), 'aprovar pedido sem quantidade');

    await titulo(3, 'Pedido completo, como a IA o devolveria depois de interpretar o texto do comprador');
    saida('   Texto: "preciso de 20 sacos de cimento, 300 tijolo 8 furos e 12m de treliça. entrega no tabuleiro"');
    const pedido = exigir(await chamar('POST', '/api/pedidos', {
      texto: 'preciso de 20 sacos de cimento, 300 tijolo 8 furos e 12m de treliça. entrega no tabuleiro',
      criadoPor: 'demo',
      interpretacao: {
        itens: [
          { descricao: 'Cimento CP II-Z-32, saco de 50 kg', quantidadeInformada: true, quantidade: 20, unidade: 'sacos', especificacoes: [], faltando: [] },
          { descricao: 'Tijolo cerâmico 8 furos', quantidadeInformada: true, quantidade: 300, unidade: 'unidades', especificacoes: [{ nome: 'furos', valor: '8', origem: 'texto', trecho: '8 furos' }], faltando: [] },
          { descricao: 'Treliça concretada', quantidadeInformada: true, quantidade: 12, unidade: 'metros', especificacoes: [], faltando: ['modelo', 'altura'] }
        ],
        entregaLocal: 'Tabuleiro do Martins', prazo: '',
        perguntas: [{ topico: 'especificacao', item: 'Treliça concretada', texto: 'Qual o modelo e a altura da treliça?' }],
        avisos: []
      }
    }), 201, 'criar pedido');
    for (const i of pedido.itens) saida(`   ${i.posicao}. ${i.quantidade} ${i.unidade} de ${i.descricao}`);
    saida(`   Pergunta pendente: ${pedido.perguntas[0].texto}`);

    await titulo(4, 'Preparar envios antes de aprovar é recusado');
    recusado(await chamar('POST', `/api/pedidos/${pedido.id}/envios`, { fornecedores: ['F91'] }), 'preparar envio de pedido não aprovado');

    await titulo(5, 'A pessoa responde a pergunta e aprova o pedido');
    exigir(await chamar('PATCH', `/api/pedidos/${pedido.id}/perguntas/${pedido.perguntas[0].id}`, { resposta: 'H12' }), 200, 'responder pergunta');
    const aprovado = exigir(await chamar('POST', `/api/pedidos/${pedido.id}/aprovar`, { aprovadoPor: 'demo' }), 200, 'aprovar pedido');
    saida(`   Pedido ${aprovado.id}: ${aprovado.status}, aprovado por ${aprovado.aprovadoPor}`);

    await titulo(6, 'Preparar a mensagem para 3 fornecedores (nada é enviado: a pessoa envia pelo canal que preferir)');
    const envios = exigir(await chamar('POST', `/api/pedidos/${pedido.id}/envios`, { fornecedores: ['F91', 'F92', 'F93'], canal: 'whatsapp', responsavel: 'demo' }), 201, 'preparar envios');
    saida('   Mensagem:');
    for (const linha of envios.envios[0].mensagem.split('\n')) saida(`      ${linha}`);
    for (const a of envios.avisos) saida(`   Aviso: ${a}`);

    await titulo(7, 'A pessoa registra que enviou');
    const idEnvio = {};
    for (const e of envios.envios) {
      const r = exigir(await chamar('PATCH', `/api/envios/${e.id}`, { status: 'enviado', responsavel: 'demo' }), 200, 'marcar envio');
      idEnvio[e.fornecedor.codigo] = r.id;
    }
    saida(`   ${Object.keys(idEnvio).length} envios marcados como enviados. Pedido agora: ${(await chamar('GET', `/api/pedidos/${pedido.id}`)).corpo.status}`);

    await titulo(8, 'Três propostas chegam em formatos diferentes, cada uma com suas armadilhas');
    const itensProposta = (cimento, tijolo, unTijolo, trelica) => [
      { posicaoItem: 1, descricaoOriginal: 'CIMENTO CP-II 50KG', quantidade: 20, unidadeDoPreco: 'saco', precoUnitario: cimento },
      { posicaoItem: 2, descricaoOriginal: 'TIJOLO 8 FUROS', quantidade: 300, unidadeDoPreco: unTijolo, precoUnitario: tijolo },
      { posicaoItem: 3, descricaoOriginal: 'TRELICA CONCRETADA', quantidade: 12, unidadeDoPreco: 'm', precoUnitario: trelica }
    ];
    const propA = { formato: 'pdf_sistema', validade: maisDias(hoje, 9), frete: 40, descontoAVistaPercentual: 5, itens: itensProposta(51, 1.2, 'un', 16) };
    propA.itens[2].ambiguidade = 'quantidade sem unidade na tabela; a observação cita barras de 1,20 m, então entendi metros';
    const propB = { formato: 'whatsapp_texto', frete: 60, itens: itensProposta(52, 1.25, 'un', 17) };
    const propC = { formato: 'foto', validade: maisDias(hoje, 5), frete: 45, itens: itensProposta(49.5, 1150, 'milheiro', 15.5) };
    const idProposta = {};
    for (const [cod, corpo, nota] of [
      ['F91', propA, 'PDF de sistema, com unidade ambígua na treliça'],
      ['F92', propB, 'texto de WhatsApp, sem validade'],
      ['F93', propC, 'foto de papel, tijolo cotado por milheiro']
    ]) {
      const r = exigir(await chamar('POST', `/api/envios/${idEnvio[cod]}/propostas`, { ...corpo, registradaPor: 'demo' }), 201, `registrar proposta ${cod}`);
      idProposta[cod] = r.propostaId;
      saida(`   ${cod}: ${nota} (ambiguidades pendentes: ${r.ambiguidadesPendentes})`);
    }

    await titulo(9, 'Comparação feita pelo código (a IA não faz conta)');
    const cmp = exigir(await chamar('GET', `/api/pedidos/${pedido.id}/comparacao`), 200, 'comparar');
    const res = cmp.resultado;
    saida(`   ${'Fornecedor'.padEnd(34)}${'Subtotal'.padStart(13)}${'Frete'.padStart(11)}${'Total'.padStart(13)}${'À vista'.padStart(13)}  Alertas`);
    for (const p of res.propostas) {
      saida(`   ${p.fornecedor.padEnd(34)}${brl(p.subtotal).padStart(13)}${brl(p.frete).padStart(11)}${brl(p.total).padStart(13)}${(p.totalAVista === null ? '-' : brl(p.totalAVista)).padStart(13)}  ${p.alertas.length}`);
    }
    const d = res.propostas.find((p) => p.fornecedorCodigo === 'F93');
    saida('   (o pedido diz “sacos”, “unidades”, “metros” e as propostas “saco”, “un”, “m”: o motor reconhece que é a mesma unidade)');
    saida(`   Tijolo de F93: ${brl(1150)} por milheiro virou ${brl(d.linhas.find((l) => l.chave.startsWith('tijolo')).precoUnitarioBase)} por unidade.`);
    const rec = res.recomendacao;
    saida(`   Sugestão: ${rec.fornecedor} (${brl(rec.valor)}), ${brl(rec.economiaSobreSegunda)} mais barato que a segunda.`);
    for (const r of rec.ressalvas) saida(`      ressalva: ${r}`);
    saida(`   ${rec.observacao}`);

    await titulo(10, 'A proposta com ambiguidade pendente não pode ser aprovada até a pessoa resolver');
    recusado(await chamar('POST', `/api/pedidos/${pedido.id}/aprovar-compra`, { propostaId: idProposta.F91, aprovadoPor: 'demo' }), 'aprovar proposta A com ambiguidade pendente');
    const amb = exigir(await chamar('GET', `/api/propostas/${idProposta.F91}/ambiguidades`), 200, 'listar ambiguidades').ambiguidades[0];
    exigir(await chamar('PATCH', `/api/ambiguidades/${amb.id}/resolver`, { resolucao: 'Loja confirmou: 2 barras de 1,20 m', resolvidaPor: 'demo' }), 200, 'resolver ambiguidade');
    saida('   Ambiguidade resolvida pela pessoa: "Loja confirmou: 2 barras de 1,20 m".');

    await titulo(11, 'A pessoa aprova a compra da proposta sugerida');
    const compra = exigir(await chamar('POST', `/api/pedidos/${pedido.id}/aprovar-compra`, { propostaId: idProposta.F93, aprovadoPor: 'demo', observacao: 'menor total' }), 200, 'aprovar compra');
    saida(`   Compra aprovada: ${compra.fornecedor.nome}, ${brl(compra.total)}. Pedido: ${compra.status}.`);
    recusado(await chamar('POST', `/api/pedidos/${pedido.id}/aprovar-compra`, { propostaId: idProposta.F93, aprovadoPor: 'demo' }), 'aprovar de novo');

    await titulo(12, 'Registro de auditoria (só aceita inclusão)');
    const log = await pool.query('SELECT ator, acao, entidade, entidade_id FROM audit_log ORDER BY id');
    for (const l of log.rows) saida(`   ${String(l.ator).padEnd(6)} ${l.acao.padEnd(24)} ${l.entidade} ${l.entidade_id}`);
    saida(`\nFim: ${log.rowCount} ações registradas. Todos os dados desta demonstração são fictícios.`);

    return { pedidoId: pedido.id, statusFinal: compra.status, recomendado: rec.fornecedor, valorRecomendado: rec.valor, totalAuditoria: log.rowCount, ranking: res.ranking };
  } finally {
    servidor.closeAllConnections?.();
    await new Promise((resolve) => servidor.close(resolve));
  }
}

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { pool, prepararBanco, limparBanco, encerrarBanco, criarFornecedor } from './helpers/db.js';
import {
  api, restaurarApp, trocarHoje, criarPedidoApi, pedidoAprovadoApi, criarFornecedores, pedidoComEnviosEnviados,
  propostaPadrao, registrarPropostaApi
} from './helpers/api.js';

beforeAll(prepararBanco);
beforeEach(async () => {
  await limparBanco();
  restaurarApp();
});
afterAll(encerrarBanco);

describe('envios (preparação das mensagens)', () => {
  it('recusa preparar envios de pedido ainda não aprovado', async () => {
    await criarFornecedores(['F01']);
    const p = await criarPedidoApi();
    const r = await api().post(`/api/pedidos/${p.id}/envios`).send({ fornecedores: ['F01'] });
    expect(r.status).toBe(409);
    expect(r.body.message).toContain('aprovado por uma pessoa');
  });

  it('prepara a mensagem com itens, entrega e a pergunta pendente, sem enviar nada', async () => {
    await criarFornecedores(['F01', 'F02']);
    const p = await pedidoAprovadoApi();
    const r = await api().post(`/api/pedidos/${p.id}/envios`).send({ fornecedores: ['F01', 'F02'], canal: 'whatsapp' });
    expect(r.status).toBe(201);
    expect(r.body.envios).toHaveLength(2);
    const e = r.body.envios[0];
    expect(e).toMatchObject({ status: 'preparado', canal: 'whatsapp', enviadoEm: null });
    expect(e.mensagem).toContain('• 20 saco de Cimento CP II-Z-32, saco de 50 kg (embalagem: 50 kg)');
    expect(e.mensagem).toContain('• 300 un de Tijolo cerâmico 8 furos');
    expect(e.mensagem).toContain('Entrega: Tabuleiro do Martins.');
    expect(e.mensagem).toContain('Pergunta: Qual o modelo e a altura da treliça?');
    expect(r.body.avisos).toHaveLength(2); // nenhum fornecedor está verificado
    expect(r.body.avisos[0]).toContain('ainda não foi verificado');
  });

  it('inclui a resposta já dada pelo comprador em vez da pergunta', async () => {
    await criarFornecedores(['F01']);
    const p = await criarPedidoApi();
    await api().patch(`/api/pedidos/${p.id}/perguntas/${p.perguntas[0].id}`).send({ resposta: 'H12' });
    await api().post(`/api/pedidos/${p.id}/aprovar`).send({ aprovadoPor: 'thays' });
    const r = await api().post(`/api/pedidos/${p.id}/envios`).send({ fornecedores: ['F01'] });
    expect(r.body.envios[0].mensagem).toContain('Informação: Qual o modelo e a altura da treliça? H12');
    expect(r.body.envios[0].mensagem).not.toContain('Pergunta:');
  });

  it('recusa fornecedor inexistente, inativo, repetido no corpo e já enviado', async () => {
    await criarFornecedores(['F01', 'F02']);
    await pool.query(`UPDATE fornecedores SET verificacao_existencia = 'falhou' WHERE codigo = 'F02'`);
    const p = await pedidoAprovadoApi();
    const url = `/api/pedidos/${p.id}/envios`;
    expect((await api().post(url).send({ fornecedores: ['F99'] })).status).toBe(404);
    const inativo = await api().post(url).send({ fornecedores: ['F02'] });
    expect(inativo.status).toBe(409);
    expect(inativo.body.message).toContain('F02');
    expect((await api().post(url).send({ fornecedores: ['F01', 'F01'] })).status).toBe(400);
    expect((await api().post(url).send({ fornecedores: [] })).status).toBe(400);
    expect((await api().post(url).send({ fornecedores: ['F01'] })).status).toBe(201);
    expect((await api().post(url).send({ fornecedores: ['F01'] })).status).toBe(409);
  });

  it('não grava nada se um dos fornecedores falhar (tudo ou nada)', async () => {
    await criarFornecedores(['F01']);
    const p = await pedidoAprovadoApi();
    const r = await api().post(`/api/pedidos/${p.id}/envios`).send({ fornecedores: ['F01', 'F99'] });
    expect(r.status).toBe(404);
    expect((await pool.query('SELECT count(*)::int AS n FROM envios')).rows[0].n).toBe(0);
  });

  it('lista os envios do pedido', async () => {
    const { pedido } = await pedidoComEnviosEnviados(['F01', 'F02']);
    const r = await api().get(`/api/pedidos/${pedido.id}/envios`);
    expect(r.body.total).toBe(2);
    expect(r.body.envios.every((e) => e.status === 'enviado')).toBe(true);
    expect((await api().get('/api/pedidos/999999/envios')).status).toBe(404);
  });
});

describe('marcar envio como enviado ou sem resposta', () => {
  it('passa o pedido para “enviado” e não deixa repetir a transição', async () => {
    await criarFornecedores(['F01']);
    const p = await pedidoAprovadoApi();
    const e = (await api().post(`/api/pedidos/${p.id}/envios`).send({ fornecedores: ['F01'] })).body.envios[0];
    const m = await api().patch(`/api/envios/${e.id}`).send({ status: 'enviado', canal: 'email', responsavel: 'thays' });
    expect(m.status).toBe(200);
    expect(m.body).toMatchObject({ status: 'enviado', canal: 'email' });
    expect(m.body.enviadoEm).not.toBeNull();
    expect((await api().get(`/api/pedidos/${p.id}`)).body.status).toBe('enviado');
    expect((await api().patch(`/api/envios/${e.id}`).send({ status: 'enviado', responsavel: 'thays' })).status).toBe(409);
    const s = await api().patch(`/api/envios/${e.id}`).send({ status: 'sem_resposta', responsavel: 'thays' });
    expect(s.body.status).toBe('sem_resposta');
  });

  it('não permite “sem resposta” antes de enviar e exige o responsável', async () => {
    await criarFornecedores(['F01']);
    const p = await pedidoAprovadoApi();
    const e = (await api().post(`/api/pedidos/${p.id}/envios`).send({ fornecedores: ['F01'] })).body.envios[0];
    expect((await api().patch(`/api/envios/${e.id}`).send({ status: 'sem_resposta', responsavel: 'thays' })).status).toBe(409);
    expect((await api().patch(`/api/envios/${e.id}`).send({ status: 'enviado' })).status).toBe(400);
    expect((await api().patch(`/api/envios/${e.id}`).send({ status: 'pago', responsavel: 'thays' })).status).toBe(400);
    expect((await api().patch('/api/envios/999999').send({ status: 'enviado', responsavel: 'thays' })).status).toBe(404);
  });
});

describe('registro de propostas', () => {
  it('só aceita proposta de envio já marcado como enviado', async () => {
    await criarFornecedores(['F01']);
    const p = await pedidoAprovadoApi();
    const e = (await api().post(`/api/pedidos/${p.id}/envios`).send({ fornecedores: ['F01'] })).body.envios[0];
    const r = await api().post(`/api/envios/${e.id}/propostas`).send(propostaPadrao());
    expect(r.status).toBe(409);
    expect(r.body.message).toContain('enviado');
  });

  it('registra a proposta, cria as ambiguidades e move envio e pedido de estado', async () => {
    const { pedido, envios } = await pedidoComEnviosEnviados(['F01']);
    const corpo = propostaPadrao({ frete: 40, validade: '2026-12-23', registradaPor: 'thays' });
    corpo.itens[2].ambiguidade = 'quantidade sem unidade na tabela; entendi metros';
    corpo.ambiguidades = ['Valor do cartão em 2x não informado'];
    const r = await api().post(`/api/envios/${envios.F01.id}/propostas`).send(corpo);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ versao: 1, ambiguidadesPendentes: 2, avisos: [] });
    expect((await api().get(`/api/pedidos/${pedido.id}`)).body.status).toBe('comparado');
    expect((await api().get(`/api/pedidos/${pedido.id}/envios`)).body.envios[0].status).toBe('respondido');
    const amb = await api().get(`/api/propostas/${r.body.propostaId}/ambiguidades`);
    expect(amb.body.total).toBe(2);
    expect(amb.body.ambiguidades[0].descricao).toContain('TRELICA CONCRETADA: quantidade sem unidade');
  });

  it('numera a versão quando o fornecedor manda uma proposta corrigida', async () => {
    const { envios } = await pedidoComEnviosEnviados(['F01']);
    await registrarPropostaApi(envios.F01.id, propostaPadrao());
    const v2 = await registrarPropostaApi(envios.F01.id, propostaPadrao({ cimento: 50 }));
    expect(v2.versao).toBe(2);
  });

  it('avisa quando o total do documento não confere com a soma dos itens', async () => {
    const { envios } = await pedidoComEnviosEnviados(['F01']);
    const r = await registrarPropostaApi(envios.F01.id, propostaPadrao({ totalAPrazo: 1000, frete: 40 }));
    expect(r.avisos[0]).toContain('não confere');
    const certo = await registrarPropostaApi(envios.F01.id, propostaPadrao({ totalAPrazo: 1612, frete: 40 }));
    expect(certo.avisos).toEqual([]);
  });

  it('recusa item de posição inexistente, validade antes da emissão, preço negativo e campo desconhecido', async () => {
    const { envios } = await pedidoComEnviosEnviados(['F01']);
    const url = `/api/envios/${envios.F01.id}/propostas`;
    const comPosicao = propostaPadrao();
    comPosicao.itens[0].posicaoItem = 9;
    expect((await api().post(url).send(comPosicao)).status).toBe(400);
    expect((await api().post(url).send(propostaPadrao({ emissao: '2026-11-18', validade: '2026-11-10' }))).status).toBe(400);
    expect((await api().post(url).send(propostaPadrao({ cimento: -1 }))).status).toBe(400);
    expect((await api().post(url).send(propostaPadrao({ desconto: 5 }))).status).toBe(400);
    expect((await api().post(url).send({ formato: 'pdf_sistema', itens: [] })).status).toBe(400);
    expect((await api().post('/api/envios/999999/propostas').send(propostaPadrao())).status).toBe(404);
  });
});

describe('comparação e aprovação da compra', () => {
  async function cenario() {
    const { pedido, envios } = await pedidoComEnviosEnviados(['F01', 'F02', 'F03']);
    const a = propostaPadrao({ frete: 40, validade: '2026-12-23', descontoAVistaPercentual: 5 });
    a.itens[2].ambiguidade = 'quantidade sem unidade na tabela; entendi metros';
    const b = propostaPadrao({ cimento: 52, tijolo: 1.25, trelica: 17, frete: 60 });
    const d = propostaPadrao({ cimento: 49.5, tijolo: 1150, tijoloUnidade: 'milheiro', trelica: 15.5, frete: 45, validade: '2026-12-19' });
    const pa = await registrarPropostaApi(envios.F01.id, a);
    const pb = await registrarPropostaApi(envios.F02.id, b);
    const pd = await registrarPropostaApi(envios.F03.id, d);
    return { pedido, envios, ids: { F01: pa.propostaId, F02: pb.propostaId, F03: pd.propostaId } };
  }

  it('compara os fornecedores: converte o milheiro, calcula totais e recomenda o menor total', async () => {
    const { pedido, ids } = await cenario();
    const r = await api().get(`/api/pedidos/${pedido.id}/comparacao`);
    expect(r.status).toBe(200);
    const res = r.body.resultado;
    const por = Object.fromEntries(res.propostas.map((p) => [p.fornecedorCodigo, p]));
    expect(por.F01.total).toBe(1612);
    expect(por.F02.total).toBe(1679);
    expect(por.F03.total).toBe(1566);
    expect(por.F03.linhas.find((l) => l.descricao.startsWith('Tijolo')).precoUnitarioBase).toBe(1.15);
    expect(por.F03.alertas.some((a) => a.includes('convertido'))).toBe(true);
    expect(res.ranking).toEqual([String(ids.F03), String(ids.F01), String(ids.F02)]);
    expect(res.recomendacao).toMatchObject({ fornecedor: 'Fornecedor F03', valor: 1566, economiaSobreSegunda: 46 });
    expect(res.recomendacao.ressalvas.some((x) => x.includes('não verificado'))).toBe(true);
    expect(res.recomendacao.observacao).toContain('humana');
    expect(por.F01.ambiguidadesPendentes).toHaveLength(1);
    expect(por.F01.alertas.some((a) => a.startsWith('Ambiguidade pendente'))).toBe(true);
  });

  it('muda o critério para à vista', async () => {
    const { pedido, ids } = await cenario();
    const r = await api().get(`/api/pedidos/${pedido.id}/comparacao?criterio=avista`);
    expect(r.body.resultado.ranking[0]).toBe(String(ids.F01)); // 1.533,40 à vista contra 1.566,00
    expect((await api().get(`/api/pedidos/${pedido.id}/comparacao?criterio=barato`)).status).toBe(400);
  });

  it('não compara pedido ainda não aprovado', async () => {
    const p = await criarPedidoApi();
    expect((await api().get(`/api/pedidos/${p.id}/comparacao`)).status).toBe(409);
    expect((await api().get('/api/pedidos/999999/comparacao')).status).toBe(404);
  });

  it('usa só a versão mais recente da proposta de cada fornecedor', async () => {
    const { pedido, envios } = await pedidoComEnviosEnviados(['F01']);
    await registrarPropostaApi(envios.F01.id, propostaPadrao({ frete: 40 }));
    await registrarPropostaApi(envios.F01.id, propostaPadrao({ cimento: 50, frete: 40 }));
    const r = await api().get(`/api/pedidos/${pedido.id}/comparacao`);
    expect(r.body.resultado.propostas).toHaveLength(1);
    // versão 2: cimento a 50 (20 × 50 = 1000) + tijolo 300 × 1,20 (360) + treliça 12 × 16 (192)
    expect(r.body.resultado.propostas[0]).toMatchObject({ versao: 2, subtotal: 1552 });
  });

  it('resolve a ambiguidade: lista, resolve, recusa repetir e exige os dados', async () => {
    const { ids } = await cenario();
    const lista = (await api().get(`/api/propostas/${ids.F01}/ambiguidades`)).body.ambiguidades;
    const amb = lista[0].id;
    expect((await api().patch(`/api/ambiguidades/${amb}/resolver`).send({ resolucao: 'x' })).status).toBe(400);
    const ok = await api().patch(`/api/ambiguidades/${amb}/resolver`).send({ resolucao: 'Confirmado com a loja: metros', resolvidaPor: 'thays' });
    expect(ok.status).toBe(200);
    expect((await api().patch(`/api/ambiguidades/${amb}/resolver`).send({ resolucao: 'de novo', resolvidaPor: 'thays' })).status).toBe(409);
    expect((await api().patch('/api/ambiguidades/999999/resolver').send({ resolucao: 'x', resolvidaPor: 'thays' })).status).toBe(404);
    expect((await api().get('/api/propostas/999999/ambiguidades')).status).toBe(404);
  });

  it('aprova a compra da proposta escolhida: encerra o pedido e registra aprovação e auditoria', async () => {
    const { pedido, ids } = await cenario();
    const r = await api().post(`/api/pedidos/${pedido.id}/aprovar-compra`).send({ propostaId: ids.F03, aprovadoPor: 'thays', observacao: 'menor total' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'encerrado', total: 1566, fornecedor: { codigo: 'F03' } });
    expect((await api().get(`/api/pedidos/${pedido.id}`)).body.status).toBe('encerrado');
    expect((await pool.query('SELECT aprovado_por, observacao FROM aprovacoes')).rows).toEqual([{ aprovado_por: 'thays', observacao: 'menor total' }]);
    expect((await pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE acao = 'compra_aprovada'`)).rows[0].n).toBe(1);
    expect((await api().post(`/api/pedidos/${pedido.id}/aprovar-compra`).send({ propostaId: ids.F03, aprovadoPor: 'thays' })).status).toBe(409);
  });

  it('recusa aprovar proposta com ambiguidade pendente e aceita depois de resolvida', async () => {
    const { pedido, ids } = await cenario();
    const antes = await api().post(`/api/pedidos/${pedido.id}/aprovar-compra`).send({ propostaId: ids.F01, aprovadoPor: 'thays' });
    expect(antes.status).toBe(409);
    expect(antes.body.message).toContain('ambiguidades');
    expect(antes.body.detalhes[0]).toContain('quantidade sem unidade');
    const amb = (await api().get(`/api/propostas/${ids.F01}/ambiguidades`)).body.ambiguidades[0].id;
    await api().patch(`/api/ambiguidades/${amb}/resolver`).send({ resolucao: 'Confirmado: metros', resolvidaPor: 'thays' });
    const depois = await api().post(`/api/pedidos/${pedido.id}/aprovar-compra`).send({ propostaId: ids.F01, aprovadoPor: 'thays' });
    expect(depois.status).toBe(200);
  });

  it('recusa proposta vencida, parcial, de outro pedido e dados inválidos', async () => {
    const { pedido, envios, ids } = await cenario();
    trocarHoje('2026-12-20'); // a proposta F03 vale até 19/12
    const vencida = await api().post(`/api/pedidos/${pedido.id}/aprovar-compra`).send({ propostaId: ids.F03, aprovadoPor: 'thays' });
    expect(vencida.status).toBe(409);
    expect(vencida.body.message).toContain('vencida');

    trocarHoje('2026-12-14');
    const parcial = propostaPadrao();
    parcial.itens = parcial.itens.slice(0, 1);
    const pp = await registrarPropostaApi(envios.F02.id, parcial); // nova versão do F02, só com cimento
    const r2 = await api().post(`/api/pedidos/${pedido.id}/aprovar-compra`).send({ propostaId: pp.propostaId, aprovadoPor: 'thays' });
    expect(r2.status).toBe(409);
    expect(r2.body.message).toContain('apenas 1 de 3');
    // a versão antiga do F02 não vale mais
    expect((await api().post(`/api/pedidos/${pedido.id}/aprovar-compra`).send({ propostaId: ids.F02, aprovadoPor: 'thays' })).status).toBe(409);

    expect((await api().post(`/api/pedidos/${pedido.id}/aprovar-compra`).send({ aprovadoPor: 'thays' })).status).toBe(400);
    expect((await api().post(`/api/pedidos/${pedido.id}/aprovar-compra`).send({ propostaId: ids.F03 })).status).toBe(400);
  });

  it('não aprova a compra de pedido que ainda não foi enviado', async () => {
    const p = await pedidoAprovadoApi();
    const r = await api().post(`/api/pedidos/${p.id}/aprovar-compra`).send({ propostaId: 1, aprovadoPor: 'thays' });
    expect(r.status).toBe(409);
  });
});

describe('orçamento real nº 328918 (Bento Construções) pela API', () => {
  async function pedidoDaBento() {
    await criarFornecedor('F01', { nome: 'Bento Construções' });
    const interp = {
      itens: [
        { descricao: 'Cimento CP-II Z32 50 kg', quantidadeInformada: true, quantidade: 1, unidade: 'saco', especificacoes: [], faltando: [] },
        { descricao: 'Tijolo 8 furos 9x19x19', quantidadeInformada: true, quantidade: 15, unidade: 'un', especificacoes: [], faltando: [] },
        { descricao: 'Treliça concretada', quantidadeInformada: true, quantidade: 2.4, unidade: 'm', especificacoes: [], faltando: ['modelo'] }
      ],
      entregaLocal: '', prazo: '', perguntas: [], avisos: []
    };
    const p = (await api().post('/api/pedidos').send({ texto: 'cimento, tijolo e treliça', interpretacao: interp })).body;
    await api().post(`/api/pedidos/${p.id}/aprovar`).send({ aprovadoPor: 'thays' });
    const e = (await api().post(`/api/pedidos/${p.id}/envios`).send({ fornecedores: ['F01'] })).body.envios[0];
    await api().patch(`/api/envios/${e.id}`).send({ status: 'enviado', responsavel: 'thays' });
    const proposta = await registrarPropostaApi(e.id, {
      formato: 'pdf_sistema', numeroDocumento: '0000328918', emissao: '2026-11-18', validade: '2026-11-27',
      totalAPrazo: 107.4, precoAVistaTotal: 102, frete: 0,
      condicaoPagamento: 'Cartão em até 2x; à vista R$ 102,00',
      itens: [
        { posicaoItem: 1, descricaoOriginal: 'CIMENTO CP-II Z32 50KG - FORTE', quantidade: 1, unidadeDoPreco: 'saco', precoUnitario: 51 },
        { posicaoItem: 2, descricaoOriginal: 'TIJOLO 8 FUROS 9X19X19', quantidade: 15, unidadeDoPreco: 'un', precoUnitario: 1.2 },
        { posicaoItem: 3, descricaoOriginal: 'TRELICA CONCRETADA', quantidade: 2.4, unidadeDoPreco: 'm', precoUnitario: 16, origemUnidade: 'observacao',
          ambiguidade: 'quantidade 2,4 sem unidade na tabela; a observação diz “2 TRELIÇA DE 1,20 MTS”, então entendi metros' }
      ]
    });
    return { pedido: p, proposta };
  }

  it('reproduz os totais do documento e marca a proposta como vencida em 14/12/2026', async () => {
    const { pedido, proposta } = await pedidoDaBento();
    expect(proposta.avisos).toEqual([]); // o total do documento confere com a soma dos itens
    const r = await api().get(`/api/pedidos/${pedido.id}/comparacao`);
    const p = r.body.resultado.propostas[0];
    expect(p).toMatchObject({ subtotal: 107.4, total: 107.4, totalAVista: 102, descontoAVistaPct: 5.03 });
    expect(p.validade).toMatchObject({ vencida: true, dias: -17 });
    expect(p.alertas.some((a) => a.includes('Frete 0,00 sem dizer'))).toBe(true);
    expect(r.body.resultado.recomendacao).toBeNull();
  });

  it('na data de validade, o fluxo exige resolver a ambiguidade da treliça antes de aprovar', async () => {
    const { pedido, proposta } = await pedidoDaBento();
    trocarHoje('2026-11-20');
    const bloqueada = await api().post(`/api/pedidos/${pedido.id}/aprovar-compra`).send({ propostaId: proposta.propostaId, aprovadoPor: 'thays' });
    expect(bloqueada.status).toBe(409);
    const amb = (await api().get(`/api/propostas/${proposta.propostaId}/ambiguidades`)).body.ambiguidades[0];
    expect(amb.descricao).toContain('TRELICA CONCRETADA');
    await api().patch(`/api/ambiguidades/${amb.id}/resolver`).send({ resolucao: 'Loja confirmou: 2 barras de 1,20 m', resolvidaPor: 'thays' });
    const ok = await api().post(`/api/pedidos/${pedido.id}/aprovar-compra`).send({ propostaId: proposta.propostaId, aprovadoPor: 'thays' });
    expect(ok.status).toBe(200);
    expect(ok.body.total).toBe(107.4);
  });
});

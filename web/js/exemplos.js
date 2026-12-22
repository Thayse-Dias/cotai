// Exemplos prontos para a tela de novo pedido. Cada um traz a interpretação já estruturada
// (o que a IA devolveria), para usar a interface sem precisar de crédito na API.
export const EXEMPLOS = [
  {
    id: 'completo',
    rotulo: 'Cimento, tijolo e treliça',
    texto: 'preciso de 20 sacos de cimento, 300 tijolo 8 furos e 12m de treliça. entrega no tabuleiro',
    interpretacao: {
      itens: [
        { descricao: 'Cimento CP II-Z-32, saco de 50 kg', quantidadeInformada: true, quantidade: 20, unidade: 'sacos', especificacoes: [], faltando: [] },
        { descricao: 'Tijolo cerâmico 8 furos', quantidadeInformada: true, quantidade: 300, unidade: 'unidades',
          especificacoes: [{ nome: 'furos', valor: '8', origem: 'texto', trecho: '8 furos' }], faltando: [] },
        { descricao: 'Treliça concretada', quantidadeInformada: true, quantidade: 12, unidade: 'metros', especificacoes: [], faltando: ['modelo', 'altura'] }
      ],
      entregaLocal: 'Tabuleiro do Martins',
      prazo: '',
      perguntas: [{ topico: 'especificacao', item: 'Treliça concretada', texto: 'Qual o modelo e a altura da treliça?' }],
      avisos: []
    }
  },
  {
    id: 'sem-quantidade',
    rotulo: 'Tubo sem quantidade',
    texto: 'tubo esgoto 100 3m',
    interpretacao: {
      itens: [
        { descricao: 'Tubo de esgoto 100 mm, 3 m', quantidadeInformada: false, quantidade: 0, unidade: '', especificacoes: [], faltando: ['série', 'quantidade'] }
      ],
      entregaLocal: '',
      prazo: '',
      perguntas: [
        { topico: 'quantidade', item: 'Tubo de esgoto', texto: 'Quantas barras?' },
        { topico: 'especificacao', item: 'Tubo de esgoto', texto: 'Série normal ou reforçada?' }
      ],
      avisos: []
    }
  },
  {
    id: 'tinta-parafuso',
    rotulo: 'Tinta e parafuso',
    texto: '4 latas de tinta coral branco 900ml e parafuso chipboard 4mm ciser',
    interpretacao: {
      itens: [
        { descricao: 'Tinta Coral branca, lata de 900 ml', quantidadeInformada: true, quantidade: 4, unidade: 'latas',
          especificacoes: [{ nome: 'cor', valor: 'branco', origem: 'texto', trecho: 'branco' }], faltando: ['linha', 'acabamento'] },
        { descricao: 'Parafuso chipboard Ciser 4 mm', quantidadeInformada: false, quantidade: 0, unidade: '',
          especificacoes: [{ nome: 'marca', valor: 'Ciser', origem: 'texto', trecho: 'ciser' }], faltando: ['comprimento', 'tipo de cabeça'] }
      ],
      entregaLocal: '',
      prazo: '',
      perguntas: [
        { topico: 'especificacao', item: 'Tinta Coral', texto: 'É para parede ou para madeira e metal? Fosca ou acetinada?' },
        { topico: 'quantidade', item: 'Parafuso chipboard', texto: 'Quantas unidades ou caixas?' },
        { topico: 'medida', item: 'Parafuso chipboard', texto: 'Qual o comprimento?' }
      ],
      avisos: []
    }
  }
];

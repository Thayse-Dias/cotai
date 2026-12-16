-- Pedidos de compra interpretados, com itens e perguntas.
-- Regra do banco: pedido aprovado, enviado, comparado ou encerrado exige quem aprovou e quando.

CREATE TABLE pedidos (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  texto_original TEXT NOT NULL CHECK (length(btrim(texto_original)) > 0),
  status TEXT NOT NULL DEFAULT 'interpretado'
    CHECK (status IN ('interpretado', 'aprovado', 'enviado', 'comparado', 'encerrado', 'cancelado')),
  entrega_local TEXT NOT NULL DEFAULT '',
  prazo TEXT NOT NULL DEFAULT '',
  avisos JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(avisos) = 'array'),
  modelo_ia TEXT,
  interpretacao_bruta JSONB,
  criado_por TEXT,
  aprovado_por TEXT,
  aprovado_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pedido_aprovacao_obrigatoria CHECK (
    status NOT IN ('aprovado', 'enviado', 'comparado', 'encerrado')
    OR (aprovado_por IS NOT NULL AND aprovado_em IS NOT NULL)
  )
);

CREATE TRIGGER pedidos_updated_at BEFORE UPDATE ON pedidos
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE pedido_itens (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id BIGINT NOT NULL REFERENCES pedidos (id) ON DELETE CASCADE,
  posicao INTEGER NOT NULL CHECK (posicao > 0),
  chave TEXT NOT NULL CHECK (length(btrim(chave)) > 0),
  descricao TEXT NOT NULL CHECK (length(btrim(descricao)) > 0),
  quantidade_informada BOOLEAN NOT NULL,
  quantidade NUMERIC(14, 3),
  unidade TEXT NOT NULL DEFAULT '',
  especificacoes JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(especificacoes) = 'array'),
  faltando JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(faltando) = 'array'),
  UNIQUE (pedido_id, posicao),
  UNIQUE (pedido_id, chave),
  UNIQUE (id, pedido_id),
  -- Quantidade não informada fica nula: o sistema nunca assume uma quantidade.
  CONSTRAINT quantidade_coerente CHECK (
    (quantidade_informada AND quantidade IS NOT NULL AND quantidade > 0)
    OR (NOT quantidade_informada AND quantidade IS NULL)
  )
);

CREATE TABLE pedido_perguntas (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id BIGINT NOT NULL REFERENCES pedidos (id) ON DELETE CASCADE,
  pedido_item_id BIGINT,
  topico TEXT NOT NULL CHECK (topico IN
    ('quantidade', 'entrega', 'especificacao', 'medida', 'compatibilidade', 'marca', 'outro')),
  texto TEXT NOT NULL CHECK (length(btrim(texto)) > 0),
  resposta TEXT,
  respondida_em TIMESTAMPTZ,
  -- O item, se houver, precisa pertencer ao mesmo pedido.
  FOREIGN KEY (pedido_item_id, pedido_id) REFERENCES pedido_itens (id, pedido_id) ON DELETE CASCADE,
  CONSTRAINT resposta_coerente CHECK ((resposta IS NULL) = (respondida_em IS NULL))
);

CREATE INDEX pedido_itens_pedido_idx ON pedido_itens (pedido_id);
CREATE INDEX pedido_perguntas_pedido_idx ON pedido_perguntas (pedido_id);

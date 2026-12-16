-- Aprovação humana da compra e registro de auditoria.

CREATE TABLE aprovacoes (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id BIGINT NOT NULL UNIQUE REFERENCES pedidos (id) ON DELETE CASCADE,
  proposta_id BIGINT NOT NULL REFERENCES propostas (id) ON DELETE RESTRICT,
  aprovado_por TEXT NOT NULL CHECK (length(btrim(aprovado_por)) > 0),
  aprovado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  observacao TEXT
);

-- A proposta aprovada precisa ser deste pedido e não pode ter ambiguidade pendente.
CREATE FUNCTION validar_aprovacao() RETURNS trigger AS $$
DECLARE
  pedido_da_proposta BIGINT;
  pendentes INTEGER;
BEGIN
  SELECT e.pedido_id INTO pedido_da_proposta
  FROM propostas p JOIN envios e ON e.id = p.envio_id
  WHERE p.id = NEW.proposta_id;

  IF pedido_da_proposta IS DISTINCT FROM NEW.pedido_id THEN
    RAISE EXCEPTION 'A proposta % não pertence ao pedido %.', NEW.proposta_id, NEW.pedido_id
      USING ERRCODE = '23514';
  END IF;

  SELECT count(*) INTO pendentes
  FROM proposta_ambiguidades WHERE proposta_id = NEW.proposta_id AND NOT resolvida;

  IF pendentes > 0 THEN
    RAISE EXCEPTION 'A proposta % tem % ambiguidade(s) sem resolver.', NEW.proposta_id, pendentes
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER aprovacoes_validar BEFORE INSERT ON aprovacoes
  FOR EACH ROW EXECUTE FUNCTION validar_aprovacao();

-- Registro de auditoria: só inclusão. Não grave segredos nem dados pessoais desnecessários em "detalhes".
CREATE TABLE audit_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ocorrido_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  ator TEXT NOT NULL CHECK (length(btrim(ator)) > 0),
  acao TEXT NOT NULL CHECK (length(btrim(acao)) > 0),
  entidade TEXT NOT NULL,
  entidade_id TEXT,
  detalhes JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detalhes) = 'object')
);

CREATE INDEX audit_log_entidade_idx ON audit_log (entidade, entidade_id);
CREATE INDEX audit_log_data_idx ON audit_log (ocorrido_em);

CREATE TRIGGER audit_log_imutavel BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION impedir_alteracao();

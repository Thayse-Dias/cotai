-- Funções usadas por várias tabelas.

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION impedir_alteracao() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'A tabela % é somente de inclusão: não pode ser alterada nem apagada.', TG_TABLE_NAME
    USING ERRCODE = '23000';
END;
$$ LANGUAGE plpgsql;

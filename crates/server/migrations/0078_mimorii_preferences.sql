ALTER TABLE mimorii_connection
    ADD COLUMN enabled boolean NOT NULL DEFAULT false,
    ADD COLUMN report_problems boolean NOT NULL DEFAULT false,
    ADD COLUMN metrics text[] NOT NULL DEFAULT '{}';

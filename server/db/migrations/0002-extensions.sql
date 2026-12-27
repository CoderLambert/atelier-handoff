CREATE TABLE extensions (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data))) STRICT;
CREATE INDEX extensions_project ON extensions(json_extract(data,'$.projectId'));
PRAGMA user_version=2;

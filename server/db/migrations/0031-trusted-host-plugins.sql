ALTER TABLE installed_plugins ADD COLUMN package_digest TEXT NOT NULL DEFAULT '';
ALTER TABLE installed_plugins ADD COLUMN trust_level TEXT NOT NULL DEFAULT 'sandboxed';
ALTER TABLE installed_plugins ADD COLUMN trusted_approved_at TEXT;
ALTER TABLE installed_plugins ADD COLUMN trusted_approved_digest TEXT;

PRAGMA user_version=31;

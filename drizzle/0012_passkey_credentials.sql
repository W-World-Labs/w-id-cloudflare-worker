-- Passkey / WebAuthn credentials
CREATE TABLE IF NOT EXISTS passkey_credentials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL,          -- base64url encoded credential ID
  public_key TEXT NOT NULL,             -- base64url encoded public key
  counter INTEGER NOT NULL DEFAULT 0,   -- signature counter for clone detection
  device_type TEXT,                     -- 'singleDevice' | 'multiDevice'
  backed_up INTEGER DEFAULT 0,         -- 1 if credential is backed up (synced passkey)
  transports TEXT,                      -- JSON array: ['usb','ble','nfc','internal','hybrid']
  name TEXT,                            -- user-given name e.g. "MacBook Pro", "iPhone"
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_passkey_credential_id ON passkey_credentials(credential_id);
CREATE INDEX IF NOT EXISTS idx_passkey_user_id ON passkey_credentials(user_id);

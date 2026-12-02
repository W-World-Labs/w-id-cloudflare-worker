-- Migration: Add username field for GitHub-compatible user info
-- Run with: npx wrangler d1 execute ssoauth-db --remote --file=drizzle/0003_add_username.sql

ALTER TABLE users ADD COLUMN username TEXT;

-- Create index for username lookup
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);

-- Add uid (short unique identifier) column to users table.
-- This provides a stable, globally unique, human-readable ID for all users
-- regardless of their authentication provider (GitHub, ORCID, password, etc.)

-- Step 1: Add the column
ALTER TABLE users ADD COLUMN uid TEXT;

-- Step 2: Backfill existing users with uid = 'user-' + first 8 chars of id
UPDATE users SET uid = 'user-' || substr(id, 1, 8) WHERE uid IS NULL;

-- Step 3: Add unique index on uid
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_uid ON users(uid);

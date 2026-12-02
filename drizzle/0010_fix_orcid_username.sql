-- Data repair: Fix users whose username was incorrectly set to an ORCID ID.
-- ORCID IDs follow the format: XXXX-XXXX-XXXX-XXXX (19 chars, digits and hyphens)
-- We use length + LIKE pattern to identify them safely.

-- Step 1: Clear ORCID IDs from username for users WITHOUT a GitHub identity
UPDATE users
SET username = NULL, updated_at = unixepoch()
WHERE length(username) = 19
  AND username LIKE '____-____-____-____'
  AND id NOT IN (
    SELECT user_id FROM oauth_identities WHERE provider_id = 'github'
  );

-- Step 2: For users who have BOTH an ORCID-like username AND a GitHub identity,
--         restore username from the GitHub identity's raw_profile.login
UPDATE users
SET username = (
    SELECT json_extract(oi.raw_profile, '$.login')
    FROM oauth_identities oi
    WHERE oi.user_id = users.id
      AND oi.provider_id = 'github'
      AND json_extract(oi.raw_profile, '$.login') IS NOT NULL
    LIMIT 1
), updated_at = unixepoch()
WHERE length(username) = 19
  AND username LIKE '____-____-____-____'
  AND id IN (
    SELECT user_id FROM oauth_identities WHERE provider_id = 'github'
  );

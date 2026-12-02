# Versioning Policy (`x.y.z`)

## Goal

Use a single, traceable version source so every release can be mapped to exact behavior and code.

## Source of truth

- Canonical version: `package.json -> version`
- Runtime version export: `src/version.ts` (generated)
- Runtime surfaces:
  - `GET /health -> version`
  - `/sdk/w-id.js -> WID.version`

## SemVer rules

- `x` (major): breaking API/behavior changes
- `y` (minor): backward-compatible features
- `z` (patch): backward-compatible fixes/security updates

## Release commands

- Patch: `npm run release:patch`
- Minor: `npm run release:minor`
- Major: `npm run release:major`

Each release command does:
1. bump `package.json` + `package-lock.json`
2. run `npm run version:sync`
3. sync generated runtime version file and SDK package versions

## Manual sync

- Command: `npm run version:sync`
- Script: `scripts/sync-version.mjs`
- Outputs:
  - `src/version.ts`
  - `sdk/package.json`
  - `sdk/package-lock.json`

## Deployment checklist

1. `npm run release:patch|minor|major`
2. `npm test`
3. `npm run db:migrate:prod` (if schema changed)
4. `npm run deploy`
5. Verify:
   - `/health` returns expected version
   - SDK `WID.version` matches the same version


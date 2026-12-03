# FontMerge / Autonaut Icons

FontMerge manages SVG icon libraries and generates TTF, WOFF, CSS, and ZIP exports. Vercel hosts the website. The application stores library data in this GitHub repository.

## Stored data

`data/kv/` contains one JSON document per application storage key. Each document has the original `key` and exact string `value`. Filenames encode the key as base64url. SVG content remains inside its original icon records, alongside names, codepoints, uploader names, timestamps, and library membership.

The migration copied 105 records and 2,777 active icons on 3 December 2026:

| Library | Active icons | Backups | Audit entries |
| --- | ---: | ---: | ---: |
| Cars24 | 925 | 5 | 2 |
| Cars Info | 925 | 5 | 1 |
| Vehicle Info | 925 | 5 | 2 |
| Team BHP | 2 | 1 | 1 |

`migration/supabase-manifest.json` records each key's SHA-256 checksum and the export inventory. Two complete source reads matched before the initial migration. The original Supabase records were left intact.

This repository is public. Its icon records, uploader names, backups, and audit logs are publicly readable.

## Runtime access

The browser calls Vercel functions under `/api/`. The functions authenticate the admin session and use a repository token to read or commit changes. The browser receives no GitHub token or password hash.

Multi-key saves use one Git commit. Each write checks the versions read by the browser and rejects stale data with HTTP 409. Unrelated branch changes retry against the latest commit. Large records use gzip and base64 for transfer between the browser and Vercel.

The storage API accepts application keys and values. It cannot write arbitrary repository paths. Sign-out clears the server session cookie and browser cache.

## Vercel environment

Set these variables for Production and Preview in the `fontmerge` Vercel project in the `mayank12-4351` workspace:

| Variable | Value |
| --- | --- |
| `GH_STORAGE_REPO` | `mayank12-dotcom/fontmerge` |
| `GH_STORAGE_BRANCH` | `main` in Production; `codex/github-storage-migration` in Preview |
| `GH_STORAGE_TOKEN` | Fine-grained token limited to this repository, Contents: Read and write |
| `ADMIN_EMAIL` | Admin sign-in email |
| `ADMIN_PASSWORD_HASH` | Server scrypt hash; no plaintext password |
| `SESSION_SECRET` | Random server signing secret |

Keep credentials in Vercel environment variables. Rotate the repository token before its selected expiry date. Redeploy after changing runtime variables.

`api/` contains the Vercel handlers, `lib/` contains server authentication and storage code, and `storage-client.js` adapts the existing application to those handlers. `index.html`, `reference.css`, `tokens.css`, and `assets/` contain the interface.

`.vercelignore` excludes migrated data and verification artifacts from the website deployment. The runtime reads current data from GitHub rather than a deployment snapshot.

## Recovery

Git history contains previous storage revisions. To restore a library, review a previous commit and restore the relevant key documents in a new commit. Keep each library's chunk-count record consistent with its icon chunks, metadata, backups, and log index. Avoid force-pushing over newer saves.

The export utility in `scripts/export-supabase.cjs` is a one-time migration tool. It reads Supabase configuration from a supplied copy of the old HTML file. Supabase is not used by the new website runtime.

The production website is hosted by the `fontmerge` project in the `mayank12-4351` Vercel workspace. Supabase remains an untouched rollback copy and is not used by the new runtime.

## Checks

Run `npm test` for authentication, storage, conflict, and large-transfer checks. Run `node scripts/verify-migration.cjs main` to compare canonical records against the export manifest and GitHub blob hashes.

The browser verification scripts use Codex’s local Playwright and Chrome runtime. `verification/github-migration.cjs` exercises the real website using credentials supplied on stdin. Its optional upload test writes to the preview data branch. Preview verification covered all visible libraries, the retained Team BHP records, a large backup, a reversible GitHub write/read/delete, stale-write rejection, SVG upload persistence, font ZIP export, and sign-out. Test changes were removed before the production migration.

Vercel skips builds when commits change only storage data or migration records. Application-source changes build the website into `public/`; `data/` and server source are excluded from that static output.

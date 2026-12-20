# MEMORY.md

<!-- MEMORY-SNAPSHOT-BEGIN -->
## Project memory snapshot

- Project: LUXZ GLOBAL CENTER
- Application: static frontend with Netlify functions and Supabase
- State: catalog and account prototype; real payments and balance spending are not enabled
- Architecture constraint: modular implementation, no unrelated domain logic in monolithic modules
- Security constraint: financial mutations and payment verification are server-only
- Source language: Spanish for product documentation and user-facing copy
- Constitution: spec/constitution.md
- Contracts: spec/contracts/
- Skills: spec/skills/
- Current baseline: TypeScript, HTML, CSS, SQL, Netlify, Supabase
- Frontend build: Vite with TypeScript modules
- Server functions: TypeScript with Netlify Functions types
- CI: GitHub Actions runs Vitest, build/type-check, dependency audit and HTTP smoke checks
- Working rule: update MEMORY.md through scripts/sync-memory.mjs after AGENTS.md governance changes
<!-- MEMORY-SNAPSHOT-END -->

## Operational handoffs

- Preserve the generated snapshot above without manual edits.
- Record completed work here only as a short dated handoff.
- Remove superseded operational notes instead of accumulating duplicate history.
- 2026-12-19: Established the initial SDD constitution, modular and contract governance,
  project skill structure, and AGENTS-to-MEMORY synchronization workflow.
- 2026-12-19: Started full-stack TypeScript migration with Vite; frontend and Netlify
  function sources now compile through the npm validation scripts.
- 2026-12-19: Added the CI contract, GitHub Actions validation workflow, unit tests,
  dependency audit and credential-free HTTP smoke checks.

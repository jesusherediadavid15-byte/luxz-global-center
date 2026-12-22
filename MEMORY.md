# MEMORY.md

<!-- MEMORY-SNAPSHOT-BEGIN -->
## Project memory snapshot

- Project: LUXZ GLOBAL CENTER
- Application: static frontend with Netlify functions and Supabase
- State: live Central One catalog/coverage, Binance Pay deposit verification, atomic Saldo LGC purchases, live ARS/VES/COP rates, and dark/light theme; manual delivery and Mercado Pago pending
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
- Documentation rule: update README.md on every change when user-facing behavior, setup, env vars, migrations, or deployment warrant it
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
- 2026-12-21: Integrated live Central One catalog/coverage with TTL caching, atomic
  Binance Pay deposit verification, Saldo LGC wallet purchases, live ARS/VES/COP rates,
  unread notices badge, deposit countdown/copy UX, origin guard, and dark/light theme.
- 2026-12-21: Integrated live Central One catalog/coverage with TTL caching, atomic
  Binance Pay deposit verification, Saldo LGC wallet purchases, live ARS/VES/COP rates,
  unread notices badge, deposit countdown/copy UX, origin guard, and dark/light theme.

# AGENTS.md

## Purpose

This repository is governed by specification-driven development (SDD). Every agent or
developer MUST treat the written specification, contracts, and constitution as the source
of truth before changing implementation.

## Sources of truth

1. [spec/constitution.md](./spec/constitution.md) defines non-negotiable project rules.
2. [spec/contracts/](./spec/contracts/) defines behavioral and integration contracts.
3. [spec/](./spec/) contains the approved requirements and implementation specifications.
4. [MEMORY.md](./MEMORY.md) contains the generated project snapshot and operational handoffs.
5. [README.md](./README.md) provides public installation and deployment instructions.

If documents conflict, stop and resolve the conflict before implementation. Do not silently
choose a different behavior.

## Modular development

- MUST keep source modules focused on one responsibility.
- MUST NOT place independent domains in monolithic files.
- Frontend modules must separate catalog, account, wallet, checkout, routing, and shared UI
  concerns.
- Netlify functions must remain thin adapters around explicit application services.
- Database access must be behind documented repositories or RPC contracts.
- Supabase RLS and server-side authorization are independent security boundaries.
- Shared behavior must use a named module or contract, not copy-pasted implementations.
- A module MUST expose only what its callers need.
- Direct browser access must never be permitted to approve payments, change balances, or
  grant privileges.

## SDD workflow

Before implementation, capture:

1. The requirement and observable acceptance criteria.
2. The affected contract and its version.
3. The test cases that prove success and failure.
4. The security and data-integrity implications.
5. The migration or rollback plan when persisted behavior changes.

Implementation MUST follow this sequence:

1. Add or update the specification.
2. Add or update the contract.
3. Add focused tests that initially fail.
4. Implement the smallest responsible module.
5. Run the smallest relevant validation suite.
6. Run broader validation before completion.
7. Update memory and documentation, including `README.md` whenever the change warrants it
   (features, setup, environment variables, migrations, or deployment steps).

No implementation-only exception may bypass a contract. Any intentional exception requires a
documented decision and an amendment to the constitution or specification.

## Quality gates

- Every new behavior MUST have focused automated coverage.
- Every payment, deposit, balance, and purchase operation MUST have server-side validation.
- Financial mutations MUST be atomic, idempotent, and auditable.
- Browser code MUST validate expected inputs and must never be considered an authorization
  boundary.
- Database migrations MUST be incremental and may not delete or rewrite a prior migration.
- Public and admin APIs MUST validate method, authentication, authorization, schema, and
  origin constraints.
- All commands and validations MUST produce a deterministic, repeatable result.
- No commit may include secrets, service-role keys, private credentials, or environment exports.

## Security boundaries

- The browser may use only public or publishable Supabase configuration.
- `SUPABASE_SERVICE_ROLE_KEY` may exist only in a secure server environment.
- Wallet approval and balance changes are server-only operations.
- Payment providers are trusted only through signature-verified webhooks.
- User-provided IDs, amounts, country, and payment methods MUST be revalidated by the server.
- RLS policies MUST be tested for own-user access and denied cross-user access.

## Memory synchronization

AGENTS.md is the source for the generated snapshot in MEMORY.md.

Run this command after changing governance rules or project-level contracts:

```powershell
node .\scripts\sync-memory.mjs
```

The generated snapshot is delimited in both files by
`<!-- MEMORY-SNAPSHOT-BEGIN -->` and `<!-- MEMORY-SNAPSHOT-END -->`.
Only the block between those markers is overwritten by the synchronization script.
Operational logs and session handoffs outside the generated block must be preserved.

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

## Completion checklist

Before returning from an implementation task, the agent MUST:

- state whether the specification and affected contracts changed;
- run the smallest relevant tests;
- run syntax or build validation;
- run `node .\scripts\sync-memory.mjs` when governance changed;
- update `README.md` if the change affects features, setup, environment variables, migrations, or deployment (or state why no README update was needed);
- report any unexecuted validation and the exact reason;
- preserve unrelated workspace changes.
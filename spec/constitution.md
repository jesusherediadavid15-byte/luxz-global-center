<!--
Sync Impact Report
- Version change: 1.0.1 -> 1.1.0
- Modified principles: none; expanded workflow and compliance requirements to keep README.md current
- Added sections: README.md synchronization requirement in Development Workflow and Governance
- Removed sections: none
- Templates requiring updates:
  - ✅ AGENTS.md: operational rules and memory synchronization
  - ✅ spec/contracts/README.md: contract lifecycle
  - ✅ spec/skills/README.md: project skill contract
  - ⚠ spec/feature-spec-template.md: not yet created
  - ⚠ spec/implementation-plan-template.md: not yet created
  - ⚠ spec/tasks-template.md: not yet created
- Follow-up TODO:
  - Expand automated coverage for account, catalog and payment-provider behavior before enabling real transactions.
  - Replace the prototype catalog with a server-authoritative catalog contract.
  - Continue increasing public TypeScript strictness as legacy modules are modularized.
-->

# LUXZ GLOBAL CENTER Constitution

## Migration Mode

**Mode**: UPGRADE

**Justification**: The existing HTML, JavaScript, Netlify Functions and Supabase application
must preserve its public catalog and account behavior while establishing an incremental,
testable and spec-driven architecture.

## Core Principles

### I. Specification before implementation

Every behavior change MUST begin with a written requirement, observable acceptance criteria,
and an explicit contract where another module or external system participates.
Implementation MUST NOT invent business behavior absent from the specification.
This protects functional fidelity and makes migration decisions reviewable.

### II. Modular responsibility boundaries

The catalog, account, wallet, checkout, authentication, provider integrations and UI concerns
MUST remain in independently owned modules.
Monolithic source files MUST NOT combine unrelated domains, directly expose infrastructure
internals, or hide authorization behavior.
Cross-module communication MUST use explicit interfaces and documented contracts.

### III. Test-first and contract-first development

Tests or executable contract examples MUST be written before changing implementation for a
new behavior or bug fix.
The approved cycle MUST be: red, implementation, green, and focused regression validation.
Database RLS, financial mutations, payment webhooks and server authorization require integration
tests, not only browser-level tests.

### IV. Server-authoritative financial integrity

All prices, payment amounts, wallet balances, deposit approval and purchase deductions MUST be
validated and mutated by the server.
Financial mutations MUST be atomic, idempotent and auditable.
The browser and database client MUST NOT be able to approve deposits or alter balances.
Every payment event MUST be verified through a trusted signature or provider credential.

### V. Security and least privilege

Public configuration and publishable credentials MAY be exposed to the browser.
Service-role credentials, provider secrets and administrative credentials MUST remain on the
server.
RLS policies MUST restrict records to the authenticated owner unless an explicit administrative
role is documented and tested.
User input MUST be validated by schema and revalidated at trust boundaries.

### VI. Observability and recoverability

State transitions MUST produce a durable audit trail with timestamps and responsible actor
where applicable.
Functions MUST use structured errors and must not return success-shaped fallbacks.
Migrations and infrastructure changes MUST include a rollback or forward-remediation path.
Secrets MUST never be written to logs, reports, source control or generated artifacts.

### VII. Minimal, explicit dependencies

Dependencies MUST be added only for a demonstrated need.
Each dependency MUST be locked, documented and included in security and update validation.
New tooling MUST support deterministic local and CI execution.
Browser CDN dependencies should be replaced by versioned package dependencies before production
release.

## Technology and boundaries

| Component | Current baseline | Constraint |
|-----------|------------------|------------|
| Frontend | HTML, CSS, TypeScript, Vite | Use strict modules and accessible UI patterns |
| Server | Netlify Functions in TypeScript | Thin integration adapters around application services |
| Database | Supabase/PostgreSQL | RLS enforced; migrations incremental |
| Provider integrations | Binance and Mercado Pago | No real payment until verified server contracts exist |
| Configuration | Netlify environment variables | Public values only in browser responses |
| Package/tooling | npm, package-lock.json, Vite, TypeScript | Lock dependencies and add CI validation |

## Development Workflow

Every change MUST follow:

1. Specification and acceptance criteria.
2. Contract and state transition review.
3. Focused failing test or reproducible check.
4. Small modular implementation.
5. Relevant unit and integration validation.
6. Documentation, `README.md` (when warranted by user-facing, setup, env, migration or deployment changes), memory and report synchronization.
7. Explicit review of security and financial impact.

Pull requests and agents MUST verify the constitution, modified contracts, `README.md` currency,
migration safety, test evidence and secret handling before implementation is considered complete.

## Governance

This constitution supersedes local conventions that conflict with it.
Any amendment MUST update this file, the sync impact report, dependent contracts, templates
and AGENTS.md where operational rules change.

Constitution versions follow semantic versioning:

- MAJOR: incompatible removal or redefinition of a principle.
- MINOR: a new principle or materially expanded requirement.
- PATCH: clarification, typo or non-semantic refinement.

Compliance reviews MUST cover: contract coverage, test evidence, RLS boundaries, financial
atomicity, secret handling, observability, migration reversibility and `README.md` currency when
changes affect behavior, setup, environment variables, migrations or deployment.

**Version**: 1.1.0 | **Ratified**: 2026-12-19 | **Last Amended**: 2026-12-21

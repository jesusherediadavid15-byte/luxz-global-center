# CI Validation Contract

**Status**: Active | **Version**: 1.0.0

**Producer**: GitHub Actions workflow

**Consumer**: Pull requests, protected branches and Netlify deployment reviewers

## Purpose

Run deterministic, credential-free quality checks for every pull request and push to the
production branch before changes are considered ready to deploy.

## Preconditions

- Node.js 22.18 or newer in the Node 22 line is installed by the workflow.
- Dependencies are installed only from the committed npm lockfile with `npm ci`.
- Tests and builds do not require production secrets or a live Supabase project.

## Input

- A commit pushed to `main`, or a pull request targeting `main`.
- The package manifest and committed lockfile.

## Output

- Workflow success only after unit tests, frontend build, Netlify function type-check and
  dependency audit pass.
- A failed check blocks CI success and reports a non-zero job status.

## Required checks

1. Install exact locked dependencies.
2. Run focused unit tests.
3. Run frontend TypeScript validation, Vite production build and Netlify Functions type-check.
4. Run `npm audit` at the configured severity threshold.
5. Start Vite and verify the home page, styles, TypeScript entries and static assets respond
   with HTTP 200 and contain expected stable content.

Checks MUST NOT use production credentials, mutate migrations, perform payments, approve
deposits, or write application data.

## Failure behavior

| Condition | Result | Retry |
|-----------|--------|-------|
| Dependency installation fails | CI job fails | After dependency or registry issue is fixed |
| A test, type-check or build fails | CI job fails | After the underlying defect is fixed |
| Dependency audit finds an issue at or above the configured threshold | CI job fails | After dependency remediation |
| Dev server does not return HTTP 200 | CI job fails | After startup or routing issue is fixed |

## Security and integrity

- Workflow token permissions MUST be read-only unless a documented workflow step requires more.
- No production secrets are configured or exposed to pull-request jobs.
- Unit and smoke tests MUST use deterministic fixtures and remain safe to replay.
- The CI workflow MUST never call payment, wallet approval, or account-mutating production APIs.

## Acceptance examples

- GIVEN a valid PR without production secrets, WHEN CI runs, THEN all credential-free checks
  complete successfully.
- GIVEN a failing unit test or failed TypeScript check, WHEN CI runs, THEN the workflow fails
  and does not report successful validation.

## Migration and rollback

- Migration: add or amend `.github/workflows/ci.yml` and the package test scripts.
- Rollback: revert the workflow and package-script change; application data is not mutated.


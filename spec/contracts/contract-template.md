# [CONTRACT_NAME]

**Status**: Draft | **Version**: 1.0.0

**Producer**:

**Consumer**:

## Purpose

[Why this contract exists.]

## Preconditions

- [Authentication requirement]
- [Authorization requirement]
- [External prerequisite]

## Input

```text
[Schema or operation contract]
```

## Output

```text
[Success schema]
```

## State transitions

| From | Event | To | Guard |
|------|-------|-----|-------|
| [state] | [event] | [state] | [server condition] |

## Failure behavior

| Condition | Stable error | HTTP or result status | Retry |
|-----------|--------------|-----------------------|-------|
| [condition] | [code] | [status] | [yes/no] |

## Security and integrity

- [Authorization rule]
- [Server validation rule]
- [Idempotency rule]
- [Audit rule]

## Acceptance examples

- GIVEN [context], WHEN [action], THEN [observable result].
- GIVEN [failure context], WHEN [action], THEN [no mutation occurs].

## Migration and rollback

- Migration:
- Rollback:


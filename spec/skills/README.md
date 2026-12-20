# Project Skills

This directory contains reusable project-specific skills for specification-driven agents.
It is separate from installed third-party or plugin skills.

## Skill structure

```text
spec/skills/
  <skill-name>/
    SKILL.md
    templates/
    scripts/
```

## Skill rules

- A skill MUST have one bounded responsibility.
- A skill MUST declare its inputs and expected outputs.
- A skill MUST not modify source code when the skill is research or assessment-only.
- A skill MUST not contain secrets or environment-specific credentials.
- A skill MUST reference repository contracts and acceptance criteria.
- A skill MUST be deterministic or clearly identify provider/model variability.
- A skill result MUST include validation evidence when it modifies an artifact.

## Recommended initial skills

1. `sdd-spec-author`
2. `sdd-contract-author`
3. `sdd-test-baseline`
4. `sdd-wallet-security`
5. `sdd-payment-integration`
6. `sdd-modular-refactor`
7. `sdd-runtime-validation`

Each skill should be implemented incrementally and should include:

- purpose and trigger;
- allowed and forbidden tools;
- input contract;
- output contract;
- validation steps;
- example invocation.

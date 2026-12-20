# Contract Specifications

Contracts in this directory define behavior without prescribing implementation details.
They are the second source of truth after [the constitution](../constitution.md).

## Required contract properties

Every contract MUST include:

- Stable contract name and semantic version.
- Producer and consumer.
- Authentication and authorization requirements.
- Input and output schemas.
- Valid state transitions.
- Success and failure behavior.
- Idempotency requirements.
- Audit and observability requirements.
- Acceptance examples.
- Migration and rollback notes.

## Proposed domains

- `catalog.contract.md`: product and price authority.
- `account.contract.md`: registration, session and profile behavior.
- `wallet.contract.md`: deposit, balance and transaction rules.
- `payment.contract.md`: provider payment and webhook behavior.
- `checkout.contract.md`: order creation, validation and fulfillment.
- `rbac.contract.md`: administrative roles and authorization.
- `ci.contract.md`: automated validation and deployment quality gates.

Use [contract-template.md](./contract-template.md) for every new contract.

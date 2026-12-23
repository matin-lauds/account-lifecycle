---
name: account-lifecycle
description: Implement or review account status, suspension and appeal workflows, administrator actions, session revocation, and security notifications with server-enforced state transitions.
---

# Account lifecycle

Use this skill when an application needs account status enforcement, reversible moderation, account appeals, administrative reinstatement, credential-related session revocation, or terminal account closure coordination. Do not treat general login UI, a client-side redirect, or a token's validity alone as sufficient authorization.

## Workflow

1. Inspect the target project's authentication provider, account table, session store, API guards, privileged roles, existing migrations, and user support routes. Reuse them instead of duplicating identity records.
2. Establish the state model and authorization matrix in [references/state-model.md](references/state-model.md). Clarify which actions the account owner, an authorized staff member, or a trusted closure worker may perform. Preserve existing policies.
3. Enforce account state and current session epoch on the server for every protected request. Add the deliberately narrow suspension-support route exception, and validate recent step-up proof where required. See [references/session-enforcement.md](references/session-enforcement.md).
4. Implement transitions transactionally, with a locked account row or compare-and-set revision; preserve suspension and appeal histories. Add duplicate-pending prevention, audit records, and a notification outbox in the same transaction. Follow [references/persistence.md](references/persistence.md).
5. Expose only a safe owner-facing status projection. Staff workflows require a separately authorized staff actor and recorded reason. Keep internal notes and credential material out of public responses, logs, and notification payloads. Read [references/operations.md](references/operations.md).
6. Test both allowed and prohibited actions with synthetic identities, including concurrent decisions, stale sessions, duplicate appeals, missing roles, mismatched suspension IDs, and delivery retries. Use [references/verification.md](references/verification.md).

## Executable reference

`assets/account-lifecycle.cjs` provides dependency-free, side-effect-free Node.js state and access-decision helpers. Its arguments are **already trusted server records**, not raw client JSON or unverified token claims. It returns proposed state/event data only; it does not make database writes, authenticate users, send notifications, or revoke actual provider tokens. Integrate those effects in the target application's server and transactional storage, then test them separately.

Run `npm test` from the repository root for synthetic reference tests. Do not deploy the helper as a complete identity or moderation server, and do not auto-suspend accounts solely due to an ordinary rejection, model error, or unverified inference.

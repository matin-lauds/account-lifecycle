---
name: account-lifecycle
description: Implement or review server-side account suspensions, appeals, reinstatement, session revocation, and audit notifications. Use for account state and access rules, including the final transition after a verified closure job.
license: Noncommercial use only. See LICENSE for terms and commercial permissions.
---

# Account Lifecycle

Follow the requested scope. For a review, identify the affected guard or transition, its impact and a test that demonstrates it. For implementation, adapt the relevant steps to the host's stack. Keep the separate deletion and data cleanup workflow outside the closure transition.

## Workflow

1. Inspect the target project's authentication provider, account table, session store, API guards, privileged roles, existing migrations, and user support routes. Reuse them instead of duplicating identity records.
2. Establish the state model and authorization matrix in [references/state-model.md](references/state-model.md). Clarify which actions the account owner, an authorized staff member, or a trusted closure worker may perform. Preserve existing policies.
3. Enforce account state and current session epoch on the server for every protected request. Add the deliberately narrow suspension-support route exception, and validate recent step-up proof where required. See [references/session-enforcement.md](references/session-enforcement.md).
4. Implement transitions transactionally, with a locked account row or compare-and-set revision; preserve suspension and appeal histories. Add duplicate-pending prevention, audit records, and a notification outbox in the same transaction. Follow [references/persistence.md](references/persistence.md).
5. Expose only a safe owner-facing status projection. For staff actions, verify that the actor has permission for this target and is a different person from the owner. Record the reason. Keep internal notes and credential material out of public responses, logs, and notification payloads. Read [references/operations.md](references/operations.md).
6. Test both allowed and prohibited actions with synthetic identities, including concurrent decisions, stale sessions, duplicate appeals, missing roles, mismatched suspension IDs, and delivery retries. Use [references/verification.md](references/verification.md).

## Optional interface

For a requested appeal page, open [the offline example](assets/preview.html) and try the pending state. Use a narrow centered column, a lock icon, a two-column incident summary and numbered review steps above the form. The sample pairs Times New Roman or [bundled Tinos](assets/fonts/tinos.css) with muted labels and light panels. Collapse the summary on narrow screens. Derive status and ownership from authorized server records in the real app.

## Executable reference

[The reference module](assets/account-lifecycle.cjs) accepts **server-verified records** and returns proposed state and event data. Never pass raw client JSON or unverified token claims. The host authenticates users, persists transitions, sends notifications and revokes provider tokens. Test these effects separately. Avoid automatic suspension based solely on an ordinary rejection, model error or unverified inference.

To run the synthetic tests with Node.js 20+, use `node --test assets/account-lifecycle.test.cjs` from the directory containing this `SKILL.md`. No package installation is needed.

For UI work, compare the rendered result with the [visual reference](references/preview.png). Keep the [font files and notices](assets/fonts/) together if reusing the sample styles.

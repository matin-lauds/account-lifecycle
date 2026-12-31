# Verification checklist

Use synthetic account IDs, incidents, session epochs, keys, and in-memory/test databases. Do not use production user information.

## Unit/reference

- Active account allows only authenticated, unexpired and unrevoked current-epoch sessions. Deny unknown routes, mismatched subjects and future/old step-up proofs.
- Suspension preserves account data but advances epoch; stale sessions fail immediately. Fresh restricted sessions allow only explicitly listed support routes and bind appeal access to the incident.
- Owner cannot suspend/decide their own account; staff needs verified identity, per-action scope and current step-up; closure worker is separately authorized.
- Appeal references the current suspension, duplicate/stale submissions fail, only one conflicting decision should be committed, and approval releases the matching incident only.
- Rejecting leaves suspension active; manual release cancels pending appeal. Credential changes advance epoch; closed accounts deny normal access.
- Audit events and outbox items omit private reason text and credentials; owner projection is limited.

## Integration (required in target application)

- Attempt simultaneous submit/approve/reject/release against real test transactions. Prove only one update can commit and no audit/outbox record exists for a rolled-back mutation.
- Verify provider revocation and proof invalidation; try a previously valid token through **every** backend/resource path, including any direct database or storage API. Deliberately make session lookup unavailable and confirm protected access fails safely.
- Try owner A reading/appealing account B; tamper client role/account/incident headers; replay expired and already exchanged support links; validate CSRF, rate limits and output escaping.
- Exercise notification worker duplicates, retries, timeouts, provider failure and reconciliation. Confirm only committed events are delivered and no sensitive details leak.
- Verify real closure workflow separately using a test identity; check deletion, backups/retention obligations and restricted post-closure support, where applicable.
- Keep incident histories; inspect owner/staff scopes and data minimization. Do not represent this reference's passing unit tests as a system-wide security audit.

Run `node --test assets/account-lifecycle.test.cjs` from the skill directory with Node.js 20+ or `npm test` from the full repository root. The synthetic tests run offline without an auth provider, datastore or mailbox.

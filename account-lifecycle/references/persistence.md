# Persistence, concurrency and notification delivery

## Suggested records

Adapt to the target datastore and existing schema; names below are conceptual. Use opaque server-generated IDs and protected foreign-key references.

| Record | Essential attributes / invariants |
| --- | --- |
| accounts | identity ID, status, monotonic revision, monotonic session epoch |
| suspensions | account ID, incident ID, opened/released times, reviewer and controlled reason code; at most one unreleased incident per account |
| appeals | account ID, suspension ID with ownership binding, submitted/decided times, status, restricted explanation, reviewer and decision note; unique attempt within incident |
| session proofs | account ID, session ID, epoch, purpose, verified time and expiry; bound, invalidated on epoch/credential change |
| audit events | unique event ID, actor/role, account/incident/appeal references, action, decision, time, reason code; append-only to normal application roles |
| outbox | event ID, type, recipient reference, delivery state, retry scheduling; unique event or channel/destination key for safe retry |
| idempotency records | scoped request key, actor, target, operation, payload digest, committed result; non-reusable for another payload |

Separate provider credentials, internal moderation notes and owner-facing projections. Use row-level authorization/storage access controls with server-only privileged credentials. Retain incident history in protected tables rather than relying on the pure snapshot in the reference module. Set justified access and retention policies for identifying metadata; preserve necessary audit records subject to applicable obligations.

## Atomic transaction

Pseudo-code, not a production migration:

```text
BEGIN
  establish trusted actor/permissions and verify recent proof
  lock the target account (or load with revision for compare-and-set)
  validate route authorization and current session/epoch
  check scoped idempotency key and its request digest
  read current active incident and appeal with the same ownership boundary
  proposal = applyTransition(currentSnapshot, action, actor, {expectedRevision, now})
  compare-and-set account revision; reject if zero rows updated
  insert/update incident + appeal rows consistently (release exactly current incident)
  persist restricted details, audit event, outbox event and idempotent result
COMMIT
```

Use a unique partial index or transactional equivalent for at most one open suspension and one pending appeal per policy. Bind appeal to the exact incident and account. On approval, atomically verify the appeal is pending, record approval, release the suspension and advance epoch. If either write fails, roll back the entire operation. Concurrent approve/reject requests cannot both win. For a different appeal policy (e.g. one rejected appeal followed by staff-authorized resubmission), define an explicit immutable attempt identity and duplicate-pending prevention.

Never reset revision/epoch to an old value. Don't blindly retry stale mutations: re-read, check actor scope and state, then reject or recompute only if the same intended operation remains valid. A closure worker should verify the corresponding completed, authorized privacy job before marking terminal state; deletion and purging are separate from this reference.

## Notifications

In the state transaction, create a durable outbox item keyed by the event. A worker claims pending items with a lease, resolves the recipient using the trusted account record, renders localized and escaped text, sends with a stable provider idempotency key if supported, records the provider result and retries transient failures using bounded backoff. If a timeout leaves the outcome uncertain, reconcile before re-sending or use provider idempotency. Delivery failure does not undo the account action. No actual email sends are implemented by the helper.

Never include raw credentials, recovery codes, unrestricted signed tokens, internal notes or full account data in email. Provide a safe status/support link and limited reason information according to policy. Keep private details in authenticated staff or owner views.

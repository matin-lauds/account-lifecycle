# Account Lifecycle

This dependency-free Node.js state machine handles suspensions, appeals, reinstatement, credential changes, and account closure. It evaluates account status, session validity, and permission to perform an action separately.

Each successful transition produces a new snapshot, an audit event, and a proposed notification. Use the [server module](account-lifecycle/assets/account-lifecycle.cjs) in an application or the [Agent Skill](account-lifecycle/SKILL.md) to design and review an integration.

## Try a suspension

Install the package in an application running Node.js 20 or newer. You can also run the example from the root of a local clone.

```sh
npm install github:matin-lauds/Account-Chronicle
```

Save the following as `demo.cjs` and run `node demo.cjs`. All identities, times and sessions are synthetic. A real server must verify identity and issue a separate restricted session. Never trust client claims or update an old session’s epoch to grant access.

```js
const {
  ACTIONS, ROUTES, createAccount, applyTransition, accessDecision, ownerStatus
} = require('account-lifecycle')

const now = 1_800_000_000_000
const account = createAccount('demo-owner')
const session = {
  authenticated: true, kind: 'normal', accountId: account.id,
  epoch: account.sessionEpoch, expiresAt: now + 60_000, revoked: false
}
const staff = {
  id: 'demo-reviewer', role: 'admin', scopes: ['account:suspend'],
  verified: true, stepUpVerified: true
}
const result = applyTransition(account, {
  type: ACTIONS.SUSPEND, suspensionId: 'case-01',
  reasonCode: 'policy_review', internalReason: 'Synthetic review note'
}, staff, { expectedRevision: account.revision, now })

const current = result.account
const support = {
  ...session, kind: 'support', epoch: current.sessionEpoch,
  suspensionId: 'case-01', supportRoutes: [ROUTES.STATUS]
}
const check = (state, proof, route) =>
  accessDecision(state, proof, { route, now })

console.log(check(account, session, ROUTES.BUSINESS).reason)
console.log(check(current, session, ROUTES.BUSINESS).reason)
console.log(check(current, support, ROUTES.BUSINESS).reason)
if (check(current, support, ROUTES.STATUS).allowed) {
  console.log(ownerStatus(current).status, current.revision,
    current.sessionEpoch, result.revokeSessions)
}
```

Expected output

```text
allowed
stale-session
restricted-session
suspended 1 1 true
```

Before suspension, the session can access the business route. After suspension, its `epoch` falls behind the account’s `sessionEpoch`. The fresh support session can read status only. The final line shows the suspended state, both counters at 1 and a request for the application to revoke older sessions.

## Transitions and permissions

Every successful `applyTransition` creates a new account snapshot and increments `revision`. Only transitions returning `revokeSessions: true` increment `sessionEpoch`. Submitting an appeal therefore affects sessions differently from approving one.

| Action | Actor and required scope | Result | Session epoch |
| --- | --- | --- | --- |
| `SUSPEND` | Admin with `account:suspend` | Open an incident and move from active to suspended | +1 |
| `APPEAL` | Owner with `appeal:submit` | Remain suspended and open a pending appeal for this incident | Unchanged |
| `DECIDE` | Admin with `appeal:decide` | Approval restores access eligibility. Rejection leaves the suspension in place. | +1 on approval only |
| `REINSTATE` | Admin with `account:reinstate` | Release the specified suspension and cancel any pending appeal | +1 |
| `ROTATE` | Active owner with `security:manage` or admin with `security:revoke` | Preserve status and invalidate older sessions | +1 |
| `CLOSE` | `closure-worker` with `account:finalize-closure` | Move an active or suspended account to closed and cancel a pending appeal | +1 |

Every actor except the closure worker needs verified recent step-up authentication. The reference accepts one appeal per `suspensionId`. A decision must also match the pending `appealId`. Reinstatement requires a fresh session. The `closed` state is terminal. Finalize closure only after the host’s separate privacy and cleanup job completes.

## Module API

- `createAccount(id)` returns an in-memory `active` account with both counters set to zero.
- `applyTransition(account, action, trustedActor, { expectedRevision, now })` returns `account`, `event`, `notification`, `privateRecord` and `revokeSessions`. The caller persists the result and performs side effects.
- `accessDecision(account, session, { route, now, requireStepUp, stepUpMaxAgeMs })` returns `{ allowed, reason }`. Times are in milliseconds. When required, step-up evidence has a default maximum age of 300,000 ms.
- `ownerStatus(account)` selects status, revision and limited incident and appeal fields. Verify the owner and authorize the status route before returning this view.
- `ACTIONS`, `STATUS` and `ROUTES` expose constants. ES modules can destructure the default CommonJS import.

### Handle denials and conflicts

| Result or exception | Application response |
| --- | --- |
| `LifecycleError.code` equals `STALE_REVISION` | Reload the snapshot and permissions. Check whether the intended action still applies. |
| `SUSPENSION_MISMATCH` or `APPEAL_NOT_PENDING` | Refresh the incident and appeal to avoid applying an old decision to another case. |
| `APPEAL_ALREADY_EXISTS` | Show the existing appeal’s progress and preserve its history. |
| `stale-session` or `stale-support-session` | Stop the protected request, reauthenticate and check the current incident. |
| `step-up-required` | Obtain fresh evidence for this action and evaluate the policy again on the server. |

## Integrate with a service

1. **Verify the actor.** Resolve roles, permissions, recent authentication and session state from trusted sources. Choose route constants on the server and authorize the target object. Base suspension decisions on verified policy evidence. A routine tool refusal or an unverified inference is insufficient.
2. **Commit the change.** Lock the account or use a conditional revision update. Enforce incident ownership, appeal uniqueness and request idempotency. Persist state, incident history, audit and notification outbox records in one transaction. Store `privateRecord` separately with restricted access.
3. **Revoke access.** Check the current epoch on every protected API, database and storage path. Revoke old provider sessions, refresh grants and related proofs. Queue durable retries if needed. Keep support sessions short-lived and limited to explicitly authorized status, appeal and privacy routes.
4. **Deliver notifications.** Correlate audit and outbox records by `event.eventId` and deduplicate delivery. The host handles email, rate limits, CSRF defenses and erasure. Keep credentials and private notes out of notifications.

[State model](account-lifecycle/references/state-model.md) · [Session enforcement](account-lifecycle/references/session-enforcement.md) · [Persistence and concurrency](account-lifecycle/references/persistence.md) · [Operations](account-lifecycle/references/operations.md)

## Use with a coding agent

From the target project root, use **one** of the following commands to install the [Agent Skill](account-lifecycle/SKILL.md). If you already have a clone, skip the clone command and adjust the source path.

**Bash**

```bash
git clone https://github.com/matin-lauds/Account-Chronicle.git account-lifecycle
mkdir -p .agents/skills
cp -R account-lifecycle/account-lifecycle .agents/skills/
```

**PowerShell**

```powershell
git clone https://github.com/matin-lauds/Account-Chronicle.git account-lifecycle
New-Item -ItemType Directory -Force .agents/skills | Out-Null
Copy-Item -Recurse account-lifecycle/account-lifecycle .agents/skills/
```

The installed path should be `.agents/skills/account-lifecycle/SKILL.md`. For all projects, copy the same inner directory to `~/.agents/skills/`. Other compatible agents can import that directory. In Codex, try the following request.

> $account-lifecycle Review suspension, appeal and reinstatement using our existing authentication and database. Check stale sessions and test two administrators deciding the same appeal concurrently.

## Run the tests

From the repository root, run the following commands.

```sh
npm ci
npm test
```

The [eight unit tests](account-lifecycle/assets/account-lifecycle.test.cjs) use synthetic identities to cover session epochs, route scope, privileged actions, incident-bound appeals, revision conflicts, reinstatement, closure and safe projections. Follow the [verification checklist](account-lifecycle/references/verification.md) to test transaction races, provider revocation, data access and delivery retries in your application.

## License

[MIT](LICENSE).

# Account Lifecycle

[English](README.md) · [简体中文](README.zh-CN.md)

A portable Agent Skill and dependency-free Node.js reference for account status enforcement, suspension, appeals, reinstatement, credential-related session revocation, staff audit trails and security notifications.

It is independent of deployed applications. The integrating application provides its own identities, roles, authentication, data store, business policy, and notification provider. The examples contain synthetic records only.

## Features

| Capability | Description |
| --- | --- |
| State machine | Active, suspended and terminal closed states; explicitly scoped transitions and incident-bound appeals. |
| Session enforcement | Checks authenticated subject, expiry, revocation, current security epoch, route scope and optional recent step-up evidence. |
| Appeals | One appeal per suspension in the reference; approval/rejection tied to the currently active case; separate administrator release workflow. |
| Audit and notices | Proposed event and notification records with stable identifiers, private notes separated from owner-facing state. |
| Reusable Skill | Structured instructions plus implementation, persistence, operations and verification references. |

## 1. Install the Agent Skill

Clone into a temporary location, then copy the inner folder into your target project's `.agents/skills/`.

```bash
git clone https://github.com/auraliushale-rgb/account-lifecycle.git
mkdir -p .agents/skills
cp -R account-lifecycle/account-lifecycle .agents/skills/
```

On Windows PowerShell:

```powershell
git clone https://github.com/auraliushale-rgb/account-lifecycle.git
New-Item -ItemType Directory -Force .agents/skills | Out-Null
Copy-Item -Recurse account-lifecycle/account-lifecycle .agents/skills/
```

For a user-wide install, copy the inner `account-lifecycle` folder (containing `SKILL.md`) to `~/.agents/skills/`. Invoke:

```text
$account-lifecycle
```

Example request: "Use the account-lifecycle skill to add suspension, appeals and secure session invalidation to this project. Reuse the existing authentication and data store."

Other assistants supporting the Agent Skills directory format can import the same inner folder according to their own installation instructions.

## 2. Call the reference module in an application

Requirement: Node.js 20 or newer. No third-party runtime packages are required.

```bash
npm install github:auraliushale-rgb/account-lifecycle
```

CommonJS:

```js
const {
  createAccount, ACTIONS, ROUTES, applyTransition, accessDecision, ownerStatus
} = require('account-lifecycle');
```

ES modules can import the CommonJS default namespace and destructure its exports.

### Account transition

```js
const account = createAccount('synthetic-user');
const staff = {
  id: 'synthetic-staff',
  role: 'admin',
  verified: true,
  stepUpVerified: true,
  scopes: ['account:suspend']
};
const result = applyTransition(account, {
  type: ACTIONS.SUSPEND,
  suspensionId: 'synthetic-incident',
  reasonCode: 'policy_review',
  internalReason: 'Synthetic review note'
}, staff, { expectedRevision: account.revision, now: Date.now() });

console.log(result.account.status); // suspended
console.log(result.revokeSessions); // true
console.log(ownerStatus(result.account)); // restricted owner projection
```

This is an in-memory example. Never construct a trusted actor from unverified client JSON. In real use, authenticate and authorize the actor, load the current state under a transaction, validate state/permissions and proof freshness, persist the new state via compare-and-set, record the incident history, event and notification outbox, and revoke stale sessions. The helper returns a proposal; it is not a persistence or authentication system.

### Access decision

```js
const now = Date.now();
const freshSession = {
  authenticated: true,
  accountId: result.account.id,
  expiresAt: now + 60000,
  revoked: false,
  epoch: result.account.sessionEpoch,
  kind: 'normal',
  assuredAt: now
};
const decision = accessDecision(result.account, freshSession, {
  route: ROUTES.BUSINESS, now
});
// A suspended account is denied business access.
```

The session must originate from your trusted server after verification. A correct account status, UI redirect, or valid token is never sufficient by itself; enforce object-level and datastore permissions too.

## 3. API surface

- `createAccount(id)`: creates a synthetic initial active snapshot with revision and epoch zero.
- `applyTransition(account, action, trustedActor, { expectedRevision, now })`: returns proposed account, audit event, notification, private record and session-revocation indication. Raises a `LifecycleError` for invalid authority/state or a stale revision.
- `accessDecision(account, session, { route, now, requireStepUp, stepUpMaxAgeMs })`: returns a restricted decision; fails closed on invalid account/session data.
- `ownerStatus(account)`: projects only selected status and appeal fields; must be called after authorizing the owner's status route.
- `STATUS`, `ROUTES`, `ACTIONS`, `LifecycleError`: exported constants and error type.

## 4. Integration boundaries

The module does not connect to identity providers, databases or email services. The host app must implement:

- actual authentication, staff permission checks and recent factor verification;
- server-side access gates for every protected route and direct data/storage path;
- locked or compare-and-set state changes, unique incident/appeal constraints, idempotency and immutable audit/outbox writes;
- provider session/refresh token revocation, support-grant security, CSRF and rate-limit controls;
- separate verified privacy/deletion workflows and real notification delivery.

Do not auto-suspend a user because of an ordinary tool refusal or unverified inference. Adopt moderation and appeal rules appropriate to your application and relevant obligations. The code is a reference, not a system-level security certification.

## 5. Repository structure

```text
account-lifecycle/
  SKILL.md
  assets/
    account-lifecycle.cjs
    account-lifecycle.test.cjs
  references/
    state-model.md
    session-enforcement.md
    persistence.md
    operations.md
    verification.md
README.md
README.zh-CN.md
package.json
package-lock.json
LICENSE
```

See [the Skill](account-lifecycle/SKILL.md), [state model](account-lifecycle/references/state-model.md), [sessions](account-lifecycle/references/session-enforcement.md), [persistence](account-lifecycle/references/persistence.md), [operations](account-lifecycle/references/operations.md) and [verification](account-lifecycle/references/verification.md).

## 6. Tests

```bash
npm ci
npm test
```

The included tests use synthetic identities and cover access gating, privileged roles, epoch invalidation, scoped suspension support, incident-bound appeals, stale revisions, release, closure, and safe projections/events. They do not perform real database transactions, send emails or verify actual identity-provider sessions. Run end-to-end checks separately when integrating.

## License

This project is available under the [MIT License](LICENSE).

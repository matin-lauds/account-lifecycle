# State and authority model

## Distinguish account state from authentication

- **active:** normal business access is eligible only after authentication, current-session and authorization checks.
- **suspended:** temporary restriction; do not delete the identity, erase its data, or expose business features. Preserve limited account-status, appeal, and privacy-request routes if policy allows. A support grant cannot become an ordinary session.
- **closed:** terminal state in this reference. User-initiated account deletion is a separate verified workflow with identity-provider and data-retention consequences; mark closure complete only when that workflow succeeds.

Use independent credential state and session epoch/revision. A successful sign-in does not imply active status, current consent, MFA assurance or resource authorization.

## Transition matrix

| Action | Starting state | Required actor | Result |
| --- | --- | --- | --- |
| Suspend | active | verified staff, account:suspend, recent step-up | suspended; new suspension record; advance session epoch |
| Submit appeal | suspended with current suspension ID | owner with restricted support or normal verified session, appeal:submit, recent step-up | one pending appeal; remain suspended |
| Approve appeal | suspended; pending appeal bound to current suspension | verified staff, appeal:decide, recent step-up | approve and release in one transaction; advance epoch |
| Reject appeal | suspended; pending appeal bound to current suspension | same as approval | remain suspended, close appeal |
| Manual reinstate | suspended with matching ID | verified staff, account:reinstate, recent step-up | release; cancel pending appeal; advance epoch |
| Credential change | active owner or authorized staff | owner security:manage or staff security:revoke, recent step-up | preserve account status; advance epoch |
| Finalize closure | active or suspended | trusted worker scoped to completed verified closure job | closed; invalidate sessions and outstanding suspension/appeal |

The example supports one appeal per suspension incident. If target policy allows reconsideration, implement explicit staff-authorized reopening or a new uniquely indexed attempt; never silently overwrite a decided appeal. Do not auto-reinstate after a timeout without an explicit policy. Do not equate subscription cancellation, billing failure, routine model rejection, suspected abuse, or a UI error with suspension. Verify applicable product rules and human review/appeal requirements before implementing automated enforcement.

## Actor identity

Derive actor ID and privileges from server-verified claims and role data. Never accept a submitted account ID as the auth subject. A request may identify a target only after the operator is authorized for that target. For sensitive actions verify recent authentication intent. Use per-action privileges; a general administrator label is insufficient.

Map staff and account IDs into the same identity namespace. The helper denies admin actions when the actor ID matches the target. If several IDs refer to the same person, the host must also check that relationship. Use the owner path for personal credential changes.

Pass only the current incident and its appeal when suspended. A pending appeal requires an active suspension. Decided appeals require a numeric `decidedAt` timestamp in epoch milliseconds. Keep older incidents and free-text reasons in separate protected records. Use stable controlled reason codes in audit and allow safe user-facing explanations where policy requires them.

# Sessions and restricted access

## Server gate

1. Verify session signature/provider record, expiration, revocation and expected audience; compare authenticated subject to owner identity. Reject malformed claims. Treat every client-provided field as untrusted.
2. Read current account state and security epoch from an authoritative store. A missing row, failed status lookup, or unavailable session verifier must stop protected access (return a service error, not a false "active").
3. Compare the session's issuance epoch with the current epoch; check expiry and revocation. On required step-up routes, validate a recent, one-time/purpose-scoped proof or session-bound assurance. A stale, expired, revoked, or differently bound proof cannot pass.
4. Apply account-state and route-capability checks, then object-level authorization. Use explicit server route/purpose constants; never let a request parameter toggle a bypass.
5. Apply equivalent checks to direct database or object-storage paths. If clients can bypass the API, secure the data layer with owner-scoped policies, restricted grants and privileged server operations. For PostgreSQL security-definer functions, use a fixed search path and narrowly granted execute permissions.

## Suspended-user support

Provide a minimal separate route set, if applicable: status, appeal submission/read, and privacy requests. A support session must be freshly authenticated, short-lived, bound to the account/suspension/purpose and unavailable for business data, general session creation, or security changes. A restricted support link can be exchanged for a short-lived server-side grant after verification; store only its hash, enforce one-time use, expiration, subject binding and revocation. Do not expose signed link values in analytics, logs, referrers or URLs sent to third parties. Apply CSRF and same-origin controls for cookie-authenticated mutations.

For a suspended user who remains eligible for privacy requests, route the request to the separate privacy workflow, require appropriate identity checks, and avoid exposing unnecessary data. Do not grant unrestricted access to complete a support form. On closure, use any dedicated lawful support/recovery channel outside normal authenticated business access, not a prior account session.

## Session revocation

Advance the security epoch transactionally when the account is suspended, released, credentials are changed, or closure is completed. Invalidate session-bound step-up proofs, refresh grants, active provider sessions and server-managed cookies using the provider's supported revocation/rotation operations. If provider revocation is asynchronous, deny stale epochs immediately in every server and data-layer access path and retry cleanup through a durable worker. Rotate the session ID after privilege changes; do not silently reactivate a previously suspended session. Record immutable audit events, not credential contents.

`accessDecision(account, session, options)` in the reference module checks already-verified account/session records. The host must calculate route, role, epoch and proof freshness server-side; it is not a JWT validator, CSRF defense or real session store.

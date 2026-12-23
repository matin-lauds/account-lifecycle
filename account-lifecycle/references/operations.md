# Owner and staff operations

## Owner-facing

- **Status:** show active/suspended/closed state, appropriate human-readable explanation, and safe next steps. Do not include unrelated account info, raw policy/moderation detail, credential secrets or reviewer identities. The reference `ownerStatus` deliberately omits private reason text and security metadata; use only after authorizing the current owner.
- **Appeal:** display one current incident and the request status; allow only the authorized owner/current support grant. Validate input length, purpose and encoded output; prevent duplicate submission under concurrent requests. Give the owner a safe result and independently send any notification after commit.
- **Session security:** invalidate sessions on significant credential changes in accordance with policy; ask the user for recent verification rather than silently removing an enabled factor.
- **Privacy requests:** may be possible even while normal access is suspended. Reuse the target project's separately verified privacy-request workflow, not a suspension bypass.

## Administrative

- Gate sensitive operations by an explicitly verified staff role **and** action permission. Verify recent step-up; never expose privileged database/service credentials to client UI.
- List cases through an authorized, scoped and paginated server endpoint. Redact irrelevant identifying data and restrict note visibility.
- Require staff reason code plus restricted note for suspension or a decision; present the affected identity and current incident clearly. Record actor/target/action/time and previous/new status in audit. Keep reviewer and account-owner roles distinct.
- Approval releases only the currently pending appeal's active suspension. Rejection leaves restrictions unchanged. Manual reinstatement must be separately authorized with a reason, cancel any pending appeal consistently, and prompt a newly authenticated session.
- Batch moderation and permanent account closure need clear policy authority and separate verification; never infer approval from client flags. Exact response/error messages should not enable unauthorized account enumeration.

A status code/reason from the reference helper is internal. Map it to appropriate HTTP status codes (e.g. authentication error, insufficient privilege, stale/conflicting revision) and safe localized messages. Test support routes directly; hiding a button or client-side guard is only presentation.

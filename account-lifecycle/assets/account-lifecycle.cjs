'use strict';

// Pure, dependency-free reference. Call from trusted server code inside the
// application's transaction. Input actors and sessions must already have been
// authenticated by the host; the helper never trusts raw request claims.

const STATUS = Object.freeze({ ACTIVE: 'active', SUSPENDED: 'suspended', CLOSED: 'closed' });
const ROUTES = Object.freeze({
  BUSINESS: 'business',
  STATUS: 'status',
  APPEAL_READ: 'appeal:read',
  APPEAL_SUBMIT: 'appeal:submit',
  SECURITY: 'security:manage',
  PRIVACY: 'privacy:request',
});
const ACTIONS = Object.freeze({
  SUSPEND: 'suspend',
  APPEAL: 'submit-appeal',
  DECIDE: 'decide-appeal',
  REINSTATE: 'reinstate',
  ROTATE: 'credential-changed',
  CLOSE: 'finalize-closure',
});
const SUPPORT = new Set([ROUTES.STATUS, ROUTES.APPEAL_READ, ROUTES.APPEAL_SUBMIT, ROUTES.PRIVACY]);
const ALLOWED_ROUTES = new Set(Object.values(ROUTES));
const ACTIVE_ROUTES = new Set([ROUTES.BUSINESS, ROUTES.STATUS, ROUTES.SECURITY, ROUTES.PRIVACY]);
const REASON_CODE = /^[a-z][a-z0-9_-]{0,63}$/;

class LifecycleError extends Error {
  constructor(code) { super(code); this.name = 'LifecycleError'; this.code = code; }
}
function fail(code) { throw new LifecycleError(code); }
function safeId(value) { return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value); }
function timestamp(value) { return Number.isSafeInteger(value) && value >= 0; }
function counter(value) { return Number.isSafeInteger(value) && value >= 0; }
function ensureAccount(account) {
  if (!account || !safeId(account.id) || !Object.values(STATUS).includes(account.status) ||
      !counter(account.revision) || !counter(account.sessionEpoch)) fail('INVALID_ACCOUNT');
  if ((account.status === STATUS.SUSPENDED) !== Boolean(account.suspension)) fail('INVALID_ACCOUNT');
  if (account.suspension && (!safeId(account.suspension.id) ||
      !timestamp(account.suspension.openedAt))) fail('INVALID_ACCOUNT');
  const appeal = account.appeal;
  if (appeal) {
    if (!safeId(appeal.id) || !safeId(appeal.suspensionId) || !timestamp(appeal.createdAt) ||
        !['pending', 'approved', 'rejected', 'cancelled'].includes(appeal.status)) fail('INVALID_ACCOUNT');
    if (appeal.status === 'pending') {
      if (!account.suspension || appeal.decidedAt != null) fail('INVALID_ACCOUNT');
    } else if (!timestamp(appeal.decidedAt)) fail('INVALID_ACCOUNT');
    // Approved and cancelled appeals have already released their suspension.
    if (account.suspension && (appeal.suspensionId !== account.suspension.id ||
        !['pending', 'rejected'].includes(appeal.status))) fail('INVALID_ACCOUNT');
  }
  return account;
}
function createAccount(id) {
  if (!safeId(id)) fail('INVALID_ACCOUNT');
  return { id, status: STATUS.ACTIVE, revision: 0, sessionEpoch: 0, suspension: null, appeal: null };
}

// now and session claims must come from the trusted server. Return denial, never throw.
function accessDecision(account, session, options = {}) {
  try { ensureAccount(account); } catch { return { allowed: false, reason: 'account-invalid' }; }
  const { route, now, requireStepUp = false, stepUpMaxAgeMs = 300000 } = options ?? {};
  if (!timestamp(now) || !ALLOWED_ROUTES.has(route) ||
      typeof requireStepUp !== 'boolean' || !counter(stepUpMaxAgeMs))
    return { allowed: false, reason: 'invalid-policy' };
  if (!session || session.authenticated !== true || session.accountId !== account.id)
    return { allowed: false, reason: 'not-authenticated' };
  if (!timestamp(session.expiresAt) || session.expiresAt <= now || session.revoked !== false)
    return { allowed: false, reason: 'session-expired-or-revoked' };
  if (session.epoch !== account.sessionEpoch)
    return { allowed: false, reason: 'stale-session' };
  if (account.status === STATUS.CLOSED)
    return { allowed: false, reason: 'account-closed' };
  if (session.kind !== 'normal' && session.kind !== 'support')
    return { allowed: false, reason: 'invalid-session-kind' };
  if (session.kind === 'support') {
    if (!SUPPORT.has(route) || !Array.isArray(session.supportRoutes) ||
        !session.supportRoutes.includes(route))
      return { allowed: false, reason: 'restricted-session' };
    if (account.status !== STATUS.SUSPENDED || session.suspensionId !== account.suspension.id)
      return { allowed: false, reason: 'stale-support-session' };
  }
  if (account.status === STATUS.SUSPENDED && !SUPPORT.has(route))
    return { allowed: false, reason: 'account-suspended' };
  if (account.status === STATUS.ACTIVE && !ACTIVE_ROUTES.has(route))
    return { allowed: false, reason: 'route-not-applicable' };
  if (requireStepUp &&
      (!timestamp(session.assuredAt) || session.assuredAt > now ||
       now - session.assuredAt > stepUpMaxAgeMs))
    return { allowed: false, reason: 'step-up-required' };
  return { allowed: true, reason: 'allowed' };
}

function requireActor(actor, allowedRole, scope, account) {
  if (!actor || actor.verified !== true || actor.role !== allowedRole || !safeId(actor.id))
    fail('FORBIDDEN');
  if (allowedRole === 'owner' && actor.id !== account.id) fail('FORBIDDEN');
  if (allowedRole === 'admin' && actor.id === account.id) fail('FORBIDDEN');
  if (scope && (!Array.isArray(actor.scopes) || !actor.scopes.includes(scope))) fail('FORBIDDEN');
  // A verified actor is not necessarily recent enough for sensitive mutations.
  if (allowedRole !== 'closure-worker' && actor.stepUpVerified !== true) fail('STEP_UP_REQUIRED');
}
function requireReasonCode(value) {
  if (typeof value !== 'string' || !REASON_CODE.test(value)) fail('INVALID_REASON_CODE');
  return value;
}
function requireText(value, min = 1, max = 4000) {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max)
    fail('INVALID_REASON_TEXT');
  return value.trim();
}
function requireId(value) {
  if (!safeId(value)) fail('INVALID_ID');
  return value;
}
function bump(value) {
  if (!counter(value) || value === Number.MAX_SAFE_INTEGER) fail('COUNTER_OVERFLOW');
  return value + 1;
}

// trustedActor is verified internally by the host, not by request JSON.
// expectedRevision is the version used by the host's database compare-and-set.
// New IDs must be unique and generated by the server. Notes are restricted data.
function applyTransition(account, action, trustedActor, options = {}) {
  ensureAccount(account);
  const { expectedRevision, now } = options;
  if (!counter(expectedRevision) || expectedRevision !== account.revision) fail('STALE_REVISION');
  if (!timestamp(now) || !action || !Object.values(ACTIONS).includes(action.type)) fail('INVALID_ACTION');
  if (account.status === STATUS.CLOSED) fail('ACCOUNT_CLOSED');
  const next = structuredClone(account);
  const change = { type: action.type, reasonCode: null, suspensionId: null, appealId: null, decision: null };
  let privateRecord = null;
  let revokeSessions = false;

  switch (action.type) {
    case ACTIONS.SUSPEND: {
      requireActor(trustedActor, 'admin', 'account:suspend', account);
      if (account.status !== STATUS.ACTIVE) fail('ALREADY_SUSPENDED');
      change.reasonCode = requireReasonCode(action.reasonCode);
      change.suspensionId = requireId(action.suspensionId);
      requireText(action.internalReason);
      next.status = STATUS.SUSPENDED;
      next.suspension = { id: change.suspensionId, openedAt: now, reasonCode: change.reasonCode };
      next.appeal = null;
      privateRecord = { kind: 'suspension-opened', id: change.suspensionId, note: action.internalReason.trim() };
      revokeSessions = true;
      break;
    }
    case ACTIONS.APPEAL: {
      requireActor(trustedActor, 'owner', 'appeal:submit', account);
      if (account.status !== STATUS.SUSPENDED ||
          action.suspensionId !== account.suspension.id) fail('SUSPENSION_MISMATCH');
      if (account.appeal) fail('APPEAL_ALREADY_EXISTS'); // one appeal per suspension in this reference
      change.suspensionId = account.suspension.id;
      change.appealId = requireId(action.appealId);
      const reason = requireText(action.reason, 10, 4000);
      next.appeal = { id: change.appealId, suspensionId: change.suspensionId,
        status: 'pending', createdAt: now };
      privateRecord = { kind: 'appeal-submitted', id: change.appealId, note: reason };
      break;
    }
    case ACTIONS.DECIDE: {
      requireActor(trustedActor, 'admin', 'appeal:decide', account);
      if (account.status !== STATUS.SUSPENDED || !account.appeal ||
          account.appeal.status !== 'pending' || action.appealId !== account.appeal.id ||
          action.suspensionId !== account.suspension.id ||
          account.appeal.suspensionId !== account.suspension.id) fail('APPEAL_NOT_PENDING');
      if (action.decision !== 'approved' && action.decision !== 'rejected') fail('INVALID_DECISION');
      change.reasonCode = requireReasonCode(action.reasonCode);
      change.suspensionId = account.suspension.id;
      change.appealId = account.appeal.id;
      change.decision = action.decision;
      const note = requireText(action.internalReason);
      next.appeal = { ...next.appeal, status: action.decision, decidedAt: now };
      if (action.decision === 'approved') {
        next.status = STATUS.ACTIVE;
        next.suspension = null;
        revokeSessions = true;
      }
      privateRecord = { kind: 'appeal-decided', id: change.appealId, note, decision: action.decision };
      break;
    }
    case ACTIONS.REINSTATE: {
      requireActor(trustedActor, 'admin', 'account:reinstate', account);
      if (account.status !== STATUS.SUSPENDED ||
          action.suspensionId !== account.suspension.id) fail('SUSPENSION_MISMATCH');
      change.reasonCode = requireReasonCode(action.reasonCode);
      change.suspensionId = account.suspension.id;
      privateRecord = { kind: 'suspension-released', id: change.suspensionId,
        note: requireText(action.internalReason) };
      if (account.appeal && account.appeal.status === 'pending') {
        change.appealId = account.appeal.id;
        next.appeal = { ...next.appeal, status: 'cancelled', decidedAt: now };
      }
      next.status = STATUS.ACTIVE;
      next.suspension = null;
      revokeSessions = true;
      break;
    }
    case ACTIONS.ROTATE: {
      if (trustedActor?.role === 'owner') {
        requireActor(trustedActor, 'owner', 'security:manage', account);
        if (account.status !== STATUS.ACTIVE) fail('ACCOUNT_NOT_ACTIVE');
      } else {
        requireActor(trustedActor, 'admin', 'security:revoke', account);
      }
      change.reasonCode = requireReasonCode(action.reasonCode);
      revokeSessions = true;
      break;
    }
    case ACTIONS.CLOSE: {
      requireActor(trustedActor, 'closure-worker', 'account:finalize-closure', account);
      // The host must verify the completed privacy/closure job and its lawful
      // retention and identity-provider cleanup before authorizing this worker.
      requireId(action.closureJobId);
      change.reasonCode = requireReasonCode(action.reasonCode);
      change.suspensionId = account.suspension?.id ?? null;
      change.appealId = account.appeal?.status === 'pending' ? account.appeal.id : null;
      if (change.appealId)
        next.appeal = { ...next.appeal, status: 'cancelled', decidedAt: now };
      next.suspension = null;
      next.status = STATUS.CLOSED;
      revokeSessions = true;
      privateRecord = { kind: 'closure-finalized', jobId: action.closureJobId };
      break;
    }
  }

  next.revision = bump(account.revision);
  if (revokeSessions) next.sessionEpoch = bump(account.sessionEpoch);
  const event = {
    eventId: JSON.stringify([account.id, next.revision]),
    accountId: account.id,
    actorId: trustedActor.id,
    actorRole: trustedActor.role,
    action: change.type,
    previousStatus: account.status,
    nextStatus: next.status,
    reasonCode: change.reasonCode,
    suspensionId: change.suspensionId,
    appealId: change.appealId,
    decision: change.decision,
    occurredAt: now,
    revokeSessions,
  };
  // Store event and outbox record in the same transaction as this state. The
  // worker resolves the verified recipient internally; no email or note here.
  const notification = {
    eventId: event.eventId,
    accountId: account.id,
    type: change.type,
    status: next.status,
    appealStatus: next.appeal?.status ?? null,
  };
  return { account: next, event, notification, privateRecord, revokeSessions };
}

// Must be called only after authorizing the requesting owner/status route.
// A projection is not an authorization function.
function ownerStatus(account) {
  ensureAccount(account);
  return {
    status: account.status,
    revision: account.revision,
    suspension: account.suspension ? {
      id: account.suspension.id,
      openedAt: account.suspension.openedAt,
    } : null,
    appeal: account.appeal ? {
      id: account.appeal.id,
      status: account.appeal.status,
      createdAt: account.appeal.createdAt,
      decidedAt: account.appeal.decidedAt ?? null,
    } : null,
  };
}

module.exports = { STATUS, ROUTES, ACTIONS, LifecycleError, createAccount, accessDecision, applyTransition, ownerStatus };

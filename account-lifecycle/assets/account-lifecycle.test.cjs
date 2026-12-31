'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { STATUS, ROUTES, ACTIONS, createAccount, accessDecision, applyTransition, ownerStatus } = require('./account-lifecycle.cjs');

const now = 1700000000000;
const owner = { id: 'synthetic-owner', role: 'owner', verified: true, stepUpVerified: true,
  scopes: ['appeal:submit', 'security:manage'] };
const admin = { id: 'synthetic-staff', role: 'admin', verified: true, stepUpVerified: true,
  scopes: ['account:suspend', 'account:reinstate', 'appeal:decide', 'security:revoke'] };
const worker = { id: 'synthetic-closure-worker', role: 'closure-worker', verified: true,
  scopes: ['account:finalize-closure'] };
const base = () => createAccount(owner.id);
const session = (account, overrides = {}) => ({
  authenticated: true, accountId: account.id, expiresAt: now + 300000, revoked: false,
  epoch: account.sessionEpoch, kind: 'normal', assuredAt: now - 1000, ...overrides,
});
const access = (account, s, route, extra = {}) => accessDecision(account, s, { route, now, ...extra });
const act = (account, action, actor, revision = account.revision) =>
  applyTransition(account, action, actor, { now, expectedRevision: revision });
const code = name => err => err.code === name;
const suspensionAction = { type: ACTIONS.SUSPEND, suspensionId: 's-1',
  reasonCode: 'policy_review', internalReason: 'Synthetic staff-only note' };
const suspend = () => act(base(), suspensionAction, admin).account;
const appealAction = { type: ACTIONS.APPEAL, suspensionId: 's-1', appealId: 'a-1',
  reason: 'This is a synthetic appeal explanation.' };
const pending = () => act(suspend(), appealAction, owner).account;
const decide = decision => ({ type: ACTIONS.DECIDE, suspensionId: 's-1', appealId: 'a-1',
  decision, reasonCode: 'review_complete', internalReason: 'Synthetic review note' });

test('active owner business requires current verified session; recent step-up optional by route policy', () => {
  const a = base();
  assert.equal(access(a, session(a), ROUTES.BUSINESS).allowed, true);
  assert.equal(access(a, session(a, { assuredAt: now - 300001 }), ROUTES.SECURITY,
    { requireStepUp: true }).reason, 'step-up-required');
  assert.equal(access(a, session(a, { assuredAt: now + 1 }), ROUTES.SECURITY,
    { requireStepUp: true }).allowed, false);
  assert.equal(access(a, session(a, { accountId: 'other' }), ROUTES.BUSINESS).allowed, false);
  assert.equal(access(a, session(a, { expiresAt: now }), ROUTES.BUSINESS).allowed, false);
  assert.equal(access(a, session(a, { revoked: true }), ROUTES.BUSINESS).allowed, false);
  assert.equal(access(a, session(a), 'unknown-route').allowed, false);
});
test('suspension bumps epoch, denies stale sessions, and leaves only narrow current support routes', () => {
  const a = base(), original = session(a);
  const r = act(a, suspensionAction, admin);
  assert.equal(a.status, STATUS.ACTIVE); // immutable input
  assert.equal(r.account.status, STATUS.SUSPENDED);
  assert.equal(r.account.sessionEpoch, a.sessionEpoch + 1);
  assert.equal(r.revokeSessions, true);
  assert.equal(access(r.account, original, ROUTES.STATUS).reason, 'stale-session');
  assert.equal(access(r.account, session(r.account), ROUTES.BUSINESS).reason, 'account-suspended');
  assert.equal(access(r.account, session(r.account), ROUTES.STATUS).allowed, true);
  assert.equal(access(r.account, session(r.account), ROUTES.PRIVACY).allowed, true);
  const s = session(r.account, { kind: 'support', suspensionId: 's-1', supportRoutes: [ROUTES.APPEAL_SUBMIT] });
  assert.equal(access(r.account, s, ROUTES.APPEAL_SUBMIT).allowed, true);
  assert.equal(access(r.account, { ...s, suspensionId: 's-old' }, ROUTES.APPEAL_SUBMIT).allowed, false);
  assert.equal(access(r.account, s, ROUTES.SECURITY).reason, 'restricted-session');
  assert.equal(access(r.account, s, ROUTES.PRIVACY).reason, 'restricted-session');
});
test('forged owner/admin scopes and missing step-up cannot change state', () => {
  assert.throws(() => act(base(), suspensionAction, owner), code('FORBIDDEN'));
  assert.throws(() => act(base(), suspensionAction, { ...admin, verified: false }), code('FORBIDDEN'));
  assert.throws(() => act(base(), suspensionAction, { ...admin, scopes: [] }), code('FORBIDDEN'));
  assert.throws(() => act(base(), suspensionAction, { ...admin, stepUpVerified: false }), code('STEP_UP_REQUIRED'));
  assert.throws(() => act(suspend(), appealAction, { ...owner, id: 'other' }), code('FORBIDDEN'));
});
test('a privileged identity cannot use staff powers on its own account', () => {
  const self = { ...admin, id: owner.id };
  assert.throws(() => act(base(), suspensionAction, self), code('FORBIDDEN'));
  assert.throws(() => act(pending(), decide('approved'), self), code('FORBIDDEN'));
  assert.throws(() => act(suspend(), { type: ACTIONS.REINSTATE, suspensionId: 's-1',
    reasonCode: 'manual_release', internalReason: 'Synthetic note' }, self), code('FORBIDDEN'));
});
test('invalid route policy or inconsistent appeal data cannot grant access or leak into status', () => {
  const a = pending();
  assert.deepEqual(accessDecision(a, session(a), null), { allowed: false, reason: 'invalid-policy' });
  for (const invalid of [
    { ...a, appeal: { ...a.appeal, suspensionId: 'other' } },
    { ...base(), appeal: a.appeal },
    { ...a, appeal: { ...a.appeal, status: 'approved', decidedAt: now } },
    { ...a, appeal: { ...a.appeal, status: 'rejected', decidedAt: { privateNote: 'hidden' } } }
  ]) {
    assert.equal(access(invalid, session(invalid), ROUTES.STATUS).reason, 'account-invalid');
    assert.throws(() => ownerStatus(invalid), code('INVALID_ACCOUNT'));
    assert.throws(() => act(invalid, decide('approved'), admin), code('INVALID_ACCOUNT'));
  }
});
test('appeals bind to active suspension; a stale version or repeat is rejected', () => {
  const a = suspend();
  const r = act(a, appealAction, owner);
  assert.equal(r.account.appeal.status, 'pending');
  assert.equal(r.account.sessionEpoch, a.sessionEpoch);
  assert.throws(() => act(a, { ...appealAction, suspensionId: 'old' }, owner), code('SUSPENSION_MISMATCH'));
  assert.throws(() => act(r.account, appealAction, owner, a.revision), code('STALE_REVISION'));
  assert.throws(() => act(r.account, appealAction, owner), code('APPEAL_ALREADY_EXISTS'));
});
test('approved appeal releases exactly the current suspension and revokes old sessions', () => {
  const a = pending(), stale = session(a), r = act(a, decide('approved'), admin);
  assert.equal(r.account.status, STATUS.ACTIVE);
  assert.equal(r.account.suspension, null);
  assert.equal(r.account.appeal.status, 'approved');
  assert.equal(access(r.account, stale, ROUTES.BUSINESS).reason, 'stale-session');
  assert.equal(access(r.account, session(r.account), ROUTES.BUSINESS).allowed, true);
  assert.throws(() => act(r.account, decide('approved'), admin, a.revision), code('STALE_REVISION'));
  assert.throws(() => act(a, { ...decide('approved'), appealId: 'wrong' }, admin), code('APPEAL_NOT_PENDING'));
});
test('rejected appeal preserves suspension; separate authorized release cancels pending appeal', () => {
  const a = pending(), rejected = act(a, decide('rejected'), admin).account;
  assert.equal(rejected.status, STATUS.SUSPENDED);
  assert.equal(rejected.sessionEpoch, a.sessionEpoch);
  assert.throws(() => act(rejected, decide('approved'), admin), code('APPEAL_NOT_PENDING'));
  const released = act(a, { type: ACTIONS.REINSTATE, suspensionId: 's-1',
    reasonCode: 'manual_release', internalReason: 'Synthetic release note' }, admin).account;
  assert.equal(released.appeal.status, 'cancelled');
  assert.equal(released.status, STATUS.ACTIVE);
});
test('credential changes and terminal closure advance security epoch; closure is worker-only', () => {
  const a = base(), r = act(a, { type: ACTIONS.ROTATE, reasonCode: 'credential_change' }, owner);
  assert.equal(access(r.account, session(a), ROUTES.BUSINESS).allowed, false);
  const close = { type: ACTIONS.CLOSE, closureJobId: 'job-1', reasonCode: 'verified_closure' };
  assert.throws(() => act(r.account, close, admin), code('FORBIDDEN'));
  const c = act(r.account, close, worker).account;
  assert.equal(c.status, STATUS.CLOSED);
  assert.equal(access(c, session(c), ROUTES.STATUS).reason, 'account-closed');
  assert.throws(() => act(c, suspensionAction, admin), code('ACCOUNT_CLOSED'));
});
test('owner projection and audit/outbox omit internal reasons; events have stable unique keys', () => {
  const a = base(), one = act(a, suspensionAction, admin);
  const two = act(one.account, appealAction, owner);
  assert.equal(one.event.reasonCode, 'policy_review');
  assert.doesNotMatch(JSON.stringify(one.event), /Synthetic staff-only note|internalReason/);
  for (const value of [one.notification, ownerStatus(one.account), two.notification, ownerStatus(two.account)]) {
    const json = JSON.stringify(value);
    assert.doesNotMatch(json, /Synthetic staff-only note|synthetic appeal explanation|internalReason|reasonCode":"policy_review/);
  }
  assert.equal(one.privateRecord.note, suspensionAction.internalReason);
  assert.notEqual(one.event.eventId, two.event.eventId);
  assert.equal(one.event.eventId, one.notification.eventId);
});

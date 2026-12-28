'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const originalLoad = Module._load;
let decodedToken = { uid: 'owner-uid', email: 'owner@example.test' };
let profile = { role: 'super_admin', branchId: 'main', fullName: 'Owner' };
let verifyError = null;

const mockAuth = {
  async verifyIdToken(token, checkRevoked) {
    assert.equal(token, 'valid-token');
    assert.equal(checkRevoked, true);
    if (verifyError) throw verifyError;
    return decodedToken;
  },
};
const mockDb = {
  collection(name) {
    assert.equal(name, 'users');
    return {
      doc(uid) {
        assert.equal(uid, decodedToken.uid);
        return {
          async get() {
            return {
              exists: profile !== null,
              data: () => profile,
            };
          },
        };
      },
    };
  },
};

Module._load = function(request, parent, isMain) {
  if (request === '../config/firebase' && parent?.filename?.endsWith('/middleware/auth.js')) {
    return { auth: mockAuth, db: mockDb };
  }
  if (request === '../config/constants' && parent?.filename?.endsWith('/middleware/auth.js')) {
    return { COLLECTIONS: { USERS: 'users' } };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { authenticate, requireOwner, requireRole, scopeToOwnBranch } = require('../middleware/auth');
Module._load = originalLoad;

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function request({ authorization = 'Bearer valid-token', method = 'GET', url = '/api/test', body = {}, query = {}, params = {}, user = null } = {}) {
  return { headers: { authorization }, method, originalUrl: url, body, query, params, user };
}

function invoke(middleware, req) {
  const res = response();
  let nextCalled = false;
  return Promise.resolve(middleware(req, res, () => { nextCalled = true; })).then(() => ({ res, nextCalled }));
}

test('authenticate rejects requests without a bearer token', async () => {
  const { res, nextCalled } = await invoke(authenticate, request({ authorization: '' }));
  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test('authenticate checks revoked tokens and rejects verification failures', async () => {
  verifyError = Object.assign(new Error('revoked'), { code: 'auth/id-token-revoked' });
  const { res, nextCalled } = await invoke(authenticate, request());
  verifyError = null;
  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
  assert.equal(res.body.message, 'Invalid or expired session');
});

test('authenticate rejects missing and disabled user profiles', async () => {
  profile = null;
  let result = await invoke(authenticate, request());
  assert.equal(result.res.statusCode, 403);

  profile = { role: 'salesperson', disabled: true };
  result = await invoke(authenticate, request());
  assert.equal(result.res.statusCode, 403);
  profile = { role: 'super_admin', branchId: 'main', fullName: 'Owner' };
});

test('owner identity is based on exact configured Firebase UID, not role', async () => {
  process.env.OWNER_UID = 'owner-uid';
  decodedToken = { uid: 'owner-uid', email: 'owner@example.test' };
  profile = { role: 'salesperson', branchId: 'main' };
  let result = await invoke(authenticate, request());
  assert.equal(result.nextCalled, true);
  assert.equal(result.res.statusCode, 200);
  const ownerReq = request();
  result = await invoke(authenticate, ownerReq);
  assert.equal(ownerReq.user.isOwner, true);

  decodedToken = { uid: 'another-uid', email: 'staff@example.test' };
  const staffReq = request();
  result = await invoke(authenticate, staffReq);
  assert.equal(staffReq.user.isOwner, false);
  delete process.env.OWNER_UID;
  decodedToken = { uid: 'owner-uid', email: 'owner@example.test' };
  profile = { role: 'super_admin', branchId: 'main', fullName: 'Owner' };
});

test('requireOwner fails closed when not configured and rejects non-owner UID', async () => {
  delete process.env.OWNER_UID;
  let result = await invoke(requireOwner, request({ user: { uid: 'owner-uid' } }));
  assert.equal(result.res.statusCode, 503);

  process.env.OWNER_UID = 'owner-uid';
  result = await invoke(requireOwner, request({ user: { uid: 'staff-uid' } }));
  assert.equal(result.res.statusCode, 403);

  result = await invoke(requireOwner, request({ user: { uid: 'owner-uid' } }));
  assert.equal(result.nextCalled, true);
  delete process.env.OWNER_UID;
});

test('requireRole rejects missing and disallowed roles', async () => {
  let result = await invoke(requireRole('manager'), request());
  assert.equal(result.res.statusCode, 401);
  result = await invoke(requireRole('manager'), request({ user: { role: 'salesperson' } }));
  assert.equal(result.res.statusCode, 403);
  result = await invoke(requireRole('manager'), request({ user: { role: 'manager' } }));
  assert.equal(result.nextCalled, true);
});

test('branch scope blocks cross-branch access and forces own branch on writes', async () => {
  let req = request({ user: { uid: 'staff', role: 'salesperson', branchId: 'branch-a' }, query: { branchId: 'branch-b' } });
  let result = await invoke(scopeToOwnBranch, req);
  assert.equal(result.res.statusCode, 403);

  req = request({ method: 'POST', user: { uid: 'staff', role: 'salesperson', branchId: 'branch-a' }, body: { branchId: 'branch-b' } });
  result = await invoke(scopeToOwnBranch, req);
  assert.equal(result.res.statusCode, 403);

  req = request({ method: 'POST', user: { uid: 'staff', role: 'salesperson', branchId: 'branch-a' }, body: { productName: 'Test item' } });
  result = await invoke(scopeToOwnBranch, req);
  assert.equal(result.nextCalled, true);
  assert.equal(req.body.branchId, 'branch-a');

  req = request({ user: { uid: 'admin', role: 'super_admin', branchId: null }, query: { branchId: 'branch-b' } });
  result = await invoke(scopeToOwnBranch, req);
  assert.equal(result.nextCalled, true);
});

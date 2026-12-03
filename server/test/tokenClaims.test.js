import test from 'node:test';
import assert from 'node:assert/strict';
import { assertTokenClaims } from '../security/tokenClaims.js';

test('accepts the configured Cognito app ID and access tokens', () => {
  for (const claims of [{sub:'user',token_use:'id',aud:'app'}, {sub:'user',token_use:'access',client_id:'app'}]) {
    assert.equal(assertTokenClaims(claims, 'app'), claims);
  }
});
test('rejects another app, unknown token use and missing identity', () => {
  for (const claims of [{sub:'user',token_use:'id',aud:'other'}, {sub:'user',token_use:'access',client_id:'other'}, {sub:'user',aud:'app'}, {token_use:'id',aud:'app'}]) {
    assert.throws(() => assertTokenClaims(claims, 'app'), {statusCode:401});
  }
});
test('fails closed when app ID is absent', () => {
  assert.throws(() => assertTokenClaims({}, ''), {statusCode:500});
});

import assert from 'node:assert/strict'
import { ONBOARDING_VERSION, shouldShowGuide } from '../src/lib/onboarding.mjs'

assert.equal(ONBOARDING_VERSION, 2)
assert.equal(shouldShowGuide(), false)
assert.equal(shouldShowGuide({ authenticated: false, workspaceId: 'guest' }), false)
assert.equal(shouldShowGuide({ authenticated: true }), false)
assert.equal(shouldShowGuide({ authenticated: true, workspaceId: ' ' }), false)
assert.equal(shouldShowGuide({ authenticated: true, workspaceId: 'account-a' }), true)
assert.equal(shouldShowGuide({ authenticated: true, workspaceId: 'account-a', completedVersion: 0 }), true)
assert.equal(shouldShowGuide({ authenticated: true, workspaceId: 'account-a', completedVersion: 1 }), true)
assert.equal(shouldShowGuide({ authenticated: true, workspaceId: 'account-a', completedVersion: ONBOARDING_VERSION }), false)
assert.equal(shouldShowGuide({ authenticated: true, workspaceId: 'account-a', completedVersion: 1, dismissed: true }), false)
assert.equal(shouldShowGuide({ authenticated: true, workspaceId: 'account-b' }), true)
console.log('onboarding eligibility tests passed')

assert.equal(shouldShowGuide({authenticated:true,workspaceId:'guest'}),false);

export const ONBOARDING_VERSION = 2

export function shouldShowGuide({ authenticated, workspaceId, completedVersion, dismissed } = {}) {
  return authenticated === true && typeof workspaceId === 'string' && workspaceId.trim().length > 0 &&
    !/^(guest|local)(?:$|[:_-])/i.test(workspaceId) &&
    dismissed !== true && !(Number(completedVersion) >= ONBOARDING_VERSION)
}

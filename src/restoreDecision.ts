export type RestorePermission = 'granted' | 'prompt' | 'denied'

export type RestoreAction = 'restore' | 'ask' | 'discard'

export function resolveRestoreAction(permission: RestorePermission): RestoreAction {
  if (permission === 'granted') return 'restore'
  if (permission === 'prompt') return 'ask'
  return 'discard'
}

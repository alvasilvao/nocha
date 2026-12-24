/** Keeps text in this browser, in case. False when it can't (its storage is full): never a reason to stop. */
export function keepLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

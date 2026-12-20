const CHECK_EVERY_MS = 100;

/**
 * Waits until `isConnected()` is true.
 * Returns true once connected, or false when `timeoutMs` has passed or `shouldGiveUp()` is true.
 */
export async function waitUntilConnected(
  isConnected: () => boolean,
  timeoutMs: number,
  shouldGiveUp: () => boolean,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;

  while (!isConnected()) {
    if (shouldGiveUp() || Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
  }

  return true;
}

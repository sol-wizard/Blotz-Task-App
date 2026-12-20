const CHECK_EVERY_MS = 100;

/**
 * Waits until `isConnected()` is true.
 * Returns true once connected, or false when `timeoutMs` has passed first.
 */
export async function waitUntilConnected(
  isConnected: () => boolean,
  timeoutMs: number,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;

  while (!isConnected()) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS));
  }

  return true;
}

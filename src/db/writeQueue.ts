let tail: Promise<unknown> = Promise.resolve();

/**
 * Runs multi-statement writes one after another. They can't be real transactions (each
 * `execute` may use a different pooled connection), so two at once, such as an import and
 * a rescan, could otherwise mix their statements. Don't nest calls: that would deadlock.
 */
export function queueWrite<T>(write: () => Promise<T>): Promise<T> {
  const result = tail.then(write);
  tail = result.catch(() => undefined); // a failed write doesn't block the next one
  return result;
}

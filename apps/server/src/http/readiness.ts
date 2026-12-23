/** Bound the HTTP wait and share one outstanding SQL probe across all callers.
 * A timed-out probe stays unavailable until the actual operation finishes:
 * repeated polls must not queue unbounded extra work on an exhausted pool. */
export function readiness(selectOne: () => Promise<unknown>, timeoutMs = 2000) {
  let pending: Promise<boolean> | undefined;
  return () => {
    if (!pending) {
      const { promise, resolve } = Promise.withResolvers<boolean>();
      pending = promise;
      const timer = setTimeout(() => resolve(false), timeoutMs);
      void Promise.resolve()
        .then(selectOne)
        .then(
          () => true,
          () => false,
        )
        .then((ok) => {
          clearTimeout(timer);
          pending = undefined;
          resolve(ok);
        });
    }
    return pending;
  };
}

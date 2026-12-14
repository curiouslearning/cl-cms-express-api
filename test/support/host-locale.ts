/**
 * Spec 068: stands in for a host whose ICU locale sorts text differently. While installed, `localeCompare` returns
 * the reverse of the plain order, so any list order that still depends on it comes out reversed. `restore` puts the
 * real method back (call it in `afterEach` or a `finally`).
 */
export function reverseHostLocale(): { restore: () => void } {
  const original = Object.getOwnPropertyDescriptor(String.prototype, 'localeCompare');
  Object.defineProperty(String.prototype, 'localeCompare', {
    configurable: true,
    writable: true,
    value(this: string, other: string): number {
      return this < other ? 1 : this > other ? -1 : 0;
    },
  });
  return {
    restore: () => {
      if (original) Object.defineProperty(String.prototype, 'localeCompare', original);
    },
  };
}

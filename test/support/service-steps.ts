/** Runs `fn` and returns what it threw (or undefined), for "a <ErrorName> should be raised" steps. */
export async function captureError(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
    return undefined;
  } catch (error: unknown) {
    return error;
  }
}

export function expectErrorNamed(error: unknown, name: string): void {
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).name).toBe(name);
}

export class ExpectationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExpectationError";
  }
}

export function expect(actual: unknown) {
  const api = {
    to: {
      equal(expected: unknown) {
        if (actual !== expected) {
          throw new ExpectationError(`expected ${format(actual)} to equal ${format(expected)}`);
        }
      },
      eql(expected: unknown) {
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          throw new ExpectationError(`expected ${format(actual)} to deeply equal ${format(expected)}`);
        }
      },
      include(expected: unknown) {
        if (typeof actual === "string") {
          if (!actual.includes(String(expected))) {
            throw new ExpectationError(`expected ${format(actual)} to include ${format(expected)}`);
          }
          return;
        }
        if (Array.isArray(actual)) {
          if (!actual.includes(expected)) {
            throw new ExpectationError(`expected array to include ${format(expected)}`);
          }
          return;
        }
        throw new ExpectationError("include() supports strings and arrays");
      },
      be: {
        get ok() {
          if (!actual) throw new ExpectationError(`expected ${format(actual)} to be ok`);
          return true;
        },
        a(type: string) {
          const actualType = Array.isArray(actual) ? "array" : typeof actual;
          if (actualType !== type) {
            throw new ExpectationError(`expected ${format(actual)} to be a ${type}`);
          }
        },
      },
      have: {
        property(name: string, value?: unknown) {
          if (actual == null || typeof actual !== "object" || !(name in (actual as object))) {
            throw new ExpectationError(`expected object to have property ${name}`);
          }
          if (arguments.length > 1) {
            const got = (actual as Record<string, unknown>)[name];
            if (got !== value) {
              throw new ExpectationError(
                `expected property ${name} to equal ${format(value)}, got ${format(got)}`,
              );
            }
          }
        },
        status(code: number) {
          const status =
            typeof actual === "object" && actual && "status" in (actual as object)
              ? (actual as { status: number }).status
              : actual;
          if (status !== code) {
            throw new ExpectationError(`expected status ${format(status)} to equal ${code}`);
          }
        },
      },
    },
  };
  return api;
}

function format(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

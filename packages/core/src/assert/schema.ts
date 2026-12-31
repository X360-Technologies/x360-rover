import { Ajv } from "ajv";

const ajv = new Ajv({ allErrors: true, strict: false });

export function assertJsonSchema(data: unknown, schema: Record<string, unknown>): void {
  const validate = ajv.compile(schema);
  const ok = validate(data);
  if (!ok) {
    const details = (validate.errors || [])
      .map((e) => `${e.instancePath || "/"} ${e.message || "invalid"}`)
      .join("; ");
    throw new Error(`JSON Schema assertion failed: ${details}`);
  }
}

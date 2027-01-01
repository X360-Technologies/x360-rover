import path from "node:path";

export function secretKey(workspace: string, collection: string, environment: string, name: string): string {
  return ["x360.env", path.normalize(workspace), path.normalize(collection), environment, name].join("::");
}

import fs from "node:fs";
import path from "node:path";

export function writeFileAtomic(filePath: string, contents: string | Buffer): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, contents);
  fs.renameSync(tmp, filePath);
}

export function appendFileAtomic(filePath: string, line: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const previous = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  writeFileAtomic(filePath, previous + line);
}

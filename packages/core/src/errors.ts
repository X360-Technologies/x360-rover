export type ErrorCode =
  | "X360_YAML_INVALID"
  | "X360_SCHEMA"
  | "X360_VAR_MISSING"
  | "X360_VAR_CIRCULAR"
  | "X360_DNS"
  | "X360_CONN_REFUSED"
  | "X360_TIMEOUT"
  | "X360_TLS"
  | "X360_REDIRECT"
  | "X360_SSRF"
  | "X360_SCRIPT"
  | "X360_ASSERT"
  | "X360_LICENSE"
  | "X360_PATH"
  | "X360_CANCELLED"
  | "X360_OAUTH"
  | "X360_FILE"
  | "X360_PROXY"
  | "X360_NETWORK"
  | "X360_CONFIG";

export type FixAction =
  | "set-missing-variable"
  | "allow-insecure-tls"
  | "increase-timeout"
  | "select-environment"
  | "open-docs";

export interface ErrorHelp {
  code: ErrorCode;
  message: string;
  cause: string;
  fix: string;
  docs: string;
  actions: FixAction[];
}

const DOCS = "docs/TROUBLESHOOTING.md";

const CATALOG: Record<ErrorCode, Omit<ErrorHelp, "code" | "message">> = {
  X360_YAML_INVALID: {
    cause: "The YAML file is not valid, is too large, or uses a tag that X360 Rover does not allow.",
    fix: "Open the file, fix the syntax at the reported line, and save. Use only plain YAML mappings and lists.",
    docs: `${DOCS}#x360_yaml_invalid`,
    actions: ["open-docs"],
  },
  X360_SCHEMA: {
    cause: "The request file is missing a required field such as request.method or request.url.",
    fix: "Add the missing field. A request needs at least a method and a URL.",
    docs: `${DOCS}#x360_schema`,
    actions: ["open-docs"],
  },
  X360_VAR_MISSING: {
    cause: "A {{variable}} was used, but no environment, collection, or secret provided a value.",
    fix: "Set the variable in the selected environment, pass --env-var NAME=value, or add it to a gitignored .env file.",
    docs: `${DOCS}#x360_var_missing`,
    actions: ["set-missing-variable", "select-environment"],
  },
  X360_VAR_CIRCULAR: {
    cause: "Variables refer to each other in a loop, so the value never resolves.",
    fix: "Break the loop. A variable must not include itself, directly or through another variable.",
    docs: `${DOCS}#x360_var_circular`,
    actions: ["open-docs"],
  },
  X360_DNS: {
    cause: "The hostname could not be resolved. The URL may be misspelled, or DNS may be unavailable.",
    fix: "Check the hostname, your network, and any proxy or VPN. Then send the request again.",
    docs: `${DOCS}#x360_dns`,
    actions: ["open-docs"],
  },
  X360_CONN_REFUSED: {
    cause: "Nothing accepted the connection on that host and port.",
    fix: "Confirm the server is running and the port in the URL is correct.",
    docs: `${DOCS}#x360_conn_refused`,
    actions: ["open-docs"],
  },
  X360_TIMEOUT: {
    cause: "The server did not finish the response before the timeout.",
    fix: "Increase the timeout, check that the server is healthy, or retry the request.",
    docs: `${DOCS}#x360_timeout`,
    actions: ["increase-timeout"],
  },
  X360_TLS: {
    cause: "The TLS certificate could not be verified. It may be self-signed, expired, or issued for another host.",
    fix: "Use a trusted certificate, pass --cacert with your CA file, or allow a self-signed certificate only for this environment.",
    docs: `${DOCS}#x360_tls`,
    actions: ["allow-insecure-tls"],
  },
  X360_REDIRECT: {
    cause: "The server redirected more times than allowed, or the redirect target was invalid.",
    fix: "Raise --max-redirects, or turn redirects off and inspect the Location header.",
    docs: `${DOCS}#x360_redirect`,
    actions: ["open-docs"],
  },
  X360_SSRF: {
    cause: "The URL points at a private, loopback, or link-local address, and the SSRF guard is on.",
    fix: "Use a public URL, or disable the SSRF guard only when you intentionally call a local service.",
    docs: `${DOCS}#x360_ssrf`,
    actions: ["open-docs"],
  },
  X360_SCRIPT: {
    cause: "A pre-request or test script failed, timed out, or tried to use an API that scripts are not allowed to call.",
    fix: "Read the script error, keep the script within the documented allow-list, and avoid infinite loops.",
    docs: `${DOCS}#x360_script`,
    actions: ["open-docs"],
  },
  X360_ASSERT: {
    cause: "The response arrived, but one or more tests did not match.",
    fix: "Compare the expected value with the response in the timeline, then update the test or the request.",
    docs: `${DOCS}#x360_assert`,
    actions: ["open-docs"],
  },
  X360_LICENSE: {
    cause: "This run is in CI, and no valid commercial license key was provided.",
    fix: "Set X360_LICENSE_KEY, or use X360_LICENSE_GRACE=eval only for evaluation. Local runs never need a key.",
    docs: `${DOCS}#x360_license`,
    actions: ["open-docs"],
  },
  X360_PATH: {
    cause: "A file path tried to leave the collection or import directory.",
    fix: "Use a path inside the collection. Do not use .. to reach other folders.",
    docs: `${DOCS}#x360_path`,
    actions: ["open-docs"],
  },
  X360_CANCELLED: {
    cause: "The run was cancelled before the request finished.",
    fix: "Run the request again when you are ready.",
    docs: `${DOCS}#x360_cancelled`,
    actions: [],
  },
  X360_OAUTH: {
    cause: "The OAuth2 token request failed or did not return an access token.",
    fix: "Check the token URL, client id, client secret, and scope. Secrets should come from the environment, not the request file.",
    docs: `${DOCS}#x360_oauth`,
    actions: ["set-missing-variable"],
  },
  X360_FILE: {
    cause: "A file the request needs, such as a multipart upload, could not be read.",
    fix: "Check that the file exists inside the collection and that the path is correct.",
    docs: `${DOCS}#x360_file`,
    actions: ["open-docs"],
  },
  X360_PROXY: {
    cause: "The HTTP proxy could not be reached or rejected the connection.",
    fix: "Check --proxy, HTTP_PROXY, HTTPS_PROXY, and NO_PROXY.",
    docs: `${DOCS}#x360_proxy`,
    actions: ["open-docs"],
  },
  X360_NETWORK: {
    cause: "The request failed before a response was received.",
    fix: "Check the URL, network, proxy, and TLS settings, then try again.",
    docs: `${DOCS}#x360_network`,
    actions: ["open-docs"],
  },
  X360_CONFIG: {
    cause: "The collection, environment, or command options are incomplete or invalid.",
    fix: "Read the message, fix the named file or flag, and run again.",
    docs: `${DOCS}#x360_config`,
    actions: ["open-docs"],
  },
};

export class RoverError extends Error {
  readonly code: ErrorCode;
  readonly help: ErrorHelp;
  readonly filePath?: string;
  readonly line?: number;

  constructor(
    code: ErrorCode,
    message: string,
    options: { cause?: unknown; filePath?: string; line?: number } = {},
  ) {
    super(message);
    this.name = "RoverError";
    this.code = code;
    this.filePath = options.filePath;
    this.line = options.line;
    const catalog = CATALOG[code];
    this.help = { code, message, ...catalog };
    if (options.cause instanceof Error) this.cause = options.cause;
  }
}

export function explainError(err: unknown, fallback: ErrorCode = "X360_NETWORK"): ErrorHelp {
  if (err instanceof RoverError) return err.help;
  const message = err instanceof Error ? err.message : String(err);
  const code = classifyMessage(message, fallback);
  const catalog = CATALOG[code];
  return { code, message: plainMessage(code, message), ...catalog };
}

export function classifyMessage(message: string, fallback: ErrorCode = "X360_NETWORK"): ErrorCode {
  const text = message.toLowerCase();
  if (text.includes("circular variable")) return "X360_VAR_CIRCULAR";
  if (text.includes("missing variable")) return "X360_VAR_MISSING";
  if (text.includes("invalid yaml")) return "X360_YAML_INVALID";
  if (text.includes("schema error") || text.includes("duplicate request")) return "X360_SCHEMA";
  if (text.includes("dns lookup")) return "X360_DNS";
  if (text.includes("connection refused")) return "X360_CONN_REFUSED";
  if (text.includes("timed out") || text.includes("timeout")) return "X360_TIMEOUT";
  if (text.includes("tls error") || text.includes("certificate")) return "X360_TLS";
  if (text.includes("redirect")) return "X360_REDIRECT";
  if (text.includes("ssrf")) return "X360_SSRF";
  if (text.includes("script error") || text.includes("interrupted")) return "X360_SCRIPT";
  if (text.includes("oauth2")) return "X360_OAUTH";
  if (text.includes("path traversal") || text.includes("outside the collection")) return "X360_PATH";
  if (text.includes("cancelled") || text.includes("canceled")) return "X360_CANCELLED";
  if (text.includes("proxy")) return "X360_PROXY";
  if (text.includes("enoent") || text.includes("no such file")) return "X360_FILE";
  if (text.includes("license")) return "X360_LICENSE";
  return fallback;
}

export function formatHelp(help: ErrorHelp, location?: { filePath?: string; line?: number }): string {
  const where = location?.filePath
    ? `${location.filePath}${location.line ? `:${location.line}` : ""}`
    : "";
  return [
    `${help.code}: ${help.message}`,
    where ? `Where: ${where}` : "",
    `Cause: ${help.cause}`,
    `Fix: ${help.fix}`,
    `Docs: ${help.docs}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function plainMessage(code: ErrorCode, original: string): string {
  switch (code) {
    case "X360_DNS":
      return "X360 Rover could not find that server name.";
    case "X360_CONN_REFUSED":
      return "The server refused the connection.";
    case "X360_TIMEOUT":
      return "The request took too long and was stopped.";
    case "X360_TLS":
      return "The secure connection could not be verified.";
    case "X360_VAR_MISSING":
      return original;
    default:
      return original;
  }
}

export function errorCatalog(): ErrorHelp[] {
  return (Object.keys(CATALOG) as ErrorCode[]).map((code) => ({
    code,
    message: code,
    ...CATALOG[code],
  }));
}

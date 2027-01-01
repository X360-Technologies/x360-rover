export type HttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "HEAD"
  | "OPTIONS";

export type RequestProtocol = "http" | "websocket" | "sse" | "grpc";

export type BodyType =
  | "none"
  | "json"
  | "form"
  | "multipart"
  | "raw"
  | "graphql";

export type AuthType =
  | "none"
  | "inherit"
  | "bearer"
  | "basic"
  | "apikey"
  | "digest"
  | "oauth1"
  | "oauth2"
  | "aws"
  | "azure"
  | "azure-storage"
  | "google"
  | "hawk"
  | "edgegrid"
  | "ntlm"
  | "negotiate"
  | "jwt"
  | "asap"
  | "cookie"
  | "custom";

export interface KeyValue {
  name: string;
  value: string;
  enabled?: boolean;
  description?: string;
}

export interface MultipartField {
  name: string;
  value?: string;
  type?: "text" | "file";
  src?: string;
  enabled?: boolean;
}

export interface AuthConfig {
  type: AuthType;
  token?: string;
  username?: string;
  password?: string;
  key?: string;
  value?: string;
  in?: "header" | "query" | "cookie";
  oauth1?: {
    consumerKey: string;
    consumerSecret: string;
    token?: string;
    tokenSecret?: string;
    signatureMethod?: "HMAC-SHA1" | "HMAC-SHA256" | "RSA-SHA1" | "RSA-SHA256" | "PLAINTEXT";
    privateKey?: string;
    realm?: string;
    bodyHash?: boolean;
  };
  oauth2?: {
    grantType?:
      | "client_credentials"
      | "password"
      | "authorization_code"
      | "refresh_token"
      | "implicit"
      | "device_code"
      | "jwt_bearer"
      | "token_exchange";
    accessTokenUrl: string;
    authorizationUrl?: string;
    deviceAuthorizationUrl?: string;
    discoveryUrl?: string;
    clientId: string;
    clientSecret: string;
    username?: string;
    password?: string;
    code?: string;
    codeVerifier?: string;
    codeChallengeMethod?: "S256" | "plain";
    redirectUri?: string;
    refreshToken?: string;
    scope?: string;
    audience?: string;
    resource?: string;
    clientAuthentication?: "body" | "header" | "private_key_jwt" | "client_secret_jwt" | "mtls";
    privateKey?: string;
    assertion?: string;
    subjectToken?: string;
    subjectTokenType?: string;
    actorToken?: string;
    extraParams?: Record<string, string>;
    cacheKey?: string;
  };
  aws?: {
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken?: string;
    region: string;
    service: string;
    unsignedPayload?: boolean;
  };
  azure?: {
    mode?: "client_credentials" | "authorization_code" | "device_code" | "managed_identity" | "azure_cli";
    tenantId?: string;
    clientId?: string;
    clientSecret?: string;
    scope?: string;
    code?: string;
    redirectUri?: string;
  };
  azureStorage?: {
    account: string;
    accountKey?: string;
    sas?: string;
  };
  google?: {
    mode?: "service_account" | "access_token" | "gcloud";
    clientEmail?: string;
    privateKey?: string;
    tokenUri?: string;
    scope?: string;
    accessToken?: string;
  };
  hawk?: {
    id: string;
    key: string;
    algorithm?: "sha256" | "sha1";
  };
  edgegrid?: {
    clientToken: string;
    clientSecret: string;
    accessToken: string;
  };
  ntlm?: {
    username: string;
    password: string;
    domain?: string;
    workstation?: string;
  };
  negotiate?: {
    token?: string;
    service?: string;
  };
  jwt?: {
    algorithm?: string;
    secret?: string;
    privateKey?: string;
    claims?: Record<string, unknown>;
    headerName?: string;
    in?: "header" | "query";
    prefix?: string;
    expiresInSec?: number;
  };
  asap?: {
    issuer: string;
    audience: string;
    keyId: string;
    privateKey: string;
    subject?: string;
    expiresInSec?: number;
  };
  cookie?: {
    cookie: string;
  };
  custom?: {
    headers?: Record<string, string>;
    query?: Record<string, string>;
  };
}

export interface BodyConfig {
  type: BodyType;
  json?: string;
  raw?: string;
  rawContentType?: string;
  form?: KeyValue[];
  multipart?: MultipartField[];
  graphql?: {
    query: string;
    variables?: string;
  };
}

export interface RequestConfig {
  protocol?: RequestProtocol;
  method: HttpMethod;
  url: string;
  websocket?: {
    messages?: string[];
    waitMs?: number;
  };
  sse?: {
    maxEvents?: number;
    waitMs?: number;
  };
  grpc?: {
    protoPath?: string;
    service: string;
    method: string;
    message?: string;
    messages?: string[];
    streaming?: "unary" | "server" | "client" | "bidi";
    useReflection?: boolean;
  };
  params?: KeyValue[];
  headers?: KeyValue[];
  auth?: AuthConfig;
  tls?: TlsOptions;
  body?: BodyConfig;
  timeoutMs?: number;
}

export interface ExtractRule {
  name: string;
  from: "body" | "header" | "status";
  path?: string;
  header?: string;
}

export interface TestCase {
  name: string;
  expression?: string;
  script?: string;
  schema?: Record<string, unknown>;
  snapshot?: boolean;
}

export interface ScriptBlock {
  pre?: string;
  post?: string;
}

export interface RequestFile {
  kind: "request";
  name: string;
  seq?: number;
  tags?: string[];
  enabled?: boolean;
  variables?: Record<string, string>;
  request: RequestConfig;
  scripts?: ScriptBlock;
  tests?: TestCase[];
  extract?: ExtractRule[];
  docs?: string;
}

export interface FolderFile {
  kind: "folder";
  name: string;
  seq?: number;
  auth?: AuthConfig;
  headers?: KeyValue[];
  variables?: Record<string, string>;
  scripts?: ScriptBlock;
  docs?: string;
}

export interface CollectionFile {
  kind: "collection";
  name: string;
  version: 1;
  baseUrl?: string;
  auth?: AuthConfig;
  headers?: KeyValue[];
  variables?: Record<string, string>;
  scripts?: ScriptBlock;
  docs?: string;
}

export interface EnvironmentVariable {
  name: string;
  value?: string;
  secret?: boolean;
  description?: string;
  enabled?: boolean;
}

export interface EnvironmentFile {
  kind: "environment";
  name: string;
  variables?: Record<string, string>;
  /** Names of secret variables. Values must come from the OS environment or a gitignored .env file. */
  secrets?: string[];
  /** Rich variable rows used by the environment editor. Secret values are never stored here. */
  entries?: EnvironmentVariable[];
}

export interface GlobalsFile {
  kind: "globals";
  variables?: Record<string, string>;
  secrets?: string[];
  entries?: EnvironmentVariable[];
}

export interface LoadedRequest {
  filePath: string;
  relativePath: string;
  folderPath: string;
  line?: number;
  data: RequestFile;
}

export interface LoadedFolder {
  dirPath: string;
  relativePath: string;
  data: FolderFile;
}

export interface LoadedCollection {
  rootDir: string;
  collection: CollectionFile;
  folders: LoadedFolder[];
  requests: LoadedRequest[];
  environments: EnvironmentFile[];
}

export interface TimingBreakdown {
  dnsMs?: number;
  connectMs?: number;
  tlsMs?: number;
  ttfbMs?: number;
  downloadMs?: number;
  totalMs: number;
}

export interface RedirectHop {
  url: string;
  status: number;
  location?: string;
}

export interface TlsInfo {
  protocol?: string;
  authorized: boolean;
  servername?: string;
}

export interface VariableSource {
  name: string;
  scope: "runtime" | "request" | "folder" | "environment" | "collection" | "global" | "secret" | "process" | "iteration" | "missing";
}

export interface RequestTimeline {
  resolvedUrl: string;
  requestHeaders: Record<string, string>;
  redirects: RedirectHop[];
  tls?: TlsInfo;
  timings: TimingBreakdown;
  retries: number;
  variables: VariableSource[];
}

export interface GrpcResponseStatus {
  /** Numeric gRPC status. `0` is OK. */
  code: number;
  /** Status name, such as `OK`, `NOT_FOUND`, or `UNAUTHENTICATED`. */
  status: string;
  statusText: string;
  message: string;
  details: string;
  trailers: Record<string, string>;
}

export interface HttpResponseData {
  status: number;
  statusText: string;
  /** Present on gRPC responses. HTTP `status` stays `200` when the call succeeds. */
  grpc?: GrpcResponseStatus;
  headers: Record<string, string>;
  bodyText: string;
  bodyJson?: unknown;
  bodyBase64?: string;
  binary?: boolean;
  timeMs: number;
  sizeBytes: number;
  httpVersion?: string;
  redirected?: boolean;
  url?: string;
  timeline?: Omit<RequestTimeline, "retries" | "variables">;
}

export interface AssertionResult {
  name: string;
  passed: boolean;
  error?: string;
}

export interface RequestRunResult {
  name: string;
  relativePath: string;
  method: string;
  url: string;
  status?: number;
  timeMs: number;
  passed: boolean;
  skipped?: boolean;
  error?: string;
  assertions: AssertionResult[];
  extracts: Record<string, string>;
  /** Set when a script calls pm.execution.setNextRequest or bru.setNextRequest. */
  nextRequest?: string;
  /** Number of poll or retry-until attempts for this step. */
  pollAttempts?: number;
  requestHeaders?: Record<string, string>;
  response?: HttpResponseData;
  logs: string[];
  filePath?: string;
  line?: number;
  help?: {
    code: string;
    message: string;
    cause: string;
    fix: string;
    docs: string;
    actions: string[];
  };
  timeline?: RequestTimeline;
}

export interface RunSummary {
  collection: string;
  environment?: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  results: RequestRunResult[];
}

export interface TlsOptions {
  insecure?: boolean;
  caFile?: string;
  certFile?: string;
  keyFile?: string;
  pfxFile?: string;
  /** Passphrase for a PFX/P12 file. Resolve it from the environment or SecretStorage. Never store it in YAML. */
  passphrase?: string;
  /** Per-host client certificates. The request host selects the entry. */
  hosts?: Record<string, Omit<TlsOptions, "hosts" | "insecure" | "caFile">>;
}

export interface HttpClientOptions {
  timeoutMs?: number;
  followRedirects?: boolean;
  maxRedirects?: number;
  cookies?: boolean;
  http2?: boolean;
  tls?: TlsOptions;
  proxyUrl?: string;
  noProxy?: string;
  ssrfGuard?: boolean;
  allowPrivateNetwork?: boolean;
  signal?: AbortSignal;
}

export interface RunOptions {
  collectionDir: string;
  envName?: string;
  /** When true, do not load an environment file. */
  noEnvironment?: boolean;
  envVars?: Record<string, string>;
  /** Secret values supplied by the editor secret store. Never written to YAML. */
  secretValues?: Record<string, string>;
  requestFilter?: string;
  /** Run one request file, including a temporary inline workflow request. */
  requestPath?: string;
  folderFilter?: string;
  tags?: string[];
  bail?: boolean;
  retry?: number;
  timeoutMs?: number;
  delayMs?: number;
  parallel?: number;
  dotenvPath?: string;
  reporterNames?: string[];
  outDir?: string;
  cwd?: string;
  iterationDataPath?: string;
  updateSnapshots?: boolean;
  strictVars?: boolean;
  http?: HttpClientOptions;
  history?: boolean;
  historyLimit?: number;
  signal?: AbortSignal;
  scriptsEnabled?: boolean;
  contractPath?: string;
  redactionRules?: Array<{ name: string; pattern: string; flags?: string }>;
}

export interface SecretStore {
  values: Record<string, string>;
  names: Set<string>;
}

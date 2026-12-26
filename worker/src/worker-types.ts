export interface KvNamespaceLike {
  get<T = unknown>(key: string, type?: "text" | "json"): Promise<T | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string }): Promise<{ keys: Array<{ name: string }> }>;
}

export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1StatementLike;
  batch(statements: D1StatementLike[]): Promise<Array<{ meta?: { changes?: number } }>>;
}

export interface R2ObjectLike {
  readonly httpEtag?: string;
  readonly etag?: string;
  readonly size?: number;
  /** `null` only for a HEAD-style response; a real `get()` result always has a body. */
  readonly body: ReadableStream<Uint8Array> | null;
  arrayBuffer(): Promise<ArrayBuffer>;
  writeHttpMetadata(headers: Headers): void;
}

export interface R2ListedObjectLike {
  readonly key: string;
  readonly size: number;
  readonly uploaded: Date;
  readonly httpEtag?: string;
  readonly etag?: string;
}

export interface R2ListResultLike {
  readonly objects: R2ListedObjectLike[];
  readonly truncated: boolean;
  readonly cursor?: string;
}

export interface R2BucketLike {
  /**
   * Every caller in this codebase writes to a freshly generated key
   * (`crypto.randomUUID()` — see `agent-avatar-store.ts`), so this is always
   * an insert in practice. Nothing here enforces overwrite-refusal at the
   * storage layer; uniqueness comes from the caller never reusing a key.
   */
  put(
    key: string,
    value: ArrayBuffer | Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<{ httpEtag?: string; etag?: string } | null>;
  get(key: string): Promise<R2ObjectLike | null>;
  delete(key: string): Promise<void>;
  /** Used only by the orphan inventory/cleanup pass (`agent-avatar-cleanup.ts`) — never on the request-serving path. */
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<R2ListResultLike>;
}

export interface WorkerEnv {
  KNOWLEDGE_ENABLED?: string;
  /** "all" opens each owner's private store, never another owner's data. */
  KNOWLEDGE_AUDIENCE?: string;
  KNOWLEDGE_OWNER_UID?: string;
  /** All external knowledge operations stay disabled until a separately approved bounded campaign. */
  KNOWLEDGE_EXTERNAL_APPROVED?: string;
  KNOWLEDGE_EMBEDDING_MODEL?: string;
  KNOWLEDGE_EMBEDDING_DIMENSIONS?: string;
  KNOWLEDGE_BUDGET_ID?: string;
  KNOWLEDGE_MAX_EMBEDDING_REQUESTS?: string;
  KNOWLEDGE_AI?: { run(model: string, input: { text: string[] }): Promise<unknown> };
  KNOWLEDGE_VECTOR?: {
    upsert(vectors: { id: string; values: number[]; namespace: string; metadata: { knowledgeId: string; revision: number } }[]): Promise<unknown>;
    deleteByIds(ids: string[]): Promise<unknown>;
    getByIds(ids: string[]): Promise<{ id: string }[]>;
    query(vector: number[], options: { topK: number; namespace: string; returnMetadata: "all" }): Promise<{ matches: { id: string; metadata?: { knowledgeId?: string; revision?: number } }[] }>;
  };
  KNOWLEDGE_QUEUE?: { send(body: { uid: string; knowledgeId: string; revision: number }): Promise<unknown> };
  ANALYTICS_ENABLED?: string;
  ANALYTICS_CONFIG?: string;
  ANALYTICS_DATA_POLICY_APPROVED?: string;
  ANALYTICS_TOKEN_KEY?: string;
  ANALYTICS_ADMIN_TOKEN?: string;
  /** Isolated-test clock/origin switches; not emitted by release configuration. */
  ANALYTICS_NOW?: string;
  ANALYTICS_ALLOW_LOCAL?: string;
  /** Billing rollout is opt-in; credentials and product approval are separate gates. */
  BILLING_ENABLED?: string;
  BILLING_MODE?: string;
  BILLING_CONFIG?: string;
  BILLING_NOW?: string;
  BILLING_ADMIN_TOKEN?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  JEV_ENABLED?: string;
  JEV_MODEL?: string;
  TYPESAFE_API_KEY?: string;
  JEV_INPUT_USD_PER_MILLION?: string;
  JEV_OUTPUT_USD_PER_MILLION?: string;
  JEV_DATA_POLICY_APPROVED?: string;
  JEV_EVALUATION_BUDGET_USD?: string;
  JEV_BUDGET_SCOPE?: string;
  JEV_COMMERCIAL_CONFIG?: string;
  QUESTFORGE_KV?: KvNamespaceLike;
  QUESTFORGE_DB?: D1DatabaseLike;
  /** Private Agent and profile avatar image bytes. Namespace prefixes and D1 metadata keep ownership separate. */
  AGENT_AVATARS?: R2BucketLike;
  IMAGES?: {
    info(stream: ReadableStream<Uint8Array>): Promise<{ width: number; height: number; format: string }>;
    input(stream: ReadableStream<Uint8Array>): {
      transform(options: { width: number; height: number; fit: "scale-down" }): {
        output(options: { format: "image/webp"; quality: number; anim: boolean }): Promise<{ response(): Response }>;
      };
    };
  };
  APPWRITE_ENDPOINT?: string;
  APPWRITE_PROJECT_ID?: string;
  APPWRITE_DATABASE_ID?: string;
  APPWRITE_STATE_TABLE_ID?: string;
  APPWRITE_LEGACY_TABLE_ID?: string;
  APPWRITE_API_KEY?: string;
  APPWRITE_REVISION_BATCH?: string;
  APPWRITE_PREPARED_TRANSACTIONS?: string;
  PUBLIC_BASE_URL?: string;
  /** Public portal-issued domain verification challenge; unset disables the route. */
  OPENAI_APPS_CHALLENGE_TOKEN?: string;
  /** Provider OAuth callback origin; falls back to PUBLIC_BASE_URL for compatibility. */
  PROVIDER_OAUTH_BASE_URL?: string;
  /** Comma/space separated exact origins allowed to identify the MCP server. */
  MCP_ALLOWED_ORIGINS?: string;
  WEB_APP_URL?: string;
  WEB_API_ENABLED?: string;
  ALLOWED_ORIGINS?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  NOTION_AUTH_URL?: string;
  NOTION_CLIENT_ID?: string;
  NOTION_CLIENT_SECRET?: string;
  INTEGRATION_TOKEN_KEY?: string;
  DEV_BEARER_TOKEN?: string;
  DEV_USER_ID?: string;
  AGENT_NOW?: string;
  SOCIAL_NOW?: string;
  /** Opt-in switch for the scheduled orphan avatar cleanup (agent-avatar-cleanup.ts): unset or anything other than exactly "true" stays report-only. */
  AGENT_AVATAR_CLEANUP_EXECUTE?: string;
}

export type WorkerError = Error & {
  status?: number;
  code?: string;
  details?: unknown;
};

export type JsonRecord = Record<string, unknown>;

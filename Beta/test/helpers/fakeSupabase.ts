/**
 * In-memory Supabase admin-client double used by the public routine contract
 * tests. It implements only the query surface that `publicRoutineStorage.ts`
 * uses, but it implements it with real filtering, ordering, uniqueness and the
 * activation/revocation semantics of migrations 0022 and 0023 instead of canned
 * responses.
 */
import { randomUUID } from "node:crypto";

export type FakeRow = Record<string, unknown>;
export type FakeError = { message: string; code?: string };
export type FakeResult<T = unknown> = { data: T | null; error: FakeError | null };

export const PUBLIC_ROUTINE_PDF_BUCKET = "public-routine-pdfs";

type TableName =
  | "routines"
  | "profiles"
  | "routine_exercises"
  | "routine_exercise_sets"
  | "public_routine_publications"
  | "public_routine_versions";

type Filter =
  | { kind: "eq"; column: string; value: unknown }
  | { kind: "in"; column: string; values: unknown[] }
  | { kind: "is"; column: string; value: null };

type Operation = "select" | "insert" | "update" | "delete";

export interface FakeSupabaseSeed {
  routines?: FakeRow[];
  profiles?: FakeRow[];
  routineExercises?: FakeRow[];
  routineExerciseSets?: FakeRow[];
  publications?: FakeRow[];
  versions?: FakeRow[];
  files?: Record<string, Buffer>;
}

export interface ReadRecord {
  table: TableName;
  columns: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function createPublicToken(): string {
  return randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "").slice(0, 16);
}

function matches(row: FakeRow, filters: Filter[]): boolean {
  return filters.every((filter) => {
    if (filter.kind === "eq") return row[filter.column] === filter.value;
    if (filter.kind === "in") return filter.values.includes(row[filter.column]);
    return (row[filter.column] ?? null) === filter.value;
  });
}

class FakeQuery implements PromiseLike<FakeResult> {
  private operation: Operation = "select";
  private columns: string | null = null;
  private payload: FakeRow | null = null;
  private filters: Filter[] = [];
  private orders: Array<{ column: string; ascending: boolean }> = [];
  private rowLimit: number | null = null;

  constructor(
    private readonly db: FakeSupabase,
    private readonly table: TableName,
  ) {}

  select(columns: string): this {
    this.columns = columns;
    return this;
  }

  insert(payload: FakeRow): this {
    this.operation = "insert";
    this.payload = payload;
    return this;
  }

  update(payload: FakeRow): this {
    this.operation = "update";
    this.payload = payload;
    return this;
  }

  delete(): this {
    this.operation = "delete";
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ kind: "eq", column, value });
    return this;
  }

  in(column: string, values: unknown[]): this {
    this.filters.push({ kind: "in", column, values });
    return this;
  }

  is(column: string, value: null): this {
    this.filters.push({ kind: "is", column, value });
    return this;
  }

  order(column: string, options: { ascending?: boolean } = {}): this {
    this.orders.push({ column, ascending: options.ascending ?? true });
    return this;
  }

  limit(count: number): this {
    this.rowLimit = count;
    return this;
  }

  single(): Promise<FakeResult> {
    return this.execute("single");
  }

  maybeSingle(): Promise<FakeResult> {
    return this.execute("maybe");
  }

  then<TResult1 = FakeResult, TResult2 = never>(
    onfulfilled?: ((value: FakeResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute("list").then(onfulfilled, onrejected);
  }

  private async execute(mode: "list" | "single" | "maybe"): Promise<FakeResult> {
    if (this.columns) this.db.recordRead(this.table, this.columns);

    if (this.operation === "insert") return this.db.insertRow(this.table, this.payload ?? {}, mode);
    if (this.operation === "update") return this.db.updateRows(this.table, this.payload ?? {}, this.filters, mode);
    if (this.operation === "delete") return this.db.deleteRows(this.table, this.filters);

    const rows = this.db
      .rowsOf(this.table)
      .filter((row) => matches(row, this.filters));

    this.db.applyOrder(rows, this.orders);
    const limited = this.rowLimit === null ? rows : rows.slice(0, this.rowLimit);

    if (mode === "single") {
      if (limited.length !== 1) {
        return {
          data: null,
          error: {
            code: "PGRST116",
            message: `JSON object requested, multiple (or no) rows returned (${this.table}: ${limited.length} rows)`,
          },
        };
      }
      return { data: limited[0], error: null };
    }

    if (mode === "maybe") {
      if (limited.length > 1) {
        return {
          data: null,
          error: { code: "PGRST116", message: `Multiple rows returned for ${this.table}` },
        };
      }
      return { data: limited[0] ?? null, error: null };
    }

    return { data: limited, error: null };
  }
}

class FakeStorageBucket {
  constructor(private readonly db: FakeSupabase) {}

  async upload(
    storagePath: string,
    bytes: Buffer,
    options: { contentType?: string; upsert?: boolean } = {},
  ): Promise<FakeResult<{ path: string }>> {
    this.db.recordStorageWrite("upload", storagePath);
    if (this.db.failUpload) {
      return { data: null, error: { message: "Failed to upload object" } };
    }
    if (this.db.files.has(storagePath) && !options.upsert) {
      return { data: null, error: { message: "The resource already exists" } };
    }
    this.db.files.set(storagePath, Buffer.from(bytes));
    return { data: { path: storagePath }, error: null };
  }

  async download(storagePath: string): Promise<FakeResult<{ arrayBuffer: () => Promise<ArrayBuffer> }>> {
    this.db.recordStorageWrite("download", storagePath);
    const bytes = this.db.files.get(storagePath);
    if (!bytes) return { data: null, error: { message: "Object not found" } };

    return {
      data: {
        arrayBuffer: async () =>
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
      },
      error: null,
    };
  }

  async remove(storagePaths: string[]): Promise<FakeResult<FakeRow[]>> {
    for (const storagePath of storagePaths) {
      this.db.recordStorageWrite("remove", storagePath);
      this.db.files.delete(storagePath);
    }
    return { data: [], error: null };
  }
}

export class FakeSupabase {
  readonly tables: Record<TableName, FakeRow[]>;
  readonly files = new Map<string, Buffer>();
  readonly reads: ReadRecord[] = [];
  readonly rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  readonly storageCalls: Array<{ operation: string; path: string }> = [];
  failUpload = false;
  rpcFailures: Record<string, string> = {};

  private readonly bucket = new FakeStorageBucket(this);

  constructor(seed: FakeSupabaseSeed = {}) {
    this.tables = {
      routines: [...(seed.routines ?? [])],
      profiles: [...(seed.profiles ?? [])],
      routine_exercises: [...(seed.routineExercises ?? [])],
      routine_exercise_sets: [...(seed.routineExerciseSets ?? [])],
      public_routine_publications: [...(seed.publications ?? [])],
      public_routine_versions: [...(seed.versions ?? [])],
    };
    for (const [storagePath, bytes] of Object.entries(seed.files ?? {})) {
      this.files.set(storagePath, Buffer.from(bytes));
    }
  }

  get publications(): FakeRow[] {
    return this.tables.public_routine_publications;
  }

  get versions(): FakeRow[] {
    return this.tables.public_routine_versions;
  }

  /** Shape-compatible with `SupabaseClient` for the surface the code under test uses. */
  get client() {
    return {
      from: (table: TableName) => new FakeQuery(this, table),
      storage: {
        from: (bucketId: string) => {
          if (bucketId !== PUBLIC_ROUTINE_PDF_BUCKET) throw new Error(`Unexpected bucket: ${bucketId}`);
          return this.bucket;
        },
      },
      rpc: (name: string, args: Record<string, unknown>) => this.rpc(name, args),
    };
  }

  rowsOf(table: TableName): FakeRow[] {
    return this.tables[table];
  }

  recordRead(table: TableName, columns: string): void {
    this.reads.push({ table, columns });
  }

  recordStorageWrite(operation: string, storagePath: string): void {
    this.storageCalls.push({ operation, path: storagePath });
  }

  applyOrder(rows: FakeRow[], orders: Array<{ column: string; ascending: boolean }>): void {
    if (orders.length === 0) return;
    rows.sort((left, right) => {
      for (const { column, ascending } of orders) {
        const a = left[column];
        const b = right[column];
        if (a === b) continue;
        if (a === null || a === undefined) return ascending ? 1 : -1;
        if (b === null || b === undefined) return ascending ? -1 : 1;
        if (typeof a === "number" && typeof b === "number") {
          const delta = a - b;
          return ascending ? delta : -delta;
        }
        const delta = String(a) < String(b) ? -1 : 1;
        return ascending ? delta : -delta;
      }
      return 0;
    });
  }

  insertRow(table: TableName, payload: FakeRow, mode: "list" | "single" | "maybe"): FakeResult {
    const rows = this.rowsOf(table);
    const row: FakeRow = { ...payload, id: payload.id ?? randomUUID() };

    if (table === "public_routine_publications") {
      row.public_token = row.public_token ?? createPublicToken();
      row.active_version_id = row.active_version_id ?? null;
      row.created_at = row.created_at ?? nowIso();
      row.updated_at = row.updated_at ?? nowIso();
    }

    if (table === "public_routine_versions") {
      row.status = row.status ?? "active";
      row.published_at = row.published_at ?? nowIso();
      row.superseded_at = row.superseded_at ?? null;
      row.created_at = row.created_at ?? nowIso();
    }

    const conflict = this.findUniqueConflict(table, row);
    if (conflict) {
      return { data: null, error: { code: "23505", message: `duplicate key value violates unique constraint "${conflict}"` } };
    }

    rows.push(row);
    if (mode === "list") return { data: null, error: null };
    return { data: row, error: null };
  }

  updateRows(table: TableName, payload: FakeRow, filters: Filter[], mode: "list" | "single" | "maybe"): FakeResult {
    const rows = this.rowsOf(table).filter((row) => matches(row, filters));
    for (const row of rows) Object.assign(row, payload);

    if (mode === "list") return { data: rows, error: null };
    if (mode === "single") {
      if (rows.length !== 1) {
        return { data: null, error: { code: "PGRST116", message: `Expected a single updated row for ${table}, got ${rows.length}` } };
      }
      return { data: rows[0], error: null };
    }
    if (mode === "maybe") {
      if (rows.length > 1) {
        return { data: null, error: { code: "PGRST116", message: `Multiple updated rows for ${table}` } };
      }
      return { data: rows[0] ?? null, error: null };
    }
    return { data: rows, error: null };
  }

  deleteRows(table: TableName, filters: Filter[]): FakeResult {
    const rows = this.rowsOf(table);
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      if (matches(rows[index], filters)) rows.splice(index, 1);
    }
    return { data: null, error: null };
  }

  private findUniqueConflict(table: TableName, row: FakeRow): string | null {
    const others = this.rowsOf(table).filter((candidate) => candidate.id !== row.id);

    if (table === "public_routine_publications") {
      if (others.some((candidate) => candidate.routine_id === row.routine_id)) {
        return "public_routine_publications_routine_id_key";
      }
      if (others.some((candidate) => candidate.public_token === row.public_token)) {
        return "public_routine_publications_public_token_key";
      }
    }

    if (table === "public_routine_versions") {
      if (others.some((candidate) => candidate.storage_path === row.storage_path)) {
        return "public_routine_versions_storage_path_key";
      }
      if (
        others.some(
          (candidate) =>
            candidate.publication_id === row.publication_id &&
            candidate.version_number === row.version_number,
        )
      ) {
        return "public_routine_versions_publication_id_version_number_key";
      }
      if (row.status === "active" && others.some((candidate) => candidate.publication_id === row.publication_id && candidate.status === "active")) {
        return "idx_public_routine_versions_active";
      }
    }

    return null;
  }

  private async rpc(name: string, args: Record<string, unknown>): Promise<FakeResult> {
    this.rpcCalls.push({ name, args });
    const injected = this.rpcFailures[name];
    if (injected) return { data: null, error: { message: injected } };

    if (name === "activate_public_routine_version") return this.activateVersion(args);
    if (name === "revoke_public_routine_version") return this.revokeVersion(args);
    return { data: null, error: { message: `Unknown RPC: ${name}` } };
  }

  /** Mirrors migration 0022. */
  private activateVersion(args: Record<string, unknown>): FakeResult {
    const publicationId = args.p_publication_id;
    const versionId = args.p_version_id;
    const trainerId = args.p_trainer_id;

    const publication = this.publications.find((row) => row.id === publicationId);
    const routine = publication
      ? this.tables.routines.find((row) => row.id === publication.routine_id)
      : undefined;

    if (!publication || !routine || publication.trainer_id !== trainerId || routine.trainer_id !== publication.trainer_id) {
      return { data: null, error: { message: "publication ownership validation failed" } };
    }

    const pending = this.versions.find(
      (row) =>
        row.id === versionId &&
        row.publication_id === publicationId &&
        row.status === "superseded",
    );
    if (!pending) {
      return {
        data: null,
        error: { message: "version does not belong to publication or is not pending activation" },
      };
    }

    for (const row of this.versions) {
      if (row.publication_id === publicationId && row.status === "active") {
        row.status = "superseded";
        row.superseded_at = nowIso();
      }
    }
    pending.status = "active";
    pending.superseded_at = null;
    publication.active_version_id = versionId;
    publication.updated_at = nowIso();
    return { data: null, error: null };
  }

  /** Mirrors migration 0023. */
  private revokeVersion(args: Record<string, unknown>): FakeResult {
    const publicationId = args.p_publication_id;
    const trainerId = args.p_trainer_id;

    const publication = this.publications.find((row) => row.id === publicationId);
    const routine = publication
      ? this.tables.routines.find((row) => row.id === publication.routine_id)
      : undefined;

    if (!publication || !routine || publication.trainer_id !== trainerId || routine.trainer_id !== publication.trainer_id) {
      return { data: null, error: { message: "publication ownership validation failed" } };
    }

    for (const row of this.versions) {
      if (row.publication_id === publicationId && row.status === "active") {
        row.status = "revoked";
        row.superseded_at = nowIso();
      }
    }
    publication.active_version_id = null;
    publication.updated_at = nowIso();
    return { data: null, error: null };
  }
}

export function createFakeSupabase(seed: FakeSupabaseSeed = {}): FakeSupabase {
  return new FakeSupabase(seed);
}

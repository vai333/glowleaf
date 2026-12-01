import pg from "pg";
import { cfg } from "./config.ts";

type G = typeof globalThis & { __glowPool?: pg.Pool };
const g = globalThis as G;

export function pool(): pg.Pool {
  if (!g.__glowPool) {
    const url = cfg().databaseUrl;
    if (!url) throw new Error("DATABASE_URL is not set");
    g.__glowPool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000 });
    g.__glowPool.on("error", () => {});
  }
  return g.__glowPool;
}

export type Q = { query: pg.Pool["query"] };

export async function query<T extends pg.QueryResultRow = any>(text: string, params?: unknown[]) {
  return pool().query<T>(text, params as any[]);
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    try {
      await c.query("ROLLBACK");
    } catch {}
    throw e;
  } finally {
    c.release();
  }
}

export async function kvSet(key: string, value: string) {
  await query(
    `INSERT INTO kv(key,value,updated_at) VALUES ($1,$2,now())
     ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=now()`,
    [key, value],
  );
}
export async function kvGet(key: string): Promise<string | null> {
  const r = await query<{ value: string }>(`SELECT value FROM kv WHERE key=$1`, [key]);
  return r.rows[0]?.value ?? null;
}

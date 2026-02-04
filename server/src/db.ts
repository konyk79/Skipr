import sqlite3 from "sqlite3";

// Thin Promise-based wrapper around the callback-style `sqlite3` API.
// Goal: provide simple async/await helpers for opening the DB and executing SQL.

export type SqliteDb = sqlite3.Database;

export async function openDb(dbPath: string): Promise<SqliteDb> {
  // Open/create the SQLite database file at `dbPath`.
  const db = await new Promise<sqlite3.Database>((resolve, reject) => {
    const instance = new sqlite3.Database(dbPath, (err) => {
      if (err) reject(err);
      else resolve(instance);
    });
  });

  // WAL (Write-Ahead Logging) improves durability and read/write concurrency.
  await exec(db, "PRAGMA journal_mode=WAL;");
  // Enable foreign key constraints (may be disabled by default in SQLite).
  await exec(db, "PRAGMA foreign_keys=ON;");

  return db;
}

export function exec(db: SqliteDb, sql: string): Promise<void> {
  // Execute one or more SQL statements without parameters (sqlite3.Database#exec).
  return new Promise<void>((resolve, reject) => {
    db.exec(sql, (err) => (err ? reject(err) : resolve()));
  });
}

export function run(db: SqliteDb, sql: string, params: unknown[] = []): Promise<void> {
  // Execute a parameterized SQL statement without returning rows (INSERT/UPDATE/DELETE, etc.).
  return new Promise<void>((resolve, reject) => {
    db.run(sql, params as any, (err) => (err ? reject(err) : resolve()));
  });
}

export function get<T>(db: SqliteDb, sql: string, params: unknown[] = []): Promise<T | undefined> {
  // Execute a SELECT and return a single row (or undefined if nothing found).
  return new Promise<T | undefined>((resolve, reject) => {
    db.get(sql, params as any, (err, row) => (err ? reject(err) : resolve(row as T | undefined)));
  });
}

// Transaction queue per sqlite3.Database (prevents nested/parallel BEGIN).
const txLocks = new WeakMap<SqliteDb, Promise<unknown>>();

export function transaction<T>(db: SqliteDb, fn: () => Promise<T>): Promise<T> {
  // Minimal transaction wrapper to atomically "claim" a PENDING command.
  // IMPORTANT: sqlite3.Database is a single connection; parallel BEGIN will throw:
  // "cannot start a transaction within a transaction".
  // Solution: serialize transactions via a JS queue (mutex) per `db`.

  const prev = txLocks.get(db) ?? Promise.resolve();

  const next = prev.then(async () => {
    await exec(db, "BEGIN IMMEDIATE;");
    try {
      const result = await fn();
      await exec(db, "COMMIT;");
      return result;
    } catch (err) {
      try {
        await exec(db, "ROLLBACK;");
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  });

  // Keep the queue alive even if a transaction fails.
  txLocks.set(
    db,
    next.then(
      () => undefined,
      () => undefined,
    ),
  );

  return next;
}


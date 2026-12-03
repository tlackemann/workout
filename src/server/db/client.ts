import { existsSync, mkdirSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import * as schema from './schema.ts';
import { splitLegacySettings } from './upgrades.ts';

export type Db = BetterSQLite3Database<typeof schema>;

export interface DbHandle {
  readonly db: Db;
  /**
   * Copy the whole database into `backups/` next to it, before something that can't be undone.
   * Returns the copy's path, or null when there is no file to copy (in-memory).
   */
  backup(label: string): string | null;
  close(): void;
}

export interface OpenOptions {
  readonly now?: () => number;
  /** Told about anything the open did beyond opening (a backup, a one-time upgrade). */
  readonly log?: (message: string) => void;
}

const MEMORY = ':memory:';
const BACKUP_DIR = 'backups';
const MIGRATIONS_TABLE = '__drizzle_migrations';

const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'backup';

/** 2026-12-02T12:00:05.000Z → 20261202-120005 */
const stamp = (at: number) => new Date(at).toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '').replace('T', '-');

function freePath(dir: string, name: string): string {
  const plain = join(dir, `${name}.db`);
  if (!existsSync(plain)) return plain;
  for (let n = 2; ; n++) {
    const numbered = join(dir, `${name}-${n}.db`);
    if (!existsSync(numbered)) return numbered;
  }
}

function snapshot(sqlite: Database.Database, path: string, label: string, at: number): string | null {
  if (path === MEMORY || path === '') return null;
  const dir = join(dirname(path), BACKUP_DIR);
  mkdirSync(dir, { recursive: true });
  const target = freePath(dir, `${basename(path, extname(path))}-${slug(label)}-${stamp(at)}`);
  // A consistent copy even in WAL mode, taken through the open connection.
  sqlite.prepare('VACUUM INTO ?').run(target);
  return target;
}

/** True when this database has run migrations before and the folder now holds newer ones. */
function hasPendingUpgrade(sqlite: Database.Database, migrationsFolder: string): boolean {
  const tracked = sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(MIGRATIONS_TABLE);
  if (!tracked) return false;
  const last = (sqlite.prepare(`SELECT max(created_at) AS at FROM ${MIGRATIONS_TABLE}`).get() as { at: number | null }).at;
  if (last === null) return false;
  return readMigrationFiles({ migrationsFolder }).some((migration) => migration.folderMillis > Number(last));
}

export function openDb(path: string, migrationsFolder: string, options: OpenOptions = {}): DbHandle {
  const now = options.now ?? Date.now;
  const sqlite = new Database(path);
  try {
    sqlite.pragma('journal_mode = WAL');
    if (hasPendingUpgrade(sqlite, migrationsFolder)) {
      const copy = snapshot(sqlite, path, 'before-migration', now());
      if (copy) options.log?.(`database copied to ${copy} before migrating`);
    }

    // Schema changes run with foreign keys OFF, as SQLite prescribes. The migrator wraps every
    // pending migration in one transaction, where a table rebuild (DROP + rename) with enforcement
    // on would cascade-delete the child rows (all of set_logs), and where
    // `ADD COLUMN ... NOT NULL DEFAULT ... REFERENCES` is refused. The pragma can't be changed
    // inside that transaction, so it is switched here, around it.
    sqlite.pragma('foreign_keys = OFF');
    const db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder });
    sqlite.pragma('foreign_keys = ON');
    const broken = sqlite.pragma('foreign_key_check') as readonly unknown[];
    if (broken.length > 0) {
      throw new Error(`Database has ${broken.length} broken foreign key reference(s); refusing to start on it`);
    }

    if (splitLegacySettings(db, now())) options.log?.('settings split into the shared gym settings and the first profile');

    return { db, backup: (label) => snapshot(sqlite, path, label, now()), close: () => sqlite.close() };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

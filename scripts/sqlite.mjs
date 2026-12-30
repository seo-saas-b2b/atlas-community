// The D1 operations Atlas uses. A batch runs synchronously on one SQLite
// connection, including schema changes and statements with RETURNING clauses.
import { DatabaseSync } from "node:sqlite";

export function openSQLite(path) {
  const db = new DatabaseSync(path);
  const executors = new WeakMap();
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA temp_store = MEMORY;
    `);
  } catch (error) {
    db.close();
    throw error;
  }
  const metrics = db.prepare(
    "SELECT total_changes() AS writes, last_insert_rowid() AS last_row_id",
  );

  // Delay preparation until execution. Bootstrap batches can insert into
  // tables created by preceding statements in the same transaction.
  function prepare(sql, args = []) {
    function execute() {
      const statement = db.prepare(sql);
      try {
        const before = metrics.get().writes;
        let results = [];
        if (statement.columns().length) {
          results = statement.all(...args).map((row) => ({ ...row }));
        } else {
          statement.run(...args);
        }
        const { writes, last_row_id } = metrics.get();
        return {
          success: true,
          results,
          meta: { changes: writes - before, last_row_id },
        };
      } finally {
        statement.close?.();
      }
    }
    const query = {
      bind(...values) {
        return prepare(sql, values);
      },
      async first(column) {
        const statement = db.prepare(sql);
        try {
          const row = statement.get(...args);
          if (!row) return null;
          if (column === undefined) return { ...row };
          if (!Object.hasOwn(row, column)) throw Error("Unknown result column");
          return row[column];
        } finally {
          statement.close?.();
        }
      },
      async all() {
        return execute();
      },
      async run() {
        return execute();
      },
    };
    executors.set(query, execute);
    return query;
  }

  return {
    prepare,
    async batch(statements) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const replies = statements.map((statement) => {
          const execute = executors.get(statement);
          if (!execute) throw Error("Expected a statement from this database");
          return execute();
        });
        db.exec("COMMIT");
        return replies;
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw error;
      }
    },
    close() {
      db.close();
    },
  };
}

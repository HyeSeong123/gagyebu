import { readFile } from 'fs/promises';
import path from 'path';
import db from '../db/knex';

type Snapshot = {
  generated_at?: string;
  tables: Record<string, Array<Record<string, unknown>>>;
};

const DEFAULT_TABLE_ORDER = [
  'users',
  'households',
  'household_members',
  'categories',
  'accounts',
  'transactions',
  'transaction_match_rules',
  'member_category_overrides',
  'recurring_rules',
  'snapshots',
  'openbanking_tokens',
  'menu_info',
];

const CHUNK_SIZE = 200;

const getArgValue = (name: string): string | null => {
  const args = process.argv.slice(2);
  const direct = args.find((arg) => arg.startsWith(`${name}=`));
  if (direct) return direct.slice(name.length + 1).trim();
  const idx = args.findIndex((arg) => arg === name);
  if (idx >= 0 && args[idx + 1]) return args[idx + 1].trim();
  return null;
};

const chunk = <T>(items: T[], size: number) => {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
};

async function getExistingTables() {
  const rows = await db('information_schema.tables')
    .select('table_name')
    .whereRaw('table_schema = DATABASE()');
  return rows.map((row: any) => String(row.table_name));
}

async function getPrimaryKeys(tableName: string) {
  const rows = await db('information_schema.key_column_usage')
    .select('column_name')
    .whereRaw('table_schema = DATABASE()')
    .andWhere({ table_name: tableName, constraint_name: 'PRIMARY' })
    .orderBy('ordinal_position', 'asc');
  return rows.map((row: any) => String(row.column_name));
}

async function main() {
  const inArg = getArgValue('--in') ?? '../db/data-snapshot.json';
  const inPath = path.resolve(process.cwd(), inArg);
  const raw = await readFile(inPath, 'utf8');
  const parsed = JSON.parse(raw) as Snapshot;

  if (!parsed || typeof parsed !== 'object' || !parsed.tables || typeof parsed.tables !== 'object') {
    throw new Error('Invalid snapshot format: missing tables object.');
  }

  const existingTables = await getExistingTables();
  const existingSet = new Set(existingTables);
  const snapshotTables = Object.keys(parsed.tables);

  const ordered = DEFAULT_TABLE_ORDER.filter((table) => snapshotTables.includes(table));
  const remainder = snapshotTables
    .filter((table) => !DEFAULT_TABLE_ORDER.includes(table))
    .sort((a, b) => a.localeCompare(b));
  const targetTables = [...ordered, ...remainder];

  await db.raw('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const table of targetTables) {
      if (!existingSet.has(table)) {
        console.log(`Skip ${table}: table not found in current DB.`);
        continue;
      }

      const rows = parsed.tables[table] ?? [];
      if (rows.length === 0) {
        console.log(`Skip ${table}: no rows.`);
        continue;
      }

      const primaryKeys = await getPrimaryKeys(table);
      const chunks = chunk(rows, CHUNK_SIZE);

      for (const part of chunks) {
        if (primaryKeys.length > 0) {
          await db(table).insert(part).onConflict(primaryKeys).merge();
        } else {
          await db(table).insert(part);
        }
      }

      console.log(
        `Imported ${table}: ${rows.length} rows` +
          (primaryKeys.length > 0 ? ` (upsert by ${primaryKeys.join(',')})` : ' (insert only)'),
      );
    }
  } finally {
    await db.raw('SET FOREIGN_KEY_CHECKS = 1');
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.destroy();
  });

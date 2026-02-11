import { mkdir, writeFile } from 'fs/promises';
import path from 'path';
import db from '../db/knex';

type Snapshot = {
  generated_at: string;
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

const getArgValue = (name: string): string | null => {
  const args = process.argv.slice(2);
  const direct = args.find((arg) => arg.startsWith(`${name}=`));
  if (direct) return direct.slice(name.length + 1).trim();
  const idx = args.findIndex((arg) => arg === name);
  if (idx >= 0 && args[idx + 1]) return args[idx + 1].trim();
  return null;
};

async function getExistingTables() {
  const rows = await db('information_schema.tables')
    .select('table_name')
    .whereRaw('table_schema = DATABASE()');
  return rows.map((row: any) => String(row.table_name));
}

async function main() {
  const outArg = getArgValue('--out') ?? '../db/data-snapshot.json';
  const tablesArg = getArgValue('--tables');
  const outPath = path.resolve(process.cwd(), outArg);
  const existingTables = await getExistingTables();
  const existingSet = new Set(existingTables);

  const requestedTables = tablesArg
    ? tablesArg
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : null;

  const ordered = DEFAULT_TABLE_ORDER.filter((table) => existingSet.has(table));
  const remainder = existingTables
    .filter((table) => !DEFAULT_TABLE_ORDER.includes(table))
    .sort((a, b) => a.localeCompare(b));
  const allTables = [...ordered, ...remainder];
  const targetTables = requestedTables
    ? allTables.filter((table) => requestedTables.includes(table))
    : allTables;

  const snapshot: Snapshot = {
    generated_at: new Date().toISOString(),
    tables: {},
  };

  for (const table of targetTables) {
    const rows = await db(table).select('*');
    snapshot.tables[table] = rows as Array<Record<string, unknown>>;
  }

  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

  const totalRows = Object.values(snapshot.tables).reduce((acc, rows) => acc + rows.length, 0);
  console.log(`Exported ${Object.keys(snapshot.tables).length} tables, ${totalRows} rows -> ${outPath}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.destroy();
  });

import {SciLogDbApplication} from './application';

export async function migrate(args: string[]) {
  for (const arg of args) {
    if (arg !== '--dry-run' && arg !== '--rebuild')
      throw new Error(`Unknown migration option: ${arg}`);
  }
  const existingSchema = args.includes('--rebuild') ? 'drop' : 'alter';
  console.log('Migrating schemas (%s existing schema)', existingSchema);

  const app = new SciLogDbApplication();
  await app.boot();
  await app.migrateSchema({
    existingSchema,
    dryRun: args.includes('--dry-run'),
  });

  // Connectors usually keep a pool of opened connections,
  // this keeps the process running even after all work is done.
  // We need to exit explicitly.
  process.exit(0);
}

migrate(process.argv.slice(2)).catch(err => {
  console.error('Cannot migrate database schema', err);
  process.exit(1);
});

import {Db, MongoServerError, ObjectId} from 'mongodb';
import {migrations} from './registry.generated';

export interface MigrationOptions {
  guardBreaking?: boolean;
  dryRun?: boolean;
  existingSchema?: 'drop' | 'alter';
}

function migrationHistory(db: Db) {
  return db.collection<{
    _id: number;
    name: string;
    breaking: boolean;
    status: string;
    startedAt: Date;
    finishedAt?: Date;
    processed?: number;
    error?: string;
  }>('Migration');
}

// A complete numbered history alone does not prove that the recurring ACL
// update and LoopBack index creation succeeded.
function migrationState(db: Db) {
  return db.collection<{
    _id: string;
    runId: ObjectId;
    status: 'running' | 'completed' | 'failed';
    startedAt: Date;
    finishedAt?: Date;
    error?: string;
  }>('MigrationState');
}

function migrationLocks(db: Db) {
  return db.collection<{_id: string; owner: ObjectId; startedAt: Date}>(
    'MigrationLock',
  );
}

async function pendingMigrations(db: Db, rebuild = false) {
  const records = rebuild
    ? []
    : await migrationHistory(db).find().sort({_id: 1}).toArray();
  // Only the last recorded step may be incomplete after an interruption.
  let completed = 0;
  for (const [index, record] of records.entries()) {
    const expected = migrations[index];
    if (
      index !== completed ||
      record._id !== index + 1 ||
      typeof record.name !== 'string' ||
      !record.name ||
      (expected && record.name !== expected.name)
    ) {
      throw new Error(
        `Unexpected migration ${record._id} (${record.name}) at position ${completed + 1}`,
      );
    }
    const label = `${record._id} (${record.name})`;
    if (typeof record.breaking !== 'boolean') {
      throw new Error(
        `Missing or invalid breaking flag for migration ${label}`,
      );
    }
    if (expected) {
      if (record.breaking !== new expected.MigrationClass().breaking) {
        throw new Error(`Breaking flag mismatch for migration ${label}`);
      }
    } else {
      if (record.status !== 'completed') {
        throw new Error(`Incomplete newer migration ${label}`);
      }
      if (record.breaking) {
        throw new Error(`Database has a newer breaking migration ${label}`);
      }
    }
    if (record.status === 'completed') {
      completed++;
    } else if (record.status !== 'failed' && record.status !== 'running') {
      throw new Error(
        `Invalid status for migration ${record._id}: ${record.status}`,
      );
    }
  }

  // A compatible rollback may serve requests, but must not apply an older
  // LoopBack schema or overwrite the newer release's migration state.
  if (completed > migrations.length) {
    await requireCompletedRun(db);
    console.warn(
      `Database migration ${completed} is newer than this release (${migrations.length}). All newer migrations are non-breaking. Skipping schema updates.`,
    );
    return null;
  }
  return migrations.slice(completed);
}

function migrationLabel({id, name}: (typeof migrations)[number]) {
  return `${String(id).padStart(3, '0')}-${name}`;
}

function pendingLabel(step: (typeof migrations)[number]) {
  return `${migrationLabel(step)}${new step.MigrationClass().breaking ? ' [BREAKING]' : ''}`;
}

async function checkAutomaticMigration(db: Db, pending: typeof migrations) {
  const noOps = new Set<number>();
  for (const {id, MigrationClass} of pending) {
    const migration = new MigrationClass();
    if (!migration.breaking) continue;
    // A previous attempt may have written data before it stopped. An empty
    // result now cannot prove that the original migration was a no-op.
    const attempted = await migrationHistory(db).findOne({_id: id});
    if (!attempted && (await migration.wouldChange(db)) === false) {
      noOps.add(id);
      continue;
    }
    throw new Error(
      [
        'Automatic migration blocked by breaking changes.',
        '',
        'Pending migrations:',
        ...pending.map(step => '  ' + pendingLabel(step)),
        '',
        'Run "npm run migrate" before starting SciLog.',
      ].join('\n'),
    );
  }
  return noOps;
}

export async function checkMigrations(db: Db) {
  // A runner may acquire and release the lock while we read history.
  // Only trust history bracketed by the same completed run.
  const before = await migrationState(db).findOne({_id: 'schema'});
  const pending = await pendingMigrations(db);
  if (await migrationLocks(db).findOne({_id: 'schema'})) {
    throw new Error(
      'MigrationLock is held. Wait for the migration to finish or check for an interrupted run before starting SciLog.',
    );
  }
  if (pending?.length) {
    const current = migrations[migrations.length - pending.length - 1];
    throw new Error(
      [
        'Database schema is outdated.',
        '',
        `Current migration: ${current ? migrationLabel(current) : 'none'}`,
        `Required migration: ${migrationLabel(migrations[migrations.length - 1])}`,
        '',
        'Pending migrations:',
        ...pending.map(step => '  ' + pendingLabel(step)),
        '',
        'Run "npm run migrate" before starting SciLog.',
      ].join('\n'),
    );
  }
  const after = await requireCompletedRun(db);
  if (before?.status !== 'completed' || !after.runId.equals(before.runId)) {
    throw new Error(
      'Database migration changed during startup. Retry startup.',
    );
  }
}

async function requireCompletedRun(db: Db) {
  const state = await migrationState(db).findOne({_id: 'schema'});
  if (state?.status !== 'completed' || !(state.runId instanceof ObjectId)) {
    throw new Error(
      'Database migration did not finish successfully. Run "npm run migrate" before starting SciLog.',
    );
  }
  return state;
}

export async function runMigrations(
  db: Db,
  schema: () => Promise<void>,
  options: MigrationOptions = {},
) {
  const rebuild = options.existingSchema === 'drop';
  if (options.dryRun) {
    for (const step of (await pendingMigrations(db, rebuild)) ?? []) {
      console.log(`Pending ${pendingLabel(step)}`);
    }
    return;
  }
  const history = migrationHistory(db);
  const state = migrationState(db);
  const locks = migrationLocks(db);
  const lock = {_id: 'schema', owner: new ObjectId()};
  try {
    await locks.insertOne({...lock, startedAt: new Date()});
  } catch (err) {
    if (err instanceof MongoServerError && err.code === 11000) {
      throw new Error(
        'MigrationLock is held. Check for another runner before recovering an interrupted migration.',
      );
    }
    throw err;
  }

  try {
    const pending = await pendingMigrations(db, rebuild);
    if (pending === null) return;
    const noOps = options.guardBreaking
      ? await checkAutomaticMigration(db, pending)
      : undefined;
    await state.replaceOne(
      {_id: 'schema'},
      {runId: lock.owner, status: 'running', startedAt: new Date()},
      {upsert: true},
    );
    try {
      if (rebuild) {
        await history.deleteMany({});
        await schema();
      }
      await applyPending(db, pending, noOps);
      if (!rebuild) await schema();
      await state.updateOne(
        {_id: 'schema'},
        {$set: {status: 'completed', finishedAt: new Date()}},
      );
    } catch (err) {
      await state.updateOne(
        {_id: 'schema'},
        {$set: {status: 'failed', finishedAt: new Date(), error: String(err)}},
      );
      throw err;
    }
  } finally {
    await locks.deleteOne(lock);
  }
}

async function applyPending(
  db: Db,
  pending: typeof migrations,
  noOps?: ReadonlySet<number>,
) {
  const history = migrationHistory(db);
  for (const {id, name, MigrationClass} of pending) {
    const migration = new MigrationClass();
    console.log(`Applying ${id} ${name}`);
    await history.replaceOne(
      {_id: id},
      {
        name,
        breaking: migration.breaking,
        status: 'running',
        startedAt: new Date(),
      },
      {upsert: true},
    );
    try {
      const processed = noOps?.has(id) ? 0 : await migration.migrate(db);
      const result = await history.updateOne(
        {_id: id, status: 'running'},
        {$set: {status: 'completed', finishedAt: new Date(), processed}},
      );
      if (result.matchedCount !== 1)
        throw new Error(`Lost migration record ${id}`);
    } catch (err) {
      await history.updateOne(
        {_id: id, status: 'running'},
        {
          $set: {
            status: 'failed',
            finishedAt: new Date(),
            error: String(err),
          },
        },
      );
      throw err;
    }
  }
}

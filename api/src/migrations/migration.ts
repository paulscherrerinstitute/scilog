import type {Db} from 'mongodb';

export interface Migration {
  /** True if older releases can no longer safely read or write the data. */
  readonly breaking: boolean;

  /** Read-only preflight. Return false only when the step can be recorded without running it. */
  wouldChange(db: Db): Promise<boolean>;

  /** Apply a retryable backfill and return the number of modified records. */
  migrate(db: Db): Promise<number>;
}

/** The build derives the persisted ID and name from the migration filename. */
export interface RegisteredMigration {
  readonly id: number;
  readonly name: string;
  readonly MigrationClass: new () => Migration;
}

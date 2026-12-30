import {
  AnyBulkWriteOperation,
  Collection,
  Document,
  FindCursor,
  UpdateOneModel,
  WithId,
} from 'mongodb';

// Require the original input in each filter. A concurrent edit must not
// silently turn a partially applied backfill into a completed migration.
export function planUpdates<T extends Document>(
  cursor: FindCursor<WithId<T>>,
  collection: Collection<T>,
  plan: (
    doc: WithId<T>,
  ) => UpdateOneModel<T> | undefined | Promise<UpdateOneModel<T> | undefined>,
) {
  // Both paths use the same planner. Stop the read-only check at the first
  // actual update, even if the query also returns unchanged documents.
  async function wouldChange() {
    try {
      for await (const doc of cursor) {
        if (await plan(doc)) return true;
      }
      return false;
    } finally {
      await cursor.close();
    }
  }

  async function apply() {
    let batch: AnyBulkWriteOperation<T>[] = [];
    let modified = 0;
    async function flush() {
      if (!batch.length) return;
      const result = await collection.bulkWrite(batch);
      if (result.matchedCount !== batch.length) {
        throw new Error(
          'Snippets changed during migration. Retry with writers paused.',
        );
      }
      modified += result.modifiedCount;
      batch = [];
    }
    try {
      for await (const doc of cursor) {
        const updateOne = await plan(doc);
        if (updateOne) batch.push({updateOne});
        if (batch.length >= 1000) await flush();
      }
      await flush();
      return modified;
    } finally {
      await cursor.close();
    }
  }
  return {wouldChange, apply};
}

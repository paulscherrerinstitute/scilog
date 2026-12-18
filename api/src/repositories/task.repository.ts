import {Constructor, inject} from '@loopback/core';
import {
  Count,
  DataObject,
  DefaultCrudRepository,
  Options,
  Where,
} from '@loopback/repository';
import {UserProfile} from '@loopback/security';
import {HttpErrors} from '@loopback/rest';
import {MongoDataSource} from '../datasources';
import {Basesnippet, Task, TaskRelations} from '../models';
import {AutoAddRepository} from './autoadd.repository.base';
import {SnippetRepositoryMixin} from '../mixins/basesnippet.repository-mixin';

const structuralFields = [
  'kind',
  'parentId',
  'isDone',
  'deleted',
  'snippetType',
] as const;
export class TaskRepository extends SnippetRepositoryMixin<
  Task,
  typeof Task.prototype.id,
  TaskRelations,
  Constructor<
    DefaultCrudRepository<Task, typeof Task.prototype.id, TaskRelations>
  >
>(AutoAddRepository) {
  constructor(@inject('datasources.mongo') dataSource: MongoDataSource) {
    super(Task, dataSource);
  }

  private assertWritable(tasks: Task[], user: UserProfile) {
    const roles = user.roles ?? [];
    if (
      !roles.includes('admin') &&
      tasks.some(
        task =>
          !task.readACL?.some(role => roles.includes(role)) ||
          !task.updateACL?.some(role => roles.includes(role)),
      )
    )
      throw new HttpErrors.Forbidden('Cannot update every affected task.');
  }

  private async subtree(root: Task, options: Options): Promise<Task[]> {
    if (root.deleted) throw new HttpErrors.NotFound('Task has been deleted.');
    root.id = String(root.id);
    if (root.parentId) root.parentId = String(root.parentId);
    const result = [root];
    const seen = new Set([root.id]);
    let parents = [root.id];
    while (parents.length) {
      const next: string[] = [];
      for (let offset = 0; offset < parents.length; offset += 100) {
        const children = await this.find(
          {
            where: {
              parentId: {inq: parents.slice(offset, offset + 100)},
              deleted: {neq: true},
            },
          },
          {...options, openAccess: true},
        );
        for (const child of children) {
          child.id = String(child.id);
          if (child.parentId) child.parentId = String(child.parentId);
          if (seen.has(child.id))
            throw new HttpErrors.Conflict('Cyclic task hierarchy.');
          seen.add(child.id);
          result.push(child);
          next.push(child.id);
        }
      }
      parents = next;
    }
    return result;
  }

  private async inTransaction<T>(
    user: UserProfile,
    write: (options: Options) => Promise<T>,
  ): Promise<T> {
    const transaction = await this.dataSource.beginTransaction({});
    try {
      const result = await write({currentUser: user, transaction});
      await transaction.commit();
      return result;
    } catch (error) {
      await transaction.rollback();
      if ((error as {code?: number}).code === 112)
        throw new HttpErrors.Conflict(
          'Tasks changed during this operation. Please retry.',
        );
      throw error;
    }
  }

  async createTask(task: DataObject<Task>, user: UserProfile): Promise<Task> {
    this.normalizeFields(task);
    const options = {currentUser: user};
    await this.validateCreation(task, user, options);
    return this.create(task, options);
  }

  private normalizeFields(task: DataObject<Task>) {
    if (task.kind !== undefined && !['task', 'section'].includes(task.kind))
      throw new HttpErrors.UnprocessableEntity('Invalid task kind.');
    for (const field of ['content', 'parentId'] as const)
      if (task[field] !== undefined && typeof task[field] !== 'string')
        throw new HttpErrors.UnprocessableEntity(`Invalid task ${field}.`);
    for (const field of ['isDone', 'dueHasTime'] as const)
      if (task[field] !== undefined && typeof task[field] !== 'boolean')
        throw new HttpErrors.UnprocessableEntity(`Invalid task ${field}.`);
    if (task.dueAt != null) {
      const date = new Date(task.dueAt as unknown as string);
      if (!Number.isFinite(date.getTime()))
        throw new HttpErrors.UnprocessableEntity('Invalid task date.');
      task.dueAt = date;
    }
  }

  private async validateCreation(
    task: DataObject<Task>,
    user: UserProfile,
    options: Options,
  ) {
    if (task.snippetType !== undefined && task.snippetType !== 'task')
      throw new HttpErrors.UnprocessableEntity(
        'A task must have task snippet type.',
      );
    if (task.kind === 'section' && (task.isDone === true || task.dueAt != null))
      throw new HttpErrors.UnprocessableEntity(
        'Sections have no completion or due date.',
      );
    if (task.kind === 'section' && !task.parentId)
      throw new HttpErrors.UnprocessableEntity('Sections require a logbook.');
    if (!task.parentId) return;
    const snippets = await this.baseSnippetRepositoryGetter();
    const parent = await snippets.findById(task.parentId, {}, options);
    if (task.kind === 'section' && parent.snippetType !== 'logbook')
      throw new HttpErrors.UnprocessableEntity(
        'Sections belong directly to a logbook.',
      );
    if (parent.deleted || !['task', 'logbook'].includes(parent.snippetType))
      throw new HttpErrors.UnprocessableEntity(
        'Tasks require a live logbook or task parent.',
      );
    if (parent.snippetType === 'task') {
      this.assertWritable([parent as Task], user);
      if (parent.isDone && !task.isDone)
        throw new HttpErrors.Conflict(
          'Reopen the parent task before adding unfinished subtasks.',
        );
    }
  }

  async patchTask(id: string, patch: Partial<Task>, user: UserProfile) {
    this.normalizeFields(patch);
    const write = async (options: Options) => {
      const existing = await this.findById(id, {}, options);
      this.assertWritable([existing], user);
      if (existing.deleted)
        throw new HttpErrors.Conflict('Task has been deleted.');
      if (patch.kind !== undefined && patch.kind !== (existing.kind ?? 'task'))
        throw new HttpErrors.UnprocessableEntity(
          'Task and section types cannot be changed.',
        );
      if (patch.snippetType !== undefined && patch.snippetType !== 'task')
        throw new HttpErrors.UnprocessableEntity(
          'A task must have task snippet type.',
        );
      if (patch.deleted !== undefined)
        throw new HttpErrors.UnprocessableEntity(
          'Use the task delete or restore endpoint.',
        );
      if (
        existing.kind === 'section' &&
        (patch.isDone === true || patch.dueAt != null)
      )
        throw new HttpErrors.UnprocessableEntity(
          'Sections cannot be completed or scheduled.',
        );
      if (patch.parentId !== undefined) {
        if (!patch.parentId)
          throw new HttpErrors.UnprocessableEntity('A task requires a parent.');
        await this.validateMove(existing, patch.parentId, user, options);
      }
      const {isDone, ...fields} = patch;
      if (Object.keys(fields).length)
        await this.updateByIdWithHistory(id, fields, options, false);
      if (isDone !== undefined && existing.kind !== 'section')
        await this.applyCompletion(id, isDone, false, user, options);
    };
    if (patch.parentId !== undefined || patch.isDone !== undefined)
      return this.inTransaction(user, write);
    return write({currentUser: user});
  }

  updateTasks(
    patch: Partial<Task>,
    where: Where<Task> | undefined,
    user: UserProfile,
  ): Promise<Count> {
    this.normalizeFields(patch);
    if (structuralFields.some(key => patch[key] !== undefined))
      throw new HttpErrors.UnprocessableEntity(
        'Change task hierarchy and completion through individual task endpoints.',
      );
    const filter =
      patch.dueAt !== undefined
        ? {and: [where ?? {}, {kind: {neq: 'section'}}]}
        : where;
    return this.inTransaction(user, options =>
      this.updateAll(patch, filter, options),
    );
  }

  /** Closing affects descendants; reopening affects ancestors, never siblings. */
  async setCompletion(
    id: string,
    isDone: boolean,
    confirmed: boolean,
    user: UserProfile,
  ): Promise<void> {
    return this.inTransaction(user, options =>
      this.applyCompletion(id, isDone, confirmed, user, options),
    );
  }

  private async applyCompletion(
    id: string,
    isDone: boolean,
    confirmed: boolean,
    user: UserProfile,
    options: Options,
  ): Promise<void> {
    const task = await this.findById(id, {}, options);
    if (task.kind === 'section')
      throw new HttpErrors.UnprocessableEntity('Sections cannot be completed.');
    let affected: Task[];
    if (isDone) {
      affected = await this.subtree(task, options);
      // Check ACLs before reporting anything about hidden descendants.
      this.assertWritable(affected, user);
      if (!confirmed && affected.slice(1).some(child => !child.isDone))
        throw new HttpErrors.Conflict(
          'This task has unfinished subtasks. Confirm completion of the entire task.',
        );
    } else {
      if (task.deleted) throw new HttpErrors.NotFound('Task has been deleted.');
      affected = [task];
      const snippets = await this.baseSnippetRepositoryGetter();
      const seen = new Set([id]);
      let parentId = task.parentId ? String(task.parentId) : undefined;
      while (parentId) {
        if (seen.has(parentId))
          throw new HttpErrors.Conflict('Cyclic task hierarchy.');
        seen.add(parentId);
        const parent = await snippets.findById(parentId, {}, options);
        if (parent.snippetType !== 'task' || parent.kind === 'section') break;
        if (parent.deleted)
          throw new HttpErrors.Conflict('Parent task has been deleted.');
        affected.push(parent as Task);
        parentId = parent.parentId ? String(parent.parentId) : undefined;
      }
      this.assertWritable(affected, user);
    }
    for (const item of affected.reverse()) {
      if (item.isDone !== isDone)
        await this.updateByIdWithHistory(item.id, {isDone}, options, false);
    }
  }

  /** Reparenting keeps the subtree together, within the same logbook. */
  private async validateMove(
    task: Task,
    parentId: string,
    user: UserProfile,
    options: Options,
  ): Promise<void> {
    const subtree = await this.subtree(task, options);
    this.assertWritable(subtree, user);
    const snippets = await this.baseSnippetRepositoryGetter();
    const path = async (start: Basesnippet): Promise<string> => {
      const seen = new Set<string>();
      let item = start;
      while (!seen.has(String(item.id))) {
        seen.add(String(item.id));
        if (item.deleted) break;
        if (item.snippetType === 'logbook') return String(item.id);
        if (item.snippetType !== 'task' || !item.parentId) break;
        item = await snippets.findById(item.parentId, {}, options);
      }
      throw new HttpErrors.UnprocessableEntity(
        'Tasks require a live logbook or task parent.',
      );
    };
    const parent = await snippets.findById(parentId, {}, options);
    // MongoDB accepts different spellings of the same ObjectId. Compare resolved IDs.
    if (subtree.some(item => item.id === String(parent.id)))
      throw new HttpErrors.UnprocessableEntity(
        'A task cannot be moved into its own subtree.',
      );
    if (task.kind === 'section' && parent.snippetType !== 'logbook')
      throw new HttpErrors.UnprocessableEntity(
        'Sections belong directly to a logbook.',
      );
    if (parent.snippetType === 'task') {
      this.assertWritable([parent as Task], user);
      if (parent.isDone && subtree.some(item => !item.isDone))
        throw new HttpErrors.Conflict(
          'Reopen the destination task before moving unfinished tasks into it.',
        );
    }
    if ((await path(task)) !== (await path(parent)))
      throw new HttpErrors.UnprocessableEntity(
        'Tasks can only be moved within their logbook.',
      );
  }

  /** Check every descendant before deleting leaves first. */
  async deleteTreeWithHistory(id: string, user: UserProfile): Promise<void> {
    return this.inTransaction(user, async options => {
      const root = await this.findById(id, {}, options);
      const tasks = await this.subtree(root, options);
      const roles = user.roles ?? [];
      if (
        !roles.includes('admin') &&
        tasks.some(
          task =>
            !task.readACL?.some(role => roles.includes(role)) ||
            !task.deleteACL?.some(role => roles.includes(role)),
        )
      )
        throw new HttpErrors.Forbidden(
          'Cannot delete this task and all its subtasks.',
        );
      const snippets = await this.baseSnippetRepositoryGetter();
      for (const task of tasks.reverse())
        await snippets.deleteByIdWithHistory(task.id, options);
    });
  }

  async restoreDeletedId(id: string, user: UserProfile): Promise<void> {
    return this.inTransaction(user, async options => {
      const task = await this.findById(id, {}, options);
      if (!task.deleted || !task.parentId) return;
      this.assertWritable([task], user);
      const snippets = await this.baseSnippetRepositoryGetter();
      const history = await snippets.findById(task.parentId, {}, options);
      if (history.snippetType !== 'history' || !history.parentId)
        throw new HttpErrors.UnprocessableEntity(
          'Task has no restorable parent.',
        );
      await this.validateCreation(
        {...task, parentId: String(history.parentId)},
        user,
        options,
      );
      await this.updateById(
        id,
        {deleted: false, parentId: String(history.parentId)},
        options,
      );
    });
  }
}

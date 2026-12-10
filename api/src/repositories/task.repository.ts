import {Constructor, inject} from '@loopback/core';
import {DefaultCrudRepository} from '@loopback/repository';
import {UserProfile} from '@loopback/security';
import {HttpErrors} from '@loopback/rest';
import {MongoDataSource} from '../datasources';
import {Basesnippet, Task, TaskRelations} from '../models';
import {AutoAddRepository} from './autoadd.repository.base';
import {SnippetRepositoryMixin} from '../mixins/basesnippet.repository-mixin';

export interface TaskCompletionChange {
  id: string;
  before: boolean;
  after: boolean;
  updatedAt: string;
}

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

  private async subtree(id: string, user: UserProfile): Promise<Task[]> {
    const root = await this.findById(id, {}, {currentUser: user});
    if (root.deleted) throw new HttpErrors.NotFound('Task has been deleted.');
    root.id = String(root.id);
    if (root.parentId) root.parentId = String(root.parentId);
    const result = [root];
    const seen = new Set([id]);
    let parents = [id];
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
          {currentUser: user, openAccess: true},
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

  /** Closing affects descendants; reopening affects ancestors, never siblings. */
  async setCompletion(
    id: string,
    isDone: boolean,
    confirmed: boolean,
    user: UserProfile,
  ): Promise<TaskCompletionChange[]> {
    const selected = await this.findById(id, {}, {currentUser: user});
    if (selected.kind === 'section')
      throw new HttpErrors.UnprocessableEntity('Sections cannot be completed.');
    let affected: Task[];
    if (isDone) {
      affected = await this.subtree(id, user);
      // Check ACLs before reporting anything about hidden descendants.
      this.assertWritable(affected, user);
      if (!confirmed && affected.slice(1).some(task => !task.isDone))
        throw new HttpErrors.Conflict(
          'This task has unfinished subtasks. Confirm completion of the entire task.',
        );
    } else {
      const task = await this.findById(id, {}, {currentUser: user});
      if (task.deleted) throw new HttpErrors.NotFound('Task has been deleted.');
      affected = [task];
      const snippets = await this.baseSnippetRepositoryGetter();
      const seen = new Set([id]);
      let parentId = task.parentId ? String(task.parentId) : undefined;
      while (parentId) {
        if (seen.has(parentId))
          throw new HttpErrors.Conflict('Cyclic task hierarchy.');
        seen.add(parentId);
        const parent = await snippets.findById(
          parentId,
          {},
          {currentUser: user},
        );
        if (parent.snippetType !== 'task' || parent.kind === 'section') break;
        if (parent.deleted)
          throw new HttpErrors.Conflict('Parent task has been deleted.');
        affected.push(parent as Task);
        parentId = parent.parentId ? String(parent.parentId) : undefined;
      }
      this.assertWritable(affected, user);
    }
    const changes: TaskCompletionChange[] = [];
    for (const task of affected
      .filter(item => item.isDone !== isDone)
      .reverse()) {
      await this.updateByIdWithHistory(
        task.id,
        {isDone},
        {currentUser: user, expectedUpdatedAt: task.updatedAt},
        false,
      );
      const saved = await this.findById(task.id, {}, {currentUser: user});
      changes.push({
        id: task.id,
        before: task.isDone,
        after: isDone,
        updatedAt: saved.updatedAt.toISOString(),
      });
    }
    return changes;
  }

  /** Undo only our own last write; a concurrent edit must never be overwritten. */
  async undoCompletion(
    changes: TaskCompletionChange[],
    user: UserProfile,
  ): Promise<void> {
    if (
      !changes.length ||
      changes.length > 10000 ||
      new Set(changes.map(change => change.id)).size !== changes.length
    )
      throw new HttpErrors.UnprocessableEntity(
        'Invalid completion change set.',
      );
    const tasks = await Promise.all(
      changes.map(change => this.findById(change.id, {}, {currentUser: user})),
    );
    this.assertWritable(tasks, user);
    for (const [index, task] of tasks.entries()) {
      const change = changes[index];
      if (
        task.deleted ||
        task.isDone !== change.after ||
        task.updatedAt.toISOString() !== change.updatedAt
      )
        throw new HttpErrors.Conflict(
          'Tasks changed since completion. Reopen them from Show completed.',
        );
    }
    const restored = new Map(changes.map(change => [change.id, change.before]));
    // A newly added unfinished child must not disappear under a restored parent.
    for (const task of tasks.filter(
      item => restored.get(String(item.id)) === true,
    )) {
      const branch = await this.subtree(String(task.id), user);
      if (
        branch.some(child => !(restored.get(String(child.id)) ?? child.isDone))
      )
        throw new HttpErrors.Conflict(
          'Subtasks changed since completion. Reopen them from Show completed.',
        );
    }
    // Reverse the original write order: reopen ancestors first; close descendants first.
    for (const change of [...changes].reverse()) {
      await this.updateByIdWithHistory(
        change.id,
        {isDone: change.before},
        {currentUser: user, expectedUpdatedAt: new Date(change.updatedAt)},
        false,
      );
    }
  }

  /** Reparenting keeps the subtree together, within the same logbook. */
  async validateMove(
    id: string,
    parentId: string,
    user: UserProfile,
  ): Promise<void> {
    const subtree = await this.subtree(id, user);
    this.assertWritable(subtree, user);
    if (subtree.some(task => task.id === parentId))
      throw new HttpErrors.UnprocessableEntity(
        'A task cannot be moved into its own subtree.',
      );
    const snippets = await this.baseSnippetRepositoryGetter();
    const path = async (start: string): Promise<string> => {
      const seen = new Set<string>();
      let current: string | undefined = start;
      while (current && !seen.has(current)) {
        seen.add(current);
        const item: Basesnippet = await snippets.findById(
          current,
          {},
          {currentUser: user},
        );
        if (item.deleted) break;
        if (item.snippetType === 'logbook') return String(item.id);
        if (item.snippetType !== 'task') break;
        current = item.parentId ? String(item.parentId) : undefined;
      }
      throw new HttpErrors.UnprocessableEntity(
        'Tasks require a live logbook or task parent.',
      );
    };
    const parent = await snippets.findById(parentId, {}, {currentUser: user});
    if (subtree[0].kind === 'section' && parent.snippetType !== 'logbook')
      throw new HttpErrors.UnprocessableEntity(
        'Sections belong directly to a logbook.',
      );
    if (parent.snippetType === 'task') {
      this.assertWritable([parent as Task], user);
      if (parent.isDone && subtree.some(task => !task.isDone))
        throw new HttpErrors.Conflict(
          'Reopen the destination task before moving unfinished tasks into it.',
        );
    }
    if ((await path(id)) !== (await path(parentId)))
      throw new HttpErrors.UnprocessableEntity(
        'Tasks can only be moved within their logbook.',
      );
  }

  /** Preflight the complete subtree, including children hidden by read ACLs. */
  async deleteTreeWithHistory(id: string, user: UserProfile): Promise<void> {
    const root = await this.findById(id, {}, {currentUser: user});
    const tasks: Task[] = [root];
    const visited = new Set<string>([id]);
    let parents = [id];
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
          {currentUser: user, openAccess: true},
        );
        for (const child of children) {
          if (visited.has(child.id))
            throw new HttpErrors.Conflict('Cyclic task hierarchy.');
          visited.add(child.id);
          tasks.push(child);
          next.push(child.id);
        }
      }
      parents = next;
    }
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

    const basesnippets = await this.baseSnippetRepositoryGetter();
    // Delete leaves first, retaining ancestor chains for notifications/history.
    for (const task of tasks.reverse()) {
      const remaining = await this.count(
        {parentId: task.id, deleted: {neq: true}},
        {currentUser: user, openAccess: true},
      );
      if (remaining.count)
        throw new HttpErrors.Conflict(
          'Subtasks changed during deletion. Please retry.',
        );
      await basesnippets.deleteByIdWithHistory(task.id, {currentUser: user});
    }
  }
}

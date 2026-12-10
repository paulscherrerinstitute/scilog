import {authenticate} from '@loopback/authentication';
import {authorize} from '@loopback/authorization';
import {inject} from '@loopback/core';
import {
  Count,
  CountSchema,
  Filter,
  FilterExcludingWhere,
  repository,
  Where,
} from '@loopback/repository';
import {
  del,
  HttpErrors,
  get,
  getModelSchemaRef,
  param,
  patch,
  post,
  requestBody,
} from '@loopback/rest';
import {SecurityBindings, UserProfile} from '@loopback/security';
import {Task} from '../models';
import {BasesnippetRepository, TaskRepository} from '../repositories';
import {basicAuthorization} from '../services/basic.authorizor';
import {TaskCompletionChange} from '../repositories/task.repository';
import {OPERATION_SECURITY_SPEC} from '../utils/security-spec';
import {BasesnippetController} from './basesnippet.controller';

@authenticate('jwt')
@authorize({
  allowedRoles: ['any-authenticated-user'],
  voters: [basicAuthorization],
})
export class TaskController {
  constructor(
    @inject(SecurityBindings.USER) private user: UserProfile,
    @repository(TaskRepository)
    public taskRepository: TaskRepository,
    @repository(BasesnippetRepository)
    public basesnippetRepository: BasesnippetRepository,
    @inject('controllers.BasesnippetController')
    public basesnippetController: BasesnippetController,
  ) {}

  @post('/tasks', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Task model instance',
        content: {'application/json': {schema: getModelSchemaRef(Task)}},
      },
    },
  })
  async create(
    @requestBody({
      content: {
        'application/json': {
          schema: getModelSchemaRef(Task, {
            title: 'NewTask',
            exclude: ['id'],
          }),
        },
      },
    })
    task: Omit<Task, 'id'>,
  ): Promise<Task> {
    if (
      task.kind === 'section' &&
      (task.isDone === true || task.dueAt != null || task.priority != null)
    )
      throw new HttpErrors.UnprocessableEntity(
        'Sections have no completion, due date or priority.',
      );
    if (task.kind === 'section' && !task.parentId)
      throw new HttpErrors.UnprocessableEntity('Sections require a logbook.');
    if (task.parentId) {
      const parent = await this.basesnippetRepository.findById(
        task.parentId,
        {},
        {currentUser: this.user},
      );
      if (task.kind === 'section' && parent.snippetType !== 'logbook')
        throw new HttpErrors.UnprocessableEntity(
          'Sections belong directly to a logbook.',
        );
      if (parent.deleted || !['task', 'logbook'].includes(parent.snippetType))
        throw new HttpErrors.UnprocessableEntity(
          'Tasks require a live logbook or task parent.',
        );
      if (parent.snippetType === 'task' && parent.isDone && !task.isDone)
        throw new HttpErrors.Conflict(
          'Reopen the parent task before adding unfinished subtasks.',
        );
      if (
        parent.snippetType === 'task' &&
        !this.user.roles?.includes('admin') &&
        !parent.updateACL?.some((role: string) =>
          this.user.roles?.includes(role),
        )
      )
        throw new HttpErrors.Forbidden('Cannot add subtasks to this task.');
    }
    return this.taskRepository.create(task, {currentUser: this.user});
  }

  @get('/tasks/count', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Task model count',
        content: {'application/json': {schema: CountSchema}},
      },
    },
  })
  async count(@param.where(Task) where?: Where<Task>): Promise<Count> {
    return this.taskRepository.count(where, {currentUser: this.user});
  }

  @get('/tasks/search={search}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Array of tasks model instances',
        content: {
          'application/json': {
            schema: {
              type: 'array',
              items: getModelSchemaRef(Task, {includeRelations: true}),
            },
          },
        },
      },
    },
  })
  async findWithSearch(
    @param.path.string('search') search: string,
    @param.filter(Task) filter?: Filter<Task>,
  ): Promise<Task[]> {
    const snippetsFiltered = await this.taskRepository.findWithSearch(
      search,
      this.user,
      filter,
    );
    return snippetsFiltered;
  }

  @get('/tasks/index={id}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Find the index (i.e position) of a task within a query.',
        content: {
          'application/json': {
            schema: {type: 'number'},
          },
        },
      },
    },
  })
  async findIndexInBuffer(
    @param.path.string('id') id: string,
    @param.filter(Task) filter?: Filter<Task>,
  ): Promise<number> {
    return this.taskRepository.findIndexInBuffer(id, this.user, filter);
  }

  @get('/tasks', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Array of Task model instances',
        content: {
          'application/json': {
            schema: {
              type: 'array',
              items: getModelSchemaRef(Task, {includeRelations: true}),
            },
          },
        },
      },
    },
  })
  async find(@param.filter(Task) filter?: Filter<Task>): Promise<Task[]> {
    return this.taskRepository.find(filter, {currentUser: this.user});
  }

  @patch('/tasks', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Task PATCH success count',
        content: {'application/json': {schema: CountSchema}},
      },
    },
  })
  async updateAll(
    @requestBody({
      content: {
        'application/json': {
          schema: getModelSchemaRef(Task, {partial: true}),
        },
      },
    })
    task: Task,
    @param.where(Task) where?: Where<Task>,
  ): Promise<Count> {
    if (task.kind !== undefined)
      throw new HttpErrors.UnprocessableEntity(
        'Task types cannot be changed in bulk.',
      );
    if (
      task.isDone !== undefined ||
      task.dueAt !== undefined ||
      task.priority !== undefined
    )
      where = {and: [where ?? {}, {kind: {neq: 'section'}}]};
    return this.taskRepository.updateAll(task, where, {currentUser: this.user});
  }

  @get('/tasks/{id}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Task model instance',
        content: {
          'application/json': {
            schema: getModelSchemaRef(Task, {includeRelations: true}),
          },
        },
      },
    },
  })
  async findById(
    @param.path.string('id') id: string,
    @param.filter(Task, {exclude: 'where'}) filter?: FilterExcludingWhere<Task>,
  ): Promise<Task> {
    return this.taskRepository.findById(id, filter, {currentUser: this.user});
  }

  @patch('/tasks/{id}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '204': {
        description: 'Task PATCH success',
      },
    },
  })
  async updateById(
    @param.path.string('id') id: string,
    @requestBody({
      content: {
        'application/json': {
          schema: getModelSchemaRef(Task, {partial: true}),
        },
      },
    })
    task: Task,
  ): Promise<void> {
    const existing = await this.taskRepository.findById(
      id,
      {},
      {currentUser: this.user},
    );
    if (task.kind !== undefined && task.kind !== (existing.kind ?? 'task'))
      throw new HttpErrors.UnprocessableEntity(
        'Task and section types cannot be changed.',
      );
    if (
      existing.kind === 'section' &&
      (task.isDone === true || task.dueAt != null || task.priority != null)
    )
      throw new HttpErrors.UnprocessableEntity(
        'Sections cannot be completed or scheduled.',
      );
    if (task.parentId !== undefined) {
      if (!task.parentId)
        throw new HttpErrors.UnprocessableEntity('A task requires a parent.');
      await this.taskRepository.validateMove(id, task.parentId, this.user);
    }
    await this.taskRepository.updateByIdWithHistory(
      id,
      task,
      {
        currentUser: this.user,
      },
      false,
    );
  }

  @patch('/tasks/{id}/completion', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Changed completion states for Undo',
        content: {
          'application/json': {
            schema: {type: 'array', items: {type: 'object'}},
          },
        },
      },
    },
  })
  async setCompletion(
    @param.path.string('id') id: string,
    @requestBody({
      content: {
        'application/json': {
          schema: {
            type: 'object',
            additionalProperties: false,
            required: ['isDone'],
            properties: {
              isDone: {type: 'boolean'},
              confirmed: {type: 'boolean'},
            },
          },
        },
      },
    })
    body: {isDone: boolean; confirmed?: boolean},
  ): Promise<TaskCompletionChange[]> {
    return this.taskRepository.setCompletion(
      id,
      body.isDone,
      body.confirmed === true,
      this.user,
    );
  }

  @post('/tasks/completion/undo', {
    security: OPERATION_SECURITY_SPEC,
    responses: {'204': {description: 'Completion undone'}},
  })
  async undoCompletion(
    @requestBody({
      content: {
        'application/json': {
          schema: {
            type: 'array',
            minItems: 1,
            maxItems: 10000,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['id', 'before', 'after', 'updatedAt'],
              properties: {
                id: {type: 'string'},
                before: {type: 'boolean'},
                after: {type: 'boolean'},
                updatedAt: {type: 'string', format: 'date-time'},
              },
            },
          },
        },
      },
    })
    changes: TaskCompletionChange[],
  ): Promise<void> {
    await this.taskRepository.undoCompletion(changes, this.user);
  }

  @del('/tasks/{id}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '204': {
        description: 'Task DELETE success',
      },
    },
  })
  async deleteById(@param.path.string('id') id: string): Promise<void> {
    await this.taskRepository.deleteTreeWithHistory(id, this.user);
  }

  @patch('/tasks/{id}/restore', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '204': {
        description: 'Tasks RESTORE success',
      },
    },
  })
  async restoreDeletedId(@param.path.string('id') id: string): Promise<void> {
    await this.taskRepository.restoreDeletedId(id, this.user);
  }
}

import {model, property} from '@loopback/repository';
import {Basesnippet} from './basesnippet.model';

@model({
  settings: {
    strict: false,
    scope: {
      where: {snippetType: 'task'},
    },
    mongodb: {collection: 'Basesnippet'},
  },
})
export class Task extends Basesnippet {
  @property({
    type: 'string',
    default: 'task',
  })
  snippetType: string;

  @property({
    type: 'string',
    description: 'Description of the task',
  })
  content: string;

  @property({
    type: 'boolean',
    default: false,
    description: 'True if the task is done',
  })
  isDone: boolean;

  @property({
    type: 'string',
    jsonSchema: {enum: ['task', 'section']},
    description: 'Sections group tasks and cannot be completed.',
  })
  kind?: 'task' | 'section';

  @property({
    type: 'date',
    jsonSchema: {nullable: true},
    description: 'Optional due date/time, stored as an instant.',
  })
  dueAt?: Date | null;

  @property({type: 'boolean'})
  dueHasTime?: boolean;

  @property({type: 'number', jsonSchema: {enum: [1, 2, 3, 4]}})
  priority?: number | null;

  constructor(data?: Partial<Task>) {
    super(data);
  }
}

export interface TaskRelations {
  // describe navigational properties here
}

export type TaskWithRelations = Task & TaskRelations;

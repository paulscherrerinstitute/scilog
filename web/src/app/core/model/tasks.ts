import { Basesnippets } from './basesnippets';

export interface Tasks extends Basesnippets {
  content: string;
  isDone: boolean;
  kind?: 'task' | 'section';
  dueAt?: string | null;
  dueHasTime?: boolean;
  priority?: number | null;
}

export interface TaskCompletionChange {
  id: string;
  before: boolean;
  after: boolean;
  updatedAt: string;
}
export type TaskMove = 'up' | 'down' | 'indent' | 'outdent';

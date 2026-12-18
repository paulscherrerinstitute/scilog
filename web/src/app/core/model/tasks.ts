import { Basesnippets } from './basesnippets';

export interface Tasks extends Basesnippets {
  content: string;
  isDone: boolean;
  kind?: 'task' | 'section';
  dueAt?: string | null;
  dueHasTime?: boolean;
}

export type TaskMove = 'up' | 'down' | 'indent' | 'outdent';

import { Basesnippets } from '@model/basesnippets';

export interface ChangeStreamNotification extends Basesnippets {
  operationType?: string;
  /** Fields unset by an update, separate from the values in content. */
  removedFields?: readonly string[];
  content?: any;
  [key: string]: any;
}

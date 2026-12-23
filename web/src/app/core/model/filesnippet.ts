import { Basesnippets } from './basesnippets';

export interface Filesnippet extends Basesnippets {
  imageDimensions?: { width: number; height: number } | null;
  fileExtension?: string;
  accessHash?: string;
}

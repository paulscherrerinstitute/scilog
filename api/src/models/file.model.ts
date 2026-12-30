import type {ImageDimensions} from '../utils/image-dimensions';
import {hasMany, model, property} from '@loopback/repository';
import {Basesnippet} from './basesnippet.model';
import {Image} from './image.model';

@model({
  settings: {
    strict: false,
    scope: {
      where: {snippetType: 'image'},
    },
    mongodb: {collection: 'Basesnippet'},
  },
})
export class Filesnippet extends Basesnippet {
  @property({
    type: 'string',
    default: 'image',
  })
  snippetType: string;

  @property({
    type: 'string',
    description: 'Optional name of file as presented to user in GUI',
  })
  name?: string;

  @property({
    type: 'string',
    description:
      'Optional detailed definition of contents and purpose of this file',
  })
  description?: string;

  @property({
    type: 'string',
    description: 'Name of the file',
  })
  filename?: string;

  @property({
    type: 'object',
    description: 'Intrinsic image dimensions in pixels after EXIF rotation',
    jsonSchema: {
      nullable: true,
      required: ['width', 'height'],
      properties: {
        width: {type: 'integer', minimum: 1},
        height: {type: 'integer', minimum: 1},
      },
    },
  })
  imageDimensions?: ImageDimensions | null;

  @property({
    type: 'number',
    description: 'Size of the file in bytes',
  })
  contentSize?: number;

  @property({
    type: 'string',
    description: 'SHA256 hash of the file content',
  })
  contentSha256?: string;

  @property({
    type: 'string',
    description: 'File extension of the file',
  })
  fileExtension: string;

  @property({
    type: 'string',
    description: 'Content type of the file, e.g. image/jpeg',
  })
  contentType: string;

  @property({
    type: 'string',
    description: 'Access hash for directly accessing the resource.',
  })
  accessHash?: string;

  @property({
    type: 'string',
    description: 'File id of the file',
    mongodb: {dataType: 'ObjectID'},
  })
  _fileId: string;

  @hasMany(() => Image, {keyTo: 'fileId'})
  subsnippets?: Image[];

  constructor(data?: Partial<Filesnippet>) {
    super(data);
  }
}

export interface FileRelations {
  // describe navigational properties here
}

export type FileWithRelations = Filesnippet & FileRelations;

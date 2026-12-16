import {authenticate} from '@loopback/authentication';
import {authorize} from '@loopback/authorization';
import {inject, service} from '@loopback/core';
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
  get,
  getModelSchemaRef,
  HttpErrors,
  modelToJsonSchema,
  param,
  patch,
  post,
  Request,
  requestBody,
  Response,
  RestBindings,
} from '@loopback/rest';
import {SecurityBindings, UserProfile} from '@loopback/security';
import {formidable, File} from 'formidable';
import {createReadStream} from 'node:fs';
import _ from 'lodash';
import {Filesnippet} from '../models/file.model';
import {FileRepository} from '../repositories/file.repository';
import {basicAuthorization} from '../services/basic.authorizor';
import {FileStorageService} from '../services/file-storage.service';
import {validateFieldsVSModel} from '../utils/misc';
import {OPERATION_SECURITY_SPEC} from '../utils/security-spec';

import crypto from 'crypto';

const filesnippetModel = modelToJsonSchema(Filesnippet);

interface FormData {
  fields: Partial<Filesnippet>;
  file: File;
}

const formDataSchema = {
  type: 'object' as const,
  properties: {
    fields: getModelSchemaRef(Filesnippet),
    file: {
      type: 'string' as const,
      format: 'binary',
    },
  },
};

class MissingFileError extends Error {
  constructor(message = 'A file must be provided') {
    super(message);
  }
  statusCode = 422;
  name = 'ValidationError';
}

@authenticate('jwt')
@authorize({
  allowedRoles: ['any-authenticated-user'],
  voters: [basicAuthorization],
})
export class FileController {
  constructor(
    @inject(SecurityBindings.USER) private user: UserProfile,
    @repository(FileRepository)
    public fileRepository: FileRepository,
    @service(FileStorageService) private fileStorage: FileStorageService,
  ) {}

  @post('/filesnippet', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Filesnippet model instance',
        content: {'application/json': {schema: getModelSchemaRef(Filesnippet)}},
      },
    },
  })
  async create(
    @requestBody({
      content: {
        'application/json': {
          schema: getModelSchemaRef(Filesnippet, {
            title: 'NewFile',
            exclude: ['id'],
          }),
        },
      },
    })
    file: Omit<Filesnippet, 'id'>,
  ): Promise<Filesnippet> {
    return this.fileRepository.create(file, {currentUser: this.user});
  }

  @post('/filesnippet/files', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      200: {
        content: {
          'application/json': {
            schema: {
              type: 'object',
            },
          },
        },
        description: 'Files and fields',
      },
    },
  })
  async fileUpload(
    @requestBody({
      required: true,
      content: {
        'multipart/form-data': {
          schema: formDataSchema,
          'x-parser': 'stream',
        },
      },
    })
    request: Request,
  ): Promise<Filesnippet> {
    const formData = await this.parseFormData(request);
    const {fileId, contentSize, contentSha256} = await this.fileStorage.upload(
      createReadStream(formData.file.filepath),
      formData.file.originalFilename ?? formData.file.filepath,
    );
    const fields = {
      ...formData.fields,
      _fileId: fileId,
      contentSize,
      contentSha256,
      accessHash: crypto.randomBytes(64).toString('hex'),
    };
    const filesnippet = await this.fileRepository.create(
      _.omit(fields, ['id']),
      {
        currentUser: this.user,
      },
    );
    return filesnippet;
  }

  @get('/filesnippet/count', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Filesnippet model count',
        content: {'application/json': {schema: CountSchema}},
      },
    },
  })
  async count(
    @param.where(Filesnippet) where?: Where<Filesnippet>,
  ): Promise<Count> {
    return this.fileRepository.count(where, {currentUser: this.user});
  }

  @get('/filesnippet/index={id}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Filesnippet model instance',
        content: {
          'application/json': {
            schema: getModelSchemaRef(Filesnippet, {includeRelations: true}),
          },
        },
      },
    },
  })
  async findIndexInBuffer(
    @param.path.string('id') id: string,
    @param.filter(Filesnippet, {exclude: 'where'})
    filter?: FilterExcludingWhere<Filesnippet>,
  ): Promise<Filesnippet> {
    return this.fileRepository.findIndexInBuffer(id, this.user, filter);
  }

  @get('/filesnippet/search={search}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Array of Filesnippet model instances',
        content: {
          'application/json': {
            schema: {
              type: 'array',
              items: getModelSchemaRef(Filesnippet, {includeRelations: true}),
            },
          },
        },
      },
    },
  })
  async findWithSearch(
    @param.path.string('search') search: string,
    @param.filter(Filesnippet) filter?: Filter<Filesnippet>,
    @param.query.boolean('regex') regex = false,
    @param.query.boolean('caseSensitive') caseSensitive = false,
  ): Promise<Filesnippet[]> {
    const snippetsFiltered = await this.fileRepository.findWithSearch(
      search,
      this.user,
      filter,
      {regex, caseSensitive},
    );
    return snippetsFiltered;
  }

  @get('/filesnippet', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Array of Filesnippet model instances',
        content: {
          'application/json': {
            schema: {
              type: 'array',
              items: getModelSchemaRef(Filesnippet, {includeRelations: true}),
            },
          },
        },
      },
    },
  })
  async find(
    @param.filter(Filesnippet) filter?: Filter<Filesnippet>,
  ): Promise<Filesnippet[]> {
    return this.fileRepository.find(filter, {currentUser: this.user});
  }

  @patch('/filesnippet', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'File PATCH success count',
        content: {'application/json': {schema: CountSchema}},
      },
    },
  })
  async updateAll(
    @requestBody({
      content: {
        'application/json': {
          schema: getModelSchemaRef(Filesnippet, {partial: true}),
        },
      },
    })
    file: Filesnippet,
    @param.where(Filesnippet) where?: Where<Filesnippet>,
  ): Promise<Count> {
    return this.fileRepository.updateAll(file, where, {currentUser: this.user});
  }

  @get('/filesnippet/{id}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Filesnippet model instance',
        content: {
          'application/json': {
            schema: getModelSchemaRef(Filesnippet, {includeRelations: true}),
          },
        },
      },
    },
  })
  async findById(
    @param.path.string('id') id: string,
    @param.filter(Filesnippet, {exclude: 'where'})
    filter?: FilterExcludingWhere<Filesnippet>,
  ): Promise<Filesnippet> {
    return this.fileRepository.findById(id, filter, {currentUser: this.user});
  }

  @get('/filesnippet/{id}/files', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Download file',
      },
    },
  })
  // @oas.response.file()
  async downloadFile(
    @param.path.string('id') id: string,
    @inject(RestBindings.Http.RESPONSE) response: Response,
    @param.filter(Filesnippet, {exclude: 'where'})
    filter?: FilterExcludingWhere<Filesnippet>,
  ) {
    const data = await this.fileRepository.findById(id, filter, {
      currentUser: this.user,
    });
    console.log(data);
    if (typeof data._fileId == 'undefined') {
      throw new HttpErrors.BadRequest(`Retrieving sandbox data is deprecated.`);
    }
    response.set(
      'Content-Type',
      data.contentType?.startsWith('image/')
        ? data.contentType
        : 'application/octet-stream',
    );
    response.set('X-Content-Type-Options', 'nosniff');
    response.set('Content-Disposition', 'attachment');
    this.fileStorage.downloadStream(data._fileId).pipe(response);
    return response;
  }

  @patch('/filesnippet/{id}/files', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      204: {
        content: {
          'application/json': {
            schema: {
              type: 'object',
            },
          },
        },
        description: 'Files and fields',
      },
    },
  })
  async updateByIdWithFile(
    @param.path.string('id') id: string,
    @requestBody({
      required: true,
      content: {
        'multipart/form-data': {
          schema: formDataSchema,
          'x-parser': 'stream',
        },
      },
    })
    request: Request,
  ): Promise<void> {
    const formData = await this.parseFormData(request);
    const {fileId, contentSize, contentSha256} = await this.fileStorage.upload(
      createReadStream(formData.file.filepath),
      formData.file.originalFilename ?? formData.file.filepath,
    );
    const fields = {
      ...formData.fields,
      _fileId: fileId,
      contentSize,
      contentSha256,
    };
    await this.fileRepository.updateById(id, _.omit(fields, ['id']), {
      currentUser: this.user,
    });
  }

  @patch('/filesnippet/{id}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '204': {
        description: 'File PATCH success',
      },
    },
  })
  async updateById(
    @param.path.string('id') id: string,
    @requestBody({
      content: {
        'application/json': {
          schema: getModelSchemaRef(Filesnippet, {partial: true}),
        },
      },
    })
    file: Filesnippet,
  ): Promise<void> {
    await this.fileRepository.updateByIdWithHistory(id, file, {
      currentUser: this.user,
    });
  }

  @del('/filesnippet/{id}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '204': {
        description: 'File DELETE success',
      },
    },
  })
  async deleteById(@param.path.string('id') id: string): Promise<void> {
    await this.fileRepository.deleteByIdWithHistory(id, {
      currentUser: this.user,
    });
  }

  @patch('/filesnippet/{id}/restore', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '204': {
        description: 'Filesnippet RESTORE success',
      },
    },
  })
  async restoreDeletedId(@param.path.string('id') id: string): Promise<void> {
    await this.fileRepository.restoreDeletedId(id, this.user);
  }

  addFormDataToFileSnippet(
    parsedFields: Partial<Filesnippet>,
    file: File,
  ): Partial<Filesnippet> {
    if (!file.mimetype || !file.originalFilename) {
      throw new Error('missing file metadata from formidable');
    }
    const fileSnippet = {
      ...parsedFields,
      contentType: file.mimetype,
      filename: file.originalFilename,
    };
    return fileSnippet;
  }

  async parseFormData(request: Request): Promise<FormData> {
    const form = formidable();
    const [fields, files] = await form.parse(request);
    if (!files.file?.[0]) {
      throw new MissingFileError();
    }
    const parsedFields = JSON.parse(fields?.fields?.[0] ?? '{}');
    validateFieldsVSModel(parsedFields, filesnippetModel, (err: unknown) => {
      throw err;
    });
    const file = files.file[0];
    const fileSnippet = this.addFormDataToFileSnippet(parsedFields, file);
    return {fields: fileSnippet, file};
  }
}

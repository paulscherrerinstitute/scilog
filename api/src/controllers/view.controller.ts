import {authenticate} from '@loopback/authentication';
import {inject} from '@loopback/core';
import {SecurityBindings, UserProfile} from '@loopback/security';
import {authorize} from '@loopback/authorization';
import {
  Count,
  CountSchema,
  Filter,
  FilterExcludingWhere,
  repository,
  Where,
} from '@loopback/repository';
import {
  post,
  HttpErrors,
  param,
  get,
  getModelSchemaRef,
  patch,
  del,
  requestBody,
} from '@loopback/rest';
import {View} from '../models';
import {ViewRepository} from '../repositories';
import {basicAuthorization} from '../services/basic.authorizor';
import {OPERATION_SECURITY_SPEC} from '../utils/security-spec';

@authenticate('jwt')
@authorize({
  allowedRoles: ['any-authenticated-user'],
  voters: [basicAuthorization],
})
export class ViewController {
  constructor(
    @inject(SecurityBindings.USER) private user: UserProfile,
    @repository(ViewRepository)
    public viewRepository: ViewRepository,
  ) {}

  @post('/views', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'View model instance',
        content: {'application/json': {schema: getModelSchemaRef(View)}},
      },
    },
  })
  async create(
    @requestBody({
      content: {
        'application/json': {
          schema: getModelSchemaRef(View, {
            title: 'NewView',
            exclude: ['id'],
          }),
        },
      },
    })
    view: Omit<View, 'id'>,
  ): Promise<View> {
    // Personal dashboards must not inherit access from the shared logbook.
    if (view.ownerGroup && view.name === view.ownerGroup + '_personal') {
      if (!this.user.email)
        throw new HttpErrors.Forbidden(
          'Personal views require an email address.',
        );
      const owner = [this.user.email];
      view.readACL = view.updateACL = view.deleteACL = owner;
      view.adminACL = view.shareACL = view.createACL = owner;
    }
    return this.viewRepository.create(view, {currentUser: this.user});
  }

  @get('/views/count', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'View model count',
        content: {'application/json': {schema: CountSchema}},
      },
    },
  })
  async count(@param.where(View) where?: Where<View>): Promise<Count> {
    return this.viewRepository.count(where, {currentUser: this.user});
  }

  @get('/views', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Array of View model instances',
        content: {
          'application/json': {
            schema: {
              type: 'array',
              items: getModelSchemaRef(View, {includeRelations: true}),
            },
          },
        },
      },
    },
  })
  async find(@param.filter(View) filter?: Filter<View>): Promise<View[]> {
    return this.viewRepository.find(filter, {currentUser: this.user});
  }

  @patch('/views', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'View PATCH success count',
        content: {'application/json': {schema: CountSchema}},
      },
    },
  })
  async updateAll(
    @requestBody({
      content: {
        'application/json': {
          schema: getModelSchemaRef(View, {partial: true}),
        },
      },
    })
    view: View,
    @param.where(View) where?: Where<View>,
  ): Promise<Count> {
    return this.viewRepository.updateAll(view, where, {currentUser: this.user});
  }

  @get('/views/{id}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'View model instance',
        content: {
          'application/json': {
            schema: getModelSchemaRef(View, {includeRelations: true}),
          },
        },
      },
    },
  })
  async findById(
    @param.path.string('id') id: string,
    @param.filter(View, {exclude: 'where'}) filter?: FilterExcludingWhere<View>,
  ): Promise<View> {
    return this.viewRepository.findById(id, filter, {currentUser: this.user});
  }

  @patch('/views/{id}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '204': {
        description: 'View PATCH success',
      },
    },
  })
  async updateById(
    @param.path.string('id') id: string,
    @requestBody({
      content: {
        'application/json': {
          schema: getModelSchemaRef(View, {partial: true}),
        },
      },
    })
    view: View,
  ): Promise<void> {
    await this.viewRepository.updateById(id, view, {currentUser: this.user});
  }

  @del('/views/{id}', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '204': {
        description: 'View DELETE success',
      },
    },
  })
  async deleteById(@param.path.string('id') id: string): Promise<void> {
    await this.viewRepository.deleteById(id, {currentUser: this.user});
  }
}

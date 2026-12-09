import {authenticate} from '@loopback/authentication';
import {authorize} from '@loopback/authorization';
import {inject, service} from '@loopback/core';
import {get, param, Response, RestBindings} from '@loopback/rest';
import {basicAuthorization} from '../services/basic.authorizor';
import {
  AvatarImage,
  AvatarService,
  AvatarUnavailableError,
} from '../services/avatar.service';
import {OPERATION_SECURITY_SPEC} from '../utils/security-spec';

@authenticate('jwt')
@authorize({
  allowedRoles: ['admin', 'support', 'any-authenticated-user'],
  voters: [basicAuthorization],
})
export class AvatarController {
  constructor(@service(AvatarService) private avatarService: AvatarService) {}

  @get('/avatars', {
    security: OPERATION_SECURITY_SPEC,
    responses: {
      '200': {
        description: 'Cached avatar image',
        content: Object.fromEntries(
          ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].map(type => [
            type,
            {schema: {type: 'string', format: 'binary'}},
          ]),
        ),
      },
      '204': {description: 'No avatar available; retain initials'},
      '304': {description: 'The cached avatar has not changed'},
      '503': {
        description: 'Avatar lookup is temporarily unavailable; retry later',
      },
    },
  })
  async lookup(
    @param.query.string('email', {
      required: true,
      schema: {type: 'string', minLength: 1, maxLength: 254},
    })
    email: string,
    @param.header.string('If-None-Match') ifNoneMatch: string | undefined,
    @inject(RestBindings.Http.RESPONSE) response: Response,
  ): Promise<void> {
    response.vary('Authorization');
    response.vary('Cookie');
    response.set('X-Content-Type-Options', 'nosniff');
    let image: AvatarImage | null;
    try {
      image = await this.avatarService.lookup(email);
    } catch (error) {
      if (!(error instanceof AvatarUnavailableError)) throw error;
      response.set('Cache-Control', 'no-store');
      response.set('Retry-After', '60');
      response.status(503).end();
      return;
    }
    if (!image) {
      response.set('Cache-Control', 'private, max-age=60');
      response.status(204).end();
      return;
    }
    response.set('Cache-Control', 'private, max-age=300');
    const etag = image.etag;
    response.set('ETag', etag);
    if (
      ifNoneMatch?.split(',').some(tag => {
        const value = tag.trim();
        return value === '*' || value.replace(/^W\//, '') === etag;
      })
    ) {
      response.status(304).end();
      return;
    }
    response.set('Content-Type', image.contentType);
    response.status(200).send(image.bytes);
  }
}

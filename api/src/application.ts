// Copyright IBM Corp. 2020. All Rights Reserved.
// Node module: @loopback/example-file-transfer
// This file is licensed under the MIT License.
// License text available at https://opensource.org/licenses/MIT

import {
  AuthenticationComponent,
  registerAuthenticationStrategy,
} from '@loopback/authentication';
import {
  JWTAuthenticationComponent,
  TokenServiceBindings,
} from '@loopback/authentication-jwt';
import {AuthorizationComponent} from '@loopback/authorization';
import {BootMixin} from '@loopback/boot';
import {
  ApplicationConfig,
  BindingKey,
  BindingScope,
  createBindingFromClass,
} from '@loopback/core';
import {
  AnyObject,
  model,
  property,
  RepositoryMixin,
  SchemaMigrationOptions,
} from '@loopback/repository';
import {
  ExpressRequestHandler,
  RestApplication,
  RestBindings,
} from '@loopback/rest';
import {
  RestExplorerBindings,
  RestExplorerComponent,
} from '@loopback/rest-explorer';
import {ServiceMixin} from '@loopback/service-proxy';
import {PasswordHasherBindings, SESSION_SECRET} from './keys';
import {User} from './models';
import {MongoDataSource} from './datasources';
import type {Db} from 'mongodb';
import {
  checkMigrations,
  MigrationOptions,
  runMigrations,
} from './migrations/runner';
import {MySequence} from './sequence';
import {BcryptHasher} from './services/hash.password.bcryptjs';
import {JWTService} from './services/jwt-service';
import {DeprecatedSpecEnhancer} from './services/deprecated-spec.enhancer';
import {SecuritySpecEnhancer} from './services/jwt-spec.enhancer';
import {MyUserService} from './services/user-service';
import {rejectOperatorKeys} from './utils/misc';
import {startWebsocket} from './utils/websocket';
import * as crypto from 'crypto';

import {toInterceptor} from '@loopback/rest';
import passport from 'passport';
import {OIDCAuthentication} from './authentication-strategies';
import {UserServiceBindings} from './keys';

import {ExpressRequestHandlersProvider} from './express-handlers/middleware-sequence';
import {CreateFunctionalAccountsObserver} from './observers';

export {ApplicationConfig};

/**
 * Information from package.json
 */
export interface PackageInfo {
  name: string;
  version: string;
  description: string;
}
export const PackageKey = BindingKey.create<PackageInfo>('application.package');

const pkg: PackageInfo = require('../package.json');

@model()
export class NewUser extends User {
  @property({
    type: 'string',
    required: true,
  })
  password: string;
}

export interface SciLogApplicationConfig extends ApplicationConfig {
  /** Defaults to MIGRATION_MODE, then auto. */
  migrationMode?: 'auto' | 'all' | 'skip' | 'manual';
}

export class SciLogDbApplication extends BootMixin(
  ServiceMixin(RepositoryMixin(RestApplication)),
) {
  constructor(options: SciLogApplicationConfig = {}) {
    super(options);

    // Bind authentication component related elements
    this.component(AuthenticationComponent);
    this.component(JWTAuthenticationComponent);
    this.component(AuthorizationComponent);
    this.setUpBindings();

    // Set up the custom sequence
    this.sequence(MySequence);

    // Customize @loopback/rest-explorer configuration here
    this.configure(RestExplorerBindings.COMPONENT).to({
      path: '/explorer',
    });
    this.component(RestExplorerComponent);

    this.projectRoot = __dirname;
    // Customize @loopback/boot Booter Conventions here
    this.bootOptions = {
      controllers: {
        // Customize ControllerBooter Conventions here
        dirs: ['controllers'],
        extensions: ['.controller.js'],
        nested: true,
      },
    };
    // Bind datasource
    // TODO still needed ? this.dataSource(MongoDataSource, UserServiceBindings.DATASOURCE_NAME);
  }

  setUpBindings(): void {
    // Bind package.json to the application context
    this.bind(PackageKey).to(pkg);

    // // Bind bcrypt hash services
    this.bind(PasswordHasherBindings.ROUNDS).to(10);
    this.bind(PasswordHasherBindings.PASSWORD_HASHER).toClass(BcryptHasher);
    this.bind(TokenServiceBindings.TOKEN_SERVICE).toClass(JWTService);
    if (process.env.JWT_ACCESS_TOKEN_EXPIRES_IN)
      this.bind(TokenServiceBindings.TOKEN_EXPIRES_IN).to(
        process.env.JWT_ACCESS_TOKEN_EXPIRES_IN,
      );
    this.bind(TokenServiceBindings.TOKEN_SECRET).to(
      (process.env.JWT_SECRET as string) ??
        crypto.randomBytes(12).toString('hex'),
    );
    if (this.options.sessionSecret)
      this.bind(SESSION_SECRET).to(this.options.sessionSecret);
    this.bind(UserServiceBindings.USER_SERVICE).toClass(MyUserService);

    this.add(createBindingFromClass(SecuritySpecEnhancer));
    this.add(createBindingFromClass(DeprecatedSpecEnhancer));

    // Bind datasource config
    this.configureDatasourceFromFile(
      '../datasource.json',
      'datasources.config.mongo',
    );
    this.bind(RestBindings.REQUEST_BODY_PARSER_OPTIONS).to({
      json: {reviver: rejectOperatorKeys},
    });

    this.bind('middleware.sequence')
      .toProvider(ExpressRequestHandlersProvider)
      .inScope(BindingScope.SINGLETON);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    passport.serializeUser(function (user: any, done) {
      done(null, user);
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    passport.deserializeUser(function (user: any, done) {
      done(null, user);
    });

    // LoopBack 4 style authentication strategies

    // Express style middleware interceptors
    if (this.options.oidcOptions) {
      this.bind('oidcOptions').to(this.options.oidcOptions);
      registerAuthenticationStrategy(this, OIDCAuthentication);
      this.add(createBindingFromClass(OIDCAuthentication));
      this.bind('passport-init-mw').to(
        toInterceptor(passport.initialize() as ExpressRequestHandler),
      );
      this.bind('passport-session-mw').to(toInterceptor(passport.session()));
      // passport regenerates the session on login; keepSessionInfo keeps the
      // returnUrl saved by the login route for the callback
      this.bind('passport-oidc').to(
        toInterceptor(
          passport.authenticate('openidconnect', {keepSessionInfo: true}),
        ),
      );
    }
  }

  configureDatasourceFromFile(
    datasourceFile: string,
    datasourceConfigBindingKey: string,
  ): void {
    try {
      const mongoConfig: AnyObject = require(datasourceFile);
      this.bind(datasourceConfigBindingKey).to(mongoConfig);
    } catch {
      console.debug('missing datasource config file, applying defaults');
    }
  }

  // Unfortunately, TypeScript does not allow overriding methods inherited
  // from mapped types. https://github.com/microsoft/TypeScript/issues/38496
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  async start(): Promise<void> {
    // checked here, not in the constructor, as the openapi-spec and migrate
    // scripts create the app without serving requests
    if (!this.isBound(SESSION_SECRET)) {
      throw new Error('SESSION_SECRET must be set to sign session cookies');
    }
    const mode =
      this.options.migrationMode ?? process.env.MIGRATION_MODE ?? 'auto';
    switch (mode) {
      case 'manual':
        await checkMigrations(await this.migrationDatabase());
        break;
      case 'auto':
      case 'all':
        await this.migrateSchema({guardBreaking: mode === 'auto'});
        break;
      case 'skip':
        console.warn(
          'Skipping database migration checks (migrationMode=skip).',
        );
        break;
      default:
        throw new Error(
          `Invalid migrationMode "${mode}". Expected auto, all, manual or skip.`,
        );
    }
    return super.start();
  }

  async startWebsocket(): Promise<void> {
    return startWebsocket(this);
  }

  private async migrationDatabase(): Promise<Db> {
    const source = await this.get<MongoDataSource>('datasources.mongo');
    await source.connect();
    return source.connector!.db;
  }

  async migrateSchema(
    options: SchemaMigrationOptions & MigrationOptions = {},
  ): Promise<void> {
    const db = await this.migrationDatabase();
    await runMigrations(
      db,
      async () => {
        // Functional account groups can change after the last numbered migration.
        const observer = await this.get<CreateFunctionalAccountsObserver>(
          'lifeCycleObservers.CreateFunctionalAccountsObserver',
        );
        await observer.migrateUnxGroup();
        await super.migrateSchema(options);
      },
      options,
    );
  }
}

import {DefaultCrudRepository, juggler, Model} from '@loopback/repository';
import {View, ViewRelations} from '../models';
import {MongoDataSource} from '../datasources';
import {inject} from '@loopback/core';
import {validateViewConfiguration} from '../utils/view-configuration';

export class ViewRepository extends DefaultCrudRepository<
  View,
  typeof View.prototype.id,
  ViewRelations
> {
  constructor(@inject('datasources.mongo') dataSource: MongoDataSource) {
    super(View, dataSource);
  }

  protected override definePersistedModel(
    entityClass: typeof Model,
  ): typeof juggler.PersistedModel {
    const modelClass = super.definePersistedModel(entityClass);
    modelClass.observe('before save', async ctx => {
      validateViewConfiguration(ctx.data ?? ctx.instance);
    });
    return modelClass;
  }
}

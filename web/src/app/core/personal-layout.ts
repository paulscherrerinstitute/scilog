import { firstValueFrom } from 'rxjs';
import { computed, signal, Signal } from '@angular/core';
import { WidgetConfig } from '@model/config';
import { Views, viewConfig } from '@model/views';
import { LatestState, withPersistence } from './latest-state';
import { ViewDataService } from './remote-data.service';
import { UserPreferencesService } from './user-preferences.service';

/** A visit has its own writer. Only an unsaved snapshot carries across visits. */
export class PersonalLayout {
  readonly writer: LatestState<viewConfig>;
  readonly view: Signal<Views | undefined>;
  readonly restored: boolean;
  private readonly owner = signal<string | undefined>(undefined);
  private readonly targets = signal(new Map<string, Views>());
  private readonly target = computed(() => this.targets().get(this.owner()));
  private checkBeforeCreate = false;

  constructor(
    readonly parentId: string,
    private readonly api: ViewDataService,
    private readonly preferences: UserPreferencesService,
    local: Views[],
    previous: PersonalLayout | undefined,
    private readonly activeSession: () => boolean,
  ) {
    this.owner.set(preferences.userInfo.username);
    this.indexPersonalViews(local);
    this.restored =
      !!previous?.writer.dirty() && (!previous.owner() || previous.owner() === this.owner());
    this.checkBeforeCreate = this.restored && !this.target()?.id;
    const personal = withPersistence<Views | undefined, viewConfig>(this.target, {
      save: (widgets) => this.persist(widgets),
      apply: (target, widgets) => ({ ...target, ...this.record(widgets) }),
      previous: this.restored ? previous.writer : undefined,
    });
    this.writer = personal.writer;
    this.view = personal.value;
  }

  /** Construct a detached default layout without writing it to the server. */
  template(widgets: WidgetConfig[]): Views {
    return this.record({ widgetConfig: structuredClone(widgets), isTemplate: true });
  }

  private record(configuration: viewConfig): Views {
    return {
      name: this.owner() ? this.owner() + '_personal' : 'Personal',
      ownerGroup: this.owner(),
      parentId: this.parentId,
      snippetType: 'view',
      configuration,
    };
  }

  // The profile can arrive after the views. Retain only possible personal targets.
  private indexPersonalViews(views: Views[]): void {
    const targets = new Map<string, Views>();
    for (const v of views) {
      if (v.parentId === this.parentId && v.ownerGroup && v.name === v.ownerGroup + '_personal') {
        targets.set(v.ownerGroup, v);
      }
    }
    this.targets.set(targets);
  }

  private assertOwner(): void {
    if (
      !this.activeSession() ||
      !this.owner() ||
      this.owner() !== this.preferences.userInfo.username
    ) {
      throw new Error('Cannot save a layout without its owner');
    }
  }

  private async persist(configuration: viewConfig): Promise<void> {
    if (!this.activeSession()) return;
    if (!this.owner()) {
      await this.preferences.ensureUserInfo();
      this.owner.set(this.preferences.userInfo.username);
      this.checkBeforeCreate = !this.target()?.id;
    }
    this.assertOwner();
    if (this.checkBeforeCreate) {
      const local = await firstValueFrom(this.api.getViews$(this.parentId));
      this.assertOwner();
      this.indexPersonalViews(local);
    }
    const id = this.target()?.id;
    if (id) {
      this.checkBeforeCreate = false;
      await this.api.patchView({ configuration }, id);
      return;
    }
    // A lost creation response must be reconciled before another POST.
    this.checkBeforeCreate = true;
    const created = await this.api.postView(this.record(configuration));
    if (!created?.id) throw new Error('Missing personal view ID');
    this.checkBeforeCreate = false;
    this.targets.set(new Map([[this.owner(), created]]));
  }
}

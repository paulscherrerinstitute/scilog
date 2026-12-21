export type WidgetType = 'logbook' | 'tasks' | 'snippetViewer' | 'scicatViewer';

export interface TagCondition {
  mode: 'any' | 'all' | 'none' | 'exactlyOne';
  tags: string[];
}

export interface WidgetConfig {
  id?: string;
  config: WidgetItemConfig;
}

export interface WidgetItemConfig {
  general: {
    type?: string;
    title?: string;
    readonly?: boolean;
  };
  filter: {
    targetId?: string;
    additionalLogbooks?: string[];
    tagConditions?: TagCondition[];
    /**
     * Tags picked in a feed, never saved. An entry must carry all of them; its comments and
     * quotes come with it whatever their own tags are.
     */
    entryTags?: string[];
    /** Legacy views store a single inclusion and exclusion group. */
    tags?: string[];
    excludeTags?: string[];
    ownerGroup?: string;
    accessGroups?: string[];
    snippetType?: string[];
  };
  view: {
    order?: string[];
    hideMetadata?: boolean;
    showSnippetHeader?: boolean;
  };
}

// export interface UserConfig {
//     username: string,
//     userIcon: string | ArrayBuffer,
//     colorTheme?: string,
// }

export interface CollectionConfig {
  name: string;
  description?: string;
  thumbnail?: string;
  filter: any;
}

export interface UserPreferences {
  id?: string;
  userId?: string;
  collections?: CollectionConfig[];
  icon?: string;
}

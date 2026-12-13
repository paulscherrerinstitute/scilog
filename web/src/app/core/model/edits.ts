import { Basesnippets } from './basesnippets';

/** Server identity of the heartbeat created by one editor request. */
export interface EditMarker {
  markerId: string;
}

export interface Edits extends Basesnippets {
  toDelete?: boolean;
}

/** Order release markers and heartbeats alike, even when a snapshot arrives out of order. */
export function latestEdit(children?: readonly Edits[]): Edits | undefined {
  let latest: Edits | undefined;
  let time = 0;
  for (const child of children ?? []) {
    if (child.snippetType !== 'edit') continue;
    const created = Date.parse(child.createdAt) || 0;
    if (!latest || created > time || (created === time && child.id > latest.id)) {
      latest = child;
      time = created;
    }
  }
  return latest;
}

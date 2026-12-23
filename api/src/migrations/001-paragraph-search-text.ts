/**
 * Search uses `htmlTextcontent` to match plain text. Older snippets may
 * contain only HTML, so searches can miss text split by tags or encoded
 * as HTML entities.
 *
 * For each snippet with a string `textcontent` and missing or null
 * `htmlTextcontent`, parse the HTML and store its nonempty text content.
 * Preserve the original HTML, author and edit timestamps.
 */

import {JSDOM} from 'jsdom';
import {Db} from 'mongodb';
import type {Migration} from './migration';
import {planUpdates} from './apply-updates';

export default class ParagraphSearchTextMigration implements Migration {
  readonly breaking = false;

  wouldChange(db: Db): Promise<boolean> {
    return this.plan(db).wouldChange();
  }

  migrate(db: Db): Promise<number> {
    return this.plan(db).apply();
  }

  private plan(db: Db) {
    const snippets = db.collection('Basesnippet');
    const cursor = snippets.find(
      {htmlTextcontent: null, textcontent: {$type: 'string'}},
      {projection: {textcontent: 1}},
    );
    // Bypass the normal edit hooks to preserve authorship and timestamps.
    return planUpdates(cursor, snippets, ({_id, textcontent}) => {
      const text = JSDOM.fragment(textcontent).textContent;
      if (!text) return;
      return {
        filter: {_id, textcontent, htmlTextcontent: null},
        update: {$set: {htmlTextcontent: text}},
      };
    });
  }
}

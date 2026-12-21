import { type Editor, EmojiMention, Plugin } from 'ckeditor5';

export class EmojiSuggestions extends Plugin {
  static get requires() {
    return [EmojiMention] as const;
  }

  constructor(editor: Editor) {
    super(editor);

    // EmojiMention registers its feed during construction. Wrap it before MentionUI.init().
    const feeds = editor.config.get('mention.feeds');
    const emoji = feeds?.find(({ marker }) => marker === ':');
    if (!feeds || !emoji || typeof emoji.feed !== 'function') return;

    const search = emoji.feed;
    emoji.minimumCharacters = 2;
    emoji.feed = async (query) => {
      if (!/^\p{L}/u.test(query)) return [];

      // Hint and picker actions have no insertable text. Alone they would capture Enter.
      const items = await search.call(editor, query);
      return items.some((item) => typeof item === 'string' || item.text) ? items : [];
    };
    editor.config.set('mention.feeds', feeds);
  }
}

import {
  ContextualBalloon,
  type ContextualBalloonGetPositionOptionsEvent,
  type DomOptimalPositionOptions,
  MentionsView,
  Plugin,
} from 'ckeditor5';

export class MentionPosition extends Plugin {
  static get requires() {
    return [ContextualBalloon] as const;
  }

  init() {
    const balloon = this.editor.plugins.get(ContextualBalloon);
    let positions: DomOptimalPositionOptions['positions'] | undefined;

    this.listenTo<ContextualBalloonGetPositionOptionsEvent>(
      balloon,
      'getPositionOptions',
      (event) => {
        const options = event.return;
        if (!(balloon.visibleView instanceof MentionsView) || !options?.positions) return;

        // CKEditor locks later results to the side chosen for the first results.
        // Keep both sides available and fit the list to the viewport, not the short editor.
        if (options.positions.length > 1) positions = options.positions;
        event.return = {
          ...options,
          positions: positions ?? options.positions,
          limiter: null,
          fitInViewport: true,
        };
      },
      { priority: 'low' },
    );
  }
}

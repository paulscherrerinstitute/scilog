import { parseInertHtml } from './parse-inert-html';

describe('parseInertHtml', () => {
  it('keeps leading whitespace and elements that belong in the head', () => {
    const html = '\n<style>p { color: red; }</style><p>text</p>';

    expect(parseInertHtml(html).innerHTML).toEqual(html);
  });

  it('returns an empty container for undefined', () => {
    expect(parseInertHtml(undefined).innerHTML).toEqual('');
  });
});

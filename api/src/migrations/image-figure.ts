// Walk ancestors instead of using closest(). With one shared DOMParser,
// jsdom's selector engine adds window listeners for each parsed document.
export function imageFigure(img: HTMLImageElement): HTMLElement | undefined {
  for (let el = img.parentElement; el; el = el.parentElement) {
    if (el.localName === 'figure' && el.classList.contains('image')) return el;
  }
  return undefined;
}

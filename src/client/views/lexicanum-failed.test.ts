// The Lexicanum that did not load (#718): the text, the button, and the button
// loads the page again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showLoadFailed } from './lexicanum-failed.ts';

/** The part of an element the view uses. */
class Piece {
  className = '';
  type = '';
  textContent = '';
  readonly attrs: Record<string, string> = {};
  readonly children: Piece[] = [];
  readonly listeners = new Map<string, () => void>();
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  append(...pieces: Piece[]): void {
    this.children.push(...pieces);
  }
  replaceChildren(...pieces: Piece[]): void {
    this.children.length = 0;
    this.children.push(...pieces);
  }
  addEventListener(name: string, listener: () => void): void {
    this.listeners.set(name, listener);
  }
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => new Piece() });
});
afterEach(() => vi.unstubAllGlobals());

describe('the Lexicanum that did not load', () => {
  it('replaces „Lade …“ by the text and a button, and says it as an alert', () => {
    const target = new Piece();
    target.append(new Piece());
    showLoadFailed(target as unknown as HTMLElement, vi.fn());
    expect(target.children).toHaveLength(1);
    const [notice] = target.children;
    expect(notice!.attrs.role).toBe('alert');
    const [text, button] = notice!.children;
    expect(text!.textContent).toBe(
      'Das Lexicanum konnte nicht geladen werden.',
    );
    expect(button!.textContent).toBe('Erneut versuchen');
    expect(button!.type).toBe('button');
  });

  it('loads the page again when the button is pressed, and not before', () => {
    const reload = vi.fn();
    const target = new Piece();
    showLoadFailed(target as unknown as HTMLElement, reload);
    expect(reload).not.toHaveBeenCalled();
    target.children[0]!.children[1]!.listeners.get('click')!();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

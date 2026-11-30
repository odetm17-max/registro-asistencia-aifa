import { describe, expect, it, vi } from 'vitest';
import { openNativePicker } from './nativePicker';

function fieldWith(input: Partial<HTMLInputElement> | null) {
  return { querySelector: vi.fn(() => input) };
}

describe('openNativePicker', () => {
  it('opens the native picker when clicking anywhere in the field', () => {
    const showPicker = vi.fn();
    const container = fieldWith({ showPicker, disabled: false, readOnly: false });

    expect(openNativePicker({ target: { tagName: 'DIV' } as never, currentTarget: container as never })).toBe(true);
    expect(container.querySelector).toHaveBeenCalledWith(expect.stringContaining('input[type="date"]'));
    expect(showPicker).toHaveBeenCalledOnce();
  });

  it('ignores the label click (the browser forwards it to the input as a second click)', () => {
    const showPicker = vi.fn();
    const container = fieldWith({ showPicker });

    expect(openNativePicker({ target: { tagName: 'LABEL' } as never, currentTarget: container as never })).toBe(false);
    expect(showPicker).not.toHaveBeenCalled();
  });

  it('is safe when showPicker is unsupported, throws, or the field is disabled', () => {
    const target = { tagName: 'INPUT' } as never;
    expect(openNativePicker({ target, currentTarget: fieldWith({}) as never })).toBe(false);
    expect(
      openNativePicker({
        target,
        currentTarget: fieldWith({
          showPicker: () => {
            throw new DOMException('Requires user activation', 'NotAllowedError');
          },
        }) as never,
      }),
    ).toBe(false);
    const showPicker = vi.fn();
    expect(openNativePicker({ target, currentTarget: fieldWith({ showPicker, disabled: true }) as never })).toBe(false);
    expect(showPicker).not.toHaveBeenCalled();
    expect(openNativePicker({ target, currentTarget: fieldWith(null) as never })).toBe(false);
  });
});

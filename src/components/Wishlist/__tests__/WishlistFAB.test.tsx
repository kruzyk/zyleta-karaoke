import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WishlistFAB } from '../WishlistFAB';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
  }),
}));

function renderFab() {
  const onOpen = vi.fn();
  const onPositionChange = vi.fn();
  render(
    <WishlistFAB
      count={2}
      position={{ x: 100, y: 100 }}
      onOpen={onOpen}
      onPositionChange={onPositionChange}
    />,
  );
  return { onOpen, onPositionChange, fab: screen.getByRole('button') };
}

function dragFab(fab: HTMLElement, dx: number, dy: number) {
  fireEvent.pointerDown(fab, { pointerId: 1, clientX: 150, clientY: 150, buttons: 1 });
  fireEvent.pointerMove(fab, { pointerId: 1, clientX: 150 + dx, clientY: 150 + dy, buttons: 1 });
  fireEvent.pointerUp(fab, { pointerId: 1, clientX: 150 + dx, clientY: 150 + dy });
  fireEvent.click(fab);
}

describe('WishlistFAB — activation', () => {
  it('opens once on a pointer click', async () => {
    const { onOpen, fab } = renderFab();

    await userEvent.setup().click(fab);

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])('opens on keyboard %s', async (_name, keys) => {
    const { onOpen, fab } = renderFab();
    fab.focus();

    await userEvent.setup().keyboard(keys);

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('does not open after a pointer drag and saves the new position', () => {
    const { onOpen, onPositionChange, fab } = renderFab();

    dragFab(fab, 40, 30);

    expect(onOpen).not.toHaveBeenCalled();
    expect(onPositionChange).toHaveBeenCalledWith(140, 130);
  });

  it('opens on the next click after a drag', () => {
    const { onOpen, fab } = renderFab();

    dragFab(fab, 40, 30);
    fireEvent.click(fab);

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('still opens after a tiny pointer movement below the drag threshold', () => {
    const { onOpen, onPositionChange, fab } = renderFab();

    dragFab(fab, 2, 1);

    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onPositionChange).not.toHaveBeenCalled();
  });
});

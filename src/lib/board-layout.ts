/**
 * Height of a column board (applications, housing): the board keeps a fixed height and each column scrolls on its own.
 *
 * - When the space left under what sits above the board (title, filters) is large enough, the board fills it: on a
 *   computer, the page itself no longer scrolls.
 * - Otherwise (a phone, a short window), the board takes the whole screen between the top bar and the chat bar: the page
 *   scrolls a little to reach it, then the columns scroll on their own.
 *
 * All values are in CSS pixels. `top` is the board's top edge in page coordinates, `header` the sticky top bar, `after`
 * what the page shows under the board (bottom padding, chat bar).
 */
export interface BoardSpace {
  viewport: number;
  top: number;
  header: number;
  after: number;
}

/** Below this share of the full screen, the room left under the filters is too small to work in. */
export const BOARD_FILL_RATIO = 0.5;
export const BOARD_MIN_HEIGHT = 320;
/** The chat bar counts for its resting size only: an open conversation floats over the page like everywhere else. */
export const BOARD_DOCK_MAX = 200;

export function boardHeight({ viewport, top, header, after }: BoardSpace, min = BOARD_MIN_HEIGHT): number {
  const full = viewport - header - after;
  const below = viewport - top - after;
  const height = below >= full * BOARD_FILL_RATIO ? below : full;
  return Math.max(min, Math.floor(height));
}

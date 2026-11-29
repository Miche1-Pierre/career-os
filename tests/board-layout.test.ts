import { describe, expect, it } from "vitest";
import { BOARD_MIN_HEIGHT, boardHeight } from "@/lib/board-layout";

describe("column board height", () => {
  it("fills the room left under the filters on a computer (the page does not scroll)", () => {
    // 850 px window, 56 px top bar, board starting at 248 px, 32 px padding + 98 px chat bar under it.
    expect(boardHeight({ viewport: 850, top: 248, header: 56, after: 130 })).toBe(472);
  });

  it("takes the whole screen between the top bar and the chat bar when the filters leave too little room", () => {
    // Phone: the filters push the board far down; the page scrolls to it, then the board fills the screen.
    expect(boardHeight({ viewport: 812, top: 470, header: 56, after: 134 })).toBe(622);
  });

  it("switches at half of the full screen", () => {
    const full = 1000 - 50 - 50; // 900
    expect(boardHeight({ viewport: 1000, top: 1000 - 50 - full / 2, header: 50, after: 50 })).toBe(450);
    expect(boardHeight({ viewport: 1000, top: 1000 - 50 - full / 2 + 1, header: 50, after: 50 })).toBe(900);
  });

  it("never goes below a usable height on a tiny window", () => {
    expect(boardHeight({ viewport: 300, top: 200, header: 56, after: 120 })).toBe(BOARD_MIN_HEIGHT);
  });

  it("rounds down to whole pixels", () => {
    expect(boardHeight({ viewport: 850.6, top: 247.97, header: 56, after: 130.2 })).toBe(472);
  });
});

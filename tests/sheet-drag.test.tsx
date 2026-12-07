import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, test, vi } from "vitest";
import { useSheetDrag } from "../src/ui/hooks/useSheetDrag";

/**
 * The hook reads the width of the closest `.app` container on every
 * pointerdown. happy-dom reports 0 for `clientWidth`, which counts as the
 * mobile layout; the desktop test widens the container explicitly.
 */
const Harness = ({ onClose }: { onClose: () => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  useSheetDrag(ref, onClose);
  return (
    <div className="app" data-testid="app">
      <div ref={ref} data-testid="sheet">
        <div data-sheet-grab>grab</div>
        <div data-testid="content">content</div>
      </div>
    </div>
  );
};

/** A ref that never attaches exercises the hook's missing-element guard. */
const Detached = () => {
  const ref = useRef<HTMLDivElement>(null);
  useSheetDrag(ref, () => undefined);
  return null;
};

const grab = (): HTMLElement => screen.getByText("grab");
const sheet = (): HTMLElement => screen.getByTestId("sheet");
const app = (): HTMLElement => screen.getByTestId("app");
const setAppWidth = (width: number): void => {
  Object.defineProperty(app(), "clientWidth", {
    configurable: true,
    value: width,
  });
};

const down = (clientY: number, init: PointerEventInit = {}): void => {
  fireEvent.pointerDown(grab(), {
    button: 0,
    pointerType: "mouse",
    clientY,
    ...init,
  });
};

const move = (clientY: number, pointerType = "mouse"): void => {
  fireEvent.pointerMove(window, { clientY, pointerType });
};

const up = (clientY: number, pointerType = "mouse"): void => {
  fireEvent.pointerUp(window, { clientY, pointerType });
};

const cancel = (clientY: number, pointerType = "mouse"): void => {
  fireEvent.pointerCancel(window, { clientY, pointerType });
};

describe("useSheetDrag", () => {
  test("a 120 px drag closes and resets the style", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    down(100);
    move(220);

    expect(sheet().style.transform).toBe("translateY(120px)");
    expect(sheet().style.transition).toBe("none");

    up(220);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(sheet().style.transform).toBe("");
    expect(sheet().style.transition).toBe("");
  });

  test("a 40 px pull snaps back without closing", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    down(100);
    move(140);
    expect(sheet().style.transform).toBe("translateY(40px)");

    up(140);

    expect(onClose).not.toHaveBeenCalled();
    expect(sheet().style.transform).toBe("");
  });

  test("pointercancel resets the pull without closing", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    down(100);
    move(160);
    expect(sheet().style.transform).toBe("translateY(60px)");

    cancel(160);

    expect(onClose).not.toHaveBeenCalled();
    expect(sheet().style.transform).toBe("");
    expect(sheet().style.transition).toBe("");
  });

  test("pointercancel resets a long pull without closing", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    down(100);
    move(220);
    expect(sheet().style.transform).toBe("translateY(120px)");

    cancel(220);

    expect(onClose).not.toHaveBeenCalled();
    expect(sheet().style.transform).toBe("");
    expect(sheet().style.transition).toBe("");
  });

  test("a right-button pointerdown is ignored", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    down(100, { button: 2 });
    move(220);
    expect(sheet().style.transform).toBe("");

    up(220);
    expect(onClose).not.toHaveBeenCalled();
  });

  test("desktop container widths ignore the drag", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    setAppWidth(1000);

    down(100);
    move(220);
    expect(sheet().style.transform).toBe("");

    up(220);
    expect(onClose).not.toHaveBeenCalled();
  });

  test("touch pointers drag the sheet", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    down(100, { pointerType: "touch" });
    move(220, "touch");
    expect(sheet().style.transform).toBe("translateY(120px)");

    up(220, "touch");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("unmounting mid-drag resets and detaches listeners", () => {
    const onClose = vi.fn();
    const { unmount } = render(<Harness onClose={onClose} />);
    const element = sheet();

    down(100);
    move(160);
    expect(element.style.transform).toBe("translateY(60px)");

    unmount();

    expect(element.style.transform).toBe("");
    expect(element.style.transition).toBe("");

    expect(() => move(300)).not.toThrow();
    expect(onClose).not.toHaveBeenCalled();
    expect(element.style.transform).toBe("");
  });

  test("a pointerdown on sheet content is ignored", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    fireEvent.pointerDown(screen.getByTestId("content"), {
      button: 0,
      pointerType: "mouse",
      clientY: 100,
    });
    move(220);
    expect(sheet().style.transform).toBe("");

    up(220);
    expect(onClose).not.toHaveBeenCalled();
  });

  test("an upward move clamps the offset at zero", () => {
    render(<Harness onClose={vi.fn()} />);

    down(200);
    move(150);
    expect(sheet().style.transform).toBe("translateY(0px)");

    up(150);
    expect(sheet().style.transform).toBe("");
  });

  test("a second pointerdown restarts the drag", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    down(100);
    move(160);
    expect(sheet().style.transform).toBe("translateY(60px)");

    down(300);
    move(320);
    expect(sheet().style.transform).toBe("translateY(20px)");

    up(320);
    expect(onClose).not.toHaveBeenCalled();
  });

  test("a new close callback does not interrupt the drag", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<Harness onClose={first} />);

    down(100);
    move(220);
    rerender(<Harness onClose={second} />);
    expect(sheet().style.transform).toBe("translateY(120px)");

    up(220);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  test("a missing sheet element is a no-op", () => {
    expect(() => render(<Detached />)).not.toThrow();
  });
});

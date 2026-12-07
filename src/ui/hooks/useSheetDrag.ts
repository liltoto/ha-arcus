import { useEffect, useRef, type RefObject } from "react";

/**
 * The sheet is a bottom sheet while its card container is below the desktop
 * breakpoint. Reading `.app`'s width keeps this in sync with the sheet's
 * `@container arcus` styles; the browser viewport can be much wider than the
 * card.
 */
const isMobileSheet = (sheet: HTMLElement): boolean => {
  const container = sheet.closest(".app");
  const width =
    container instanceof HTMLElement
      ? container.clientWidth
      : typeof window !== "undefined"
        ? window.innerWidth
        : 0;
  return width < 900;
};

/**
 * Drag the mobile sheet down by its grab handle. The sheet follows the
 * pointer and dismisses after a 100 px pull; a shorter pull snaps back.
 *
 * The pointer is captured on the handle so the gesture survives leaving the
 * card, while the movement listeners stay on the window: captured events are
 * retargeted to the handle but still bubble, so one listener set covers both
 * captured and uncaptured pointers. The close callback is kept in a ref so a
 * Home Assistant state push does not tear down an in-flight drag.
 */
export const useSheetDrag = (
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
): void => {
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const sheet = ref.current;
    if (!sheet) return;

    let stopDrag: (() => void) | null = null;

    const start = (event: PointerEvent): void => {
      const target = event.target as Element | null;
      const handle = target?.closest?.(
        "[data-sheet-grab]",
      ) as HTMLElement | null;
      if (!handle) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (!isMobileSheet(sheet)) return;

      stopDrag?.();

      const startY = event.clientY;
      let dy = 0;
      let finished = false;

      try {
        handle.setPointerCapture(event.pointerId);
      } catch {
        /* happy-dom and some embedded browsers do not implement capture. */
      }

      const reset = (): void => {
        sheet.style.transition = "";
        sheet.style.transform = "";
      };

      const finish = (commit: boolean): void => {
        if (finished) return;
        finished = true;
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        handle.removeEventListener("lostpointercapture", cancel);
        if (handle.hasPointerCapture?.(event.pointerId)) {
          handle.releasePointerCapture(event.pointerId);
        }
        reset();
        stopDrag = null;
        if (commit && dy > 100) closeRef.current();
      };

      const move = (moveEvent: PointerEvent): void => {
        dy = Math.max(0, moveEvent.clientY - startY);
        sheet.style.transform = `translateY(${dy}px)`;
      };

      const up = (): void => finish(true);
      const cancel = (): void => finish(false);

      sheet.style.transition = "none";
      window.addEventListener("pointermove", move, { passive: true });
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
      handle.addEventListener("lostpointercapture", cancel);
      stopDrag = () => finish(false);
    };

    sheet.addEventListener("pointerdown", start);
    return () => {
      sheet.removeEventListener("pointerdown", start);
      stopDrag?.();
    };
  }, [ref]);
};

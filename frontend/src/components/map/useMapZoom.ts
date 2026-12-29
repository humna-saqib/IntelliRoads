import { useCallback, useEffect, useRef, useState } from 'react';

export const MIN_ZOOM = 0.75;
export const MAX_ZOOM = 4;
const STEP = 1.4;
const ARROW = 60; // screen px per arrow key press
// Movement from the press below this is still a click or tap. A finger wobbles more than a mouse.
const MOUSE_SLOP = 5;
const TOUCH_SLOP = 12;

export interface Zoom { k: number; x: number; y: number } // size, and how far the picture is moved in px

export interface ZoomArea {
  cx: number; // centre of the part of the map nothing covers
  cy: number;
  width: number;
  height: number;
  unit: number; // px per metre at normal size; it changes when the map is resized
  following: boolean; // the camera stays on the ambulance, so there is no moving by hand
}

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
const isZoomed = (k: number) => k > 1.001;

// The offset is stored in units of the fit scale, so a resize keeps the same place in view.
const toPx = ({ k, x, y }: Zoom, { unit }: ZoomArea): Zoom => ({ k, x: x * unit, y: y * unit });
const toStored = ({ k, x, y }: Zoom, { unit }: ZoomArea): Zoom => ({ k, x: x / unit, y: y / unit });

/** Keeps the size within limits and the picture from being moved off the screen. */
function limit({ k, x, y }: Zoom, { width, height, following }: ZoomArea): Zoom {
  const size = clamp(k, MIN_ZOOM, MAX_ZOOM);
  if (following || !isZoomed(size)) return { k: size, x: 0, y: 0 };
  const mx = ((size - 1) * width) / 2;
  const my = ((size - 1) * height) / 2;
  return { k: size, x: clamp(x, -mx, mx), y: clamp(y, -my, my) };
}

/**
 * Zoom and drag for the map: buttons, ctrl or cmd with the wheel (a trackpad pinch), two finger
 * pinch, drag, double click and keys. A plain wheel or a one finger swipe still scrolls the page.
 * Maps that are given the same `shared` state move together.
 */
export function useMapZoom(
  box: React.RefObject<HTMLDivElement>,
  area: ZoomArea,
  shared?: [Zoom, React.Dispatch<React.SetStateAction<Zoom>>],
) {
  const own = useState<Zoom>({ k: 1, x: 0, y: 0 });
  const [zoom, setZoom] = shared ?? own;
  const [hint, setHint] = useState(false);
  const [dragging, setDragging] = useState(false);
  const areaRef = useRef(area);
  areaRef.current = area;
  const shown = limit(toPx(zoom, area), area);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  /** Resize by factor so the map point at `from` (box px) ends up at `to`. */
  const change = useCallback((factor: number, from?: [number, number], to = from, snap = false) => {
    setZoom((old) => {
      const a = areaRef.current;
      const was = limit(toPx(old, a), a);
      let k = clamp(was.k * factor, MIN_ZOOM, MAX_ZOOM);
      // Steps in and out land exactly on the normal size.
      if (snap && Math.abs(k - 1) < 0.08) k = 1;
      const r = k / was.k;
      const [fx, fy] = from ?? [a.cx + was.x, a.cy + was.y];
      const [tx, ty] = to ?? [fx, fy];
      // With no point given, the centre of the free area stays where it is.
      const next = from
        ? { k, x: tx - a.cx - r * (fx - a.cx - was.x), y: ty - a.cy - r * (fy - a.cy - was.y) }
        : { k, x: was.x * r, y: was.y * r };
      return toStored(limit(next, a), a);
    });
  }, []);

  const zoomIn = useCallback(() => change(STEP, undefined, undefined, true), [change]);
  const zoomOut = useCallback(() => change(1 / STEP, undefined, undefined, true), [change]);
  const reset = useCallback(() => setZoom({ k: 1, x: 0, y: 0 }), []);
  const move = useCallback((dx: number, dy: number) => {
    setZoom((old) => {
      const a = areaRef.current;
      const was = limit(toPx(old, a), a);
      return toStored(limit({ k: was.k, x: was.x + dx, y: was.y + dy }, a), a);
    });
  }, []);

  const local = (x: number, y: number): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    return [x - r.left, y - r.top];
  };

  // Wheel and touch listeners are added by hand: they must be able to cancel the default.
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    let timer = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) {
        // Left to the page, so it scrolls as usual.
        setHint(true);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setHint(false), 1600);
        return;
      }
      e.preventDefault();
      setHint(false);
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      change(Math.exp(-clamp(delta, -25, 25) * 0.01), local(e.clientX, e.clientY));
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1 && e.cancelable) e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchmove', onTouchMove);
    };
  }, [box, change]);

  const pointers = useRef(new Map<number, [number, number]>());
  const moved = useRef(false);
  const onControl = (target: EventTarget) => Boolean((target as Element).closest('[data-map-ui]'));

  const release = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (!pointers.current.size) setDragging(false);
  };

  const handlers = {
    onPointerDown(e: React.PointerEvent) {
      // Any new press is a new gesture, also on the buttons, so their click is not dropped.
      if (e.isPrimary) {
        pointers.current.clear();
        moved.current = false;
        setDragging(false);
      }
      if (e.button !== 0 || onControl(e.target)) return;
      pointers.current.set(e.pointerId, local(e.clientX, e.clientY));
      // A junction button keeps the pointer until it is clear this is a drag.
      if (!(e.target as Element).closest('button')) box.current!.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: React.PointerEvent) {
      const last = pointers.current.get(e.pointerId);
      if (!last) return;
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) {
        release(e);
        return;
      }
      const now = local(e.clientX, e.clientY);
      const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const before = Math.hypot(last[0] - other[0], last[1] - other[1]);
        const after = Math.hypot(now[0] - other[0], now[1] - other[1]);
        const mid = (q: [number, number]): [number, number] => [(q[0] + other[0]) / 2, (q[1] + other[1]) / 2];
        moved.current = true;
        if (before > 0) change(after / before, mid(last), mid(now));
      } else {
        const a = areaRef.current;
        if (a.following || !isZoomed(shownRef.current.k)) return;
        // Until the drag starts, last is the press point.
        const slop = e.pointerType === 'mouse' ? MOUSE_SLOP : TOUCH_SLOP;
        if (!dragging && Math.hypot(now[0] - last[0], now[1] - last[1]) < slop) return;
        if (!dragging) {
          box.current!.setPointerCapture(e.pointerId);
          setDragging(true);
          moved.current = true;
        }
        move(now[0] - last[0], now[1] - last[1]);
      }
      pointers.current.set(e.pointerId, now);
    },
    onPointerUp: release,
    onPointerCancel: release,
    // The click that ends a drag or a pinch must not open a junction.
    onClickCapture(e: React.MouseEvent) {
      if (moved.current && e.detail > 0) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    onDoubleClick(e: React.MouseEvent) {
      if (onControl(e.target) || (e.target as Element).closest('button')) return;
      change(STEP, local(e.clientX, e.clientY));
    },
    onKeyDown(e: React.KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest('[role="dialog"]')) return;
      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [ARROW, 0], ArrowRight: [-ARROW, 0], ArrowUp: [0, ARROW], ArrowDown: [0, -ARROW],
      };
      if (e.key === '+' || e.key === '=') zoomIn();
      else if (e.key === '-' || e.key === '_') zoomOut();
      else if (e.key === '0') reset();
      // Arrows scroll the page unless there is somewhere to move to.
      else if (arrows[e.key] && isZoomed(shownRef.current.k) && !areaRef.current.following) move(...arrows[e.key]);
      else return;
      e.preventDefault();
    },
  };

  const canDrag = isZoomed(shown.k) && !area.following;
  return { ...shown, canDrag, dragging, hint, zoomIn, zoomOut, reset, handlers };
}

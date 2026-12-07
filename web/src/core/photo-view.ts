import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { createTrackpadSwipe, isInteractiveWheelTarget, isTrackpadWheelEvent, type TrackpadSwipe, WHEEL_BURST_RESET_MS } from "./trackpad-swipe";

let scrollLocks = 0;
let restoreScroll: (() => void) | undefined;
const pendingScrolls = new Set<() => void>();

export function whenPageScrollUnlocked(scroll: () => void): () => void {
  if (scrollLocks === 0) {
    scroll();
    return () => {};
  }
  pendingScrolls.add(scroll);
  return () => { pendingScrolls.delete(scroll); };
}

export function usePageScrollLock(enabled = true) {
  useLayoutEffect(() => {
    if (!enabled) return;
    if (scrollLocks++ === 0) {
      const root = document.documentElement;
      const rootOverflow = root.style.overflow;
      const rootGutter = root.style.getPropertyValue("scrollbar-gutter");
      const { scrollX, scrollY } = window;
      if (window.innerWidth > root.clientWidth &&
        !getComputedStyle(root).getPropertyValue("scrollbar-gutter").includes("stable")) {
        root.style.setProperty("scrollbar-gutter", "stable");
      }
      // A body overflow lock would capture sticky headers in a non-scrolling ancestor.
      root.style.overflow = "hidden";
      restoreScroll = () => {
        root.style.overflow = rootOverflow;
        root.style.setProperty("scrollbar-gutter", rootGutter);
        window.scrollTo({ left: scrollX, top: scrollY, behavior: "instant" });
      };
    }
    return () => {
      // Overlapping dialogs and drawers share one saved page position.
      if (--scrollLocks === 0) {
        restoreScroll?.();
        restoreScroll = undefined;
        const scrolls = [...pendingScrolls];
        pendingScrolls.clear();
        for (const scroll of scrolls) scroll();
      }
    };
  }, [enabled]);
}

const compactQuery = window.matchMedia("(max-width: 900px)");
export function useCompactViewer() {
  return useSyncExternalStore(callback => {
    compactQuery.addEventListener("change", callback);
    return () => compactQuery.removeEventListener("change", callback);
  }, () => compactQuery.matches);
}

const compactShellQuery = window.matchMedia("(max-width: 900px)");
export function useCompactShell() {
  return useSyncExternalStore(callback => {
    compactShellQuery.addEventListener("change", callback);
    return () => compactShellQuery.removeEventListener("change", callback);
  }, () => compactShellQuery.matches);
}

export function zoomPhotoWithWheel(scale: number, event: WheelEvent, viewportHeight: number, maximum = 5) {
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportHeight : 1);
  return Math.max(1, Math.min(maximum, scale * Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.002))));
}

type PhotoPan = { x: number; y: number };
type PhotoView = { scale: number; pan: PhotoPan };
type PhotoGestureEvent = Event & { scale: number; clientX: number; clientY: number };

export function clampPhotoPan(pan: PhotoPan, scale: number, width: number, height: number, imageWidth = width, imageHeight = height): PhotoPan {
  if (scale <= 1.01) return { x: 0, y: 0 };
  const fit = imageWidth > 0 && imageHeight > 0 ? Math.min(width / imageWidth, height / imageHeight) : 1;
  // Keep the fitted photo area covered, allowing pan even on a letterboxed axis.
  const maxX = Math.max(0, imageWidth * fit * (scale - 1) / 2);
  const maxY = Math.max(0, imageHeight * fit * (scale - 1) / 2);
  return {
    x: Math.max(-maxX, Math.min(maxX, pan.x)),
    y: Math.max(-maxY, Math.min(maxY, pan.y)),
  };
}

export function usePhotoViewGestures({
  stageRef, scale, pan, enabled, navigationOnly = false, navigationKey, onChange, onNavigate, getViewport, imageSize, maximum = 5,
}: {
  stageRef: RefObject<HTMLElement | null>;
  scale: number;
  pan: PhotoPan;
  enabled: boolean;
  navigationOnly?: boolean;
  navigationKey?: string;
  onChange: (view: PhotoView) => void;
  onNavigate?: (direction: -1 | 1) => void;
  getViewport?: (target: Element) => HTMLElement | null;
  imageSize?: { width: number; height: number };
  maximum?: number;
}) {
  const viewRef = useRef<PhotoView>({ scale, pan });
  const wheelRef = useRef<{
    time: number; pinch: boolean; trackpad: boolean;
    action: "pan" | "navigate";
  } | null>(null);
  const swipeRef = useRef<TrackpadSwipe | null>(null);
  const safariRef = useRef<{ scale: number; viewport: HTMLElement } | null>(null);
  const safariUntilRef = useRef(0);
  const [active, setActive] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hasNavigation = !!onNavigate;
  const zoomed = scale > 1.01;

  useLayoutEffect(() => { viewRef.current = { scale, pan }; }, [scale, pan]);
  useLayoutEffect(() => { swipeRef.current?.cancel(); }, [enabled, navigationKey, navigationOnly, zoomed]);
  useLayoutEffect(() => {
    wheelRef.current = null;
    safariRef.current = null;
    safariUntilRef.current = 0;
    clearTimeout(idleTimer.current);
    setActive(false);
  }, [enabled, navigationKey, navigationOnly]);

  function markActive() {
    clearTimeout(idleTimer.current);
    setActive(true);
    idleTimer.current = setTimeout(() => setActive(false), 160);
  }

  function viewportFor(event: Event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!enabled || !target || isInteractiveWheelTarget(target)) return null;
    return getViewport ? getViewport(target) : stageRef.current;
  }

  function changeView(view: PhotoView) {
    // Wheel bursts can arrive before React commits the previous frame.
    viewRef.current = view;
    onChange(view);
    markActive();
  }

  function zoomAt(nextScale: number, viewport: HTMLElement, clientX: number, clientY: number) {
    const previous = viewRef.current;
    const rect = viewport.getBoundingClientRect();
    const x = Number.isFinite(clientX) && clientX >= rect.left && clientX <= rect.right
      ? clientX - rect.left - rect.width / 2 : 0;
    const y = Number.isFinite(clientY) && clientY >= rect.top && clientY <= rect.bottom
      ? clientY - rect.top - rect.height / 2 : 0;
    const ratio = nextScale / previous.scale;
    changeView({
      scale: nextScale,
      pan: clampPhotoPan({
        x: x - (x - previous.pan.x) * ratio,
        y: y - (y - previous.pan.y) * ratio,
      }, nextScale, rect.width, rect.height, imageSize?.width, imageSize?.height),
    });
  }

  const navigateSwipe = useEffectEvent((direction: -1 | 1) => {
    if (enabled && (navigationOnly || viewRef.current.scale <= 1.01)) onNavigate?.(direction);
  });
  const handleWheel = useEffectEvent((event: WheelEvent) => {
    const viewport = viewportFor(event);
    const swipe = swipeRef.current;
    if (!viewport || event.altKey || event.metaKey || (navigationOnly && (event.ctrlKey || event.deltaMode !== 0))) {
      swipe?.cancel();
      return;
    }
    if (navigationOnly) {
      swipe?.consume(event, viewport.clientWidth);
      return;
    }
    event.preventDefault();
    const now = performance.now();
    // Safari may emit wheel events as well as its native pinch sequence.
    if (safariRef.current || (event.ctrlKey && now < safariUntilRef.current)) return;
    let wheel = wheelRef.current;
    if (!wheel || now - wheel.time > WHEEL_BURST_RESET_MS || wheel.pinch !== event.ctrlKey) {
      wheel = {
        time: now, pinch: event.ctrlKey,
        trackpad: isTrackpadWheelEvent(event),
        action: viewRef.current.scale > 1.01 ? "pan" : "navigate",
      };
      wheelRef.current = wheel;
    }
    wheel.time = now;
    if (event.ctrlKey || event.deltaMode !== 0 || !wheel.trackpad) {
      swipe?.cancel();
      if (event.deltaY) zoomAt(zoomPhotoWithWheel(viewRef.current.scale, event, viewport.clientHeight, maximum), viewport, event.clientX, event.clientY);
      return;
    }
    if (viewRef.current.scale > 1.01) wheel.action = "pan";
    if (wheel.action === "pan") {
      swipe?.cancel();
      const view = viewRef.current;
      changeView({ scale: view.scale, pan: clampPhotoPan({
        x: view.pan.x - event.deltaX,
        y: view.pan.y - event.deltaY,
      }, view.scale, viewport.clientWidth, viewport.clientHeight, imageSize?.width, imageSize?.height) });
      return;
    }
    swipe?.consume(event, viewport.clientWidth);
  });

  const handleGesture = useEffectEvent((event: Event) => {
    if (navigationOnly) return;
    const gesture = event as PhotoGestureEvent;
    const viewport = safariRef.current?.viewport || viewportFor(event);
    if (!enabled || !viewport) return;
    event.preventDefault();
    safariUntilRef.current = performance.now() + WHEEL_BURST_RESET_MS;
    wheelRef.current = null;
    swipeRef.current?.cancel();
    if (event.type === "gesturestart") {
      safariRef.current = { scale: viewRef.current.scale, viewport };
    } else if (event.type === "gestureend") {
      safariRef.current = null;
    } else if (safariRef.current && Number.isFinite(gesture.scale) && gesture.scale > 0) {
      zoomAt(Math.max(1, Math.min(maximum, safariRef.current.scale * gesture.scale)), viewport, gesture.clientX, gesture.clientY);
    }
  });

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const swipe = hasNavigation ? createTrackpadSwipe(navigateSwipe) : null;
    swipeRef.current = swipe;
    // Non-passive listeners suppress page zoom, scrolling and history swipes.
    stage.addEventListener("wheel", handleWheel, { passive: false });
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
      stage.addEventListener(type, handleGesture, { passive: false });
    }
    return () => {
      stage.removeEventListener("wheel", handleWheel);
      for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
        stage.removeEventListener(type, handleGesture);
      }
      swipe?.disconnect();
      swipeRef.current = null;
      clearTimeout(idleTimer.current);
    };
  }, [stageRef, hasNavigation]);
  return active;
}

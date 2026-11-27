import React, { useEffect, useRef, useState } from "react";
import { ArrowUp, CalendarDays } from "lucide-react";

function formatVisibleDatePill(dateKey: string): { label: string; year: string } {
  if (!dateKey || dateKey === "未知日期") {
    return { label: "未知日期", year: "" };
  }
  const match = /^(\d{4})(?:-(\d{2}))?/.exec(dateKey);
  if (!match) return { label: dateKey, year: "" };
  const year = match[1];
  const month = match[2] ? Number(match[2]) : 0;
  return {
    label: month > 0 ? `${year}年${month}月` : `${year}年`,
    year,
  };
}

/**
 * Floating date indicator and quick back-to-top capsule shown during deep scrolling.
 * Fades gently ~1.8s after scrolling stops and stays visible while hovered.
 */
export function TimelineDatePill({
  dateKey,
  hidden,
  onOpenDatePicker,
  onScrollTop,
}: {
  dateKey: string;
  hidden: boolean;
  onOpenDatePicker: (year: string) => void;
  onScrollTop: () => void;
}) {
  const [deepScrolled, setDeepScrolled] = useState(false);
  const [active, setActive] = useState(false);
  const [hovered, setHovered] = useState(false);
  const fadeTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (hidden) {
      setActive(false);
      return;
    }
    const onScroll = () => {
      const isDeep = window.scrollY > 420;
      setDeepScrolled(isDeep);
      if (!isDeep) {
        setActive(false);
        window.clearTimeout(fadeTimerRef.current);
        return;
      }
      setActive(true);
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = window.setTimeout(() => {
        setActive(false);
      }, 1800);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(fadeTimerRef.current);
    };
  }, [hidden]);

  if (hidden || !deepScrolled || !dateKey) return null;

  const visible = active || hovered;
  const { label, year } = formatVisibleDatePill(dateKey);

  return (
    <div
      className={`timeline-date-pill ${visible ? "is-visible" : ""}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        className="timeline-date-pill-jump"
        aria-label={`当前浏览 ${label}，点击按年月筛选`}
        title="按拍摄年月快速跳转"
        onClick={() => onOpenDatePicker(year)}
      >
        <CalendarDays size={13} aria-hidden="true" />
        <span>{label}</span>
      </button>
      <span className="timeline-date-pill-sep" aria-hidden="true" />
      <button
        type="button"
        className="timeline-date-pill-top"
        aria-label="回到顶部"
        title="回到顶部"
        onClick={onScrollTop}
      >
        <ArrowUp size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

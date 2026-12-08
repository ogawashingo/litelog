// ガントチャートのURLクエリパラメータ双方向同期カスタムフック
"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import { useSearchParams, usePathname } from "next/navigation";
import {
  parseDateString,
  formatSlashDateString,
  addDays,
} from "@/lib/dateUtils";
import {
  ViewScale,
  normalizeSpan,
  isScaleAllowedForSpan,
  normalizeScaleForSpan,
} from "./ganttUtils";

export function useGanttUrlSync(today: Date) {
  const searchParams = useSearchParams();
  const pathname = usePathname();

  // URLクエリパラメータから初期値を取得
  const initialSpan = useMemo(() => {
    const raw = Number(searchParams?.get("span"));
    return normalizeSpan(raw);
  }, [searchParams]);

  const initialScale = useMemo<ViewScale>(() => {
    const raw = searchParams?.get("scale");
    const parsed: ViewScale =
      raw === "days" || raw === "weeks" || raw === "months" ? raw : "days";
    return normalizeScaleForSpan(initialSpan, parsed);
  }, [searchParams, initialSpan]);

  const initialStartDate = useMemo<Date>(() => {
    const raw = searchParams?.get("startDate");
    if (raw) {
      return parseDateString(raw);
    }
    // デフォルトは今日の7日前
    return addDays(today, -7);
  }, [searchParams, today]);

  const initialWithParentRelation = useMemo<boolean>(() => {
    const raw = searchParams?.get("withParentRelation");
    if (raw === "false") return false;
    return true; // デフォルトはON
  }, [searchParams]);

  const [span, setSpan] = useState<number>(initialSpan);
  const [scale, setScale] = useState<ViewScale>(initialScale);
  const [startDate, setStartDate] = useState<Date>(initialStartDate);
  const [withParentRelation, setWithParentRelation] = useState<boolean>(
    initialWithParentRelation
  );

  // ブラウザの戻る/進む操作（popstate）時にURLパラメータとStateを同期
  useEffect(() => {
    const handlePopState = () => {
      const sp = new URLSearchParams(window.location.search);
      const hasSpSpan = sp.has("span");
      const normalizedSpSpan = hasSpSpan ? normalizeSpan(Number(sp.get("span"))) : 3;
      if (hasSpSpan) setSpan(normalizedSpSpan);

      const spScale = sp.get("scale");
      if (spScale === "days" || spScale === "weeks" || spScale === "months") {
        setScale(normalizeScaleForSpan(normalizedSpSpan, spScale));
      } else if (hasSpSpan) {
        setScale((prev) => normalizeScaleForSpan(normalizedSpSpan, prev));
      }

      const spStart = sp.get("startDate");
      if (spStart) setStartDate(parseDateString(spStart));

      const spParent = sp.get("withParentRelation");
      if (spParent === "true" || spParent === "false") {
        setWithParentRelation(spParent === "true");
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // パラメータ変更時にURLクエリを更新する関数
  const updateUrlParams = useCallback(
    (next: {
      span?: number;
      scale?: ViewScale;
      startDate?: Date;
      withParentRelation?: boolean;
    }) => {
      const nextSpan = next.span ?? span;
      const nextScale = next.scale ?? scale;
      const nextStart = next.startDate ?? startDate;
      const nextParent = next.withParentRelation ?? withParentRelation;

      const params = new URLSearchParams();
      params.set("span", String(nextSpan));
      params.set("scale", nextScale);
      params.set("startDate", formatSlashDateString(nextStart));
      params.set("withParentRelation", String(nextParent));

      const newUrl = `${pathname}?${params.toString()}`;
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", newUrl);
      }
    },
    [pathname, span, scale, startDate, withParentRelation]
  );

  const changeStartDate = useCallback(
    (nextD: Date) => {
      setStartDate(nextD);
      updateUrlParams({ startDate: nextD });
    },
    [updateUrlParams]
  );

  const changeSpan = useCallback(
    (nextSpan: number) => {
      const safeSpan = normalizeSpan(nextSpan);
      const nextScale = normalizeScaleForSpan(safeSpan, scale);
      setSpan(safeSpan);
      if (nextScale !== scale) {
        setScale(nextScale);
      }
      updateUrlParams({ span: safeSpan, scale: nextScale });
    },
    [scale, updateUrlParams]
  );

  const changeScale = useCallback(
    (nextScale: ViewScale) => {
      if (!isScaleAllowedForSpan(span, nextScale)) return;
      setScale(nextScale);
      updateUrlParams({ scale: nextScale });
    },
    [span, updateUrlParams]
  );

  const changeWithParentRelation = useCallback(
    (val: boolean) => {
      setWithParentRelation(val);
      updateUrlParams({ withParentRelation: val });
    },
    [updateUrlParams]
  );

  return {
    span,
    scale,
    startDate,
    withParentRelation,
    changeStartDate,
    changeSpan,
    changeScale,
    changeWithParentRelation,
  };
}

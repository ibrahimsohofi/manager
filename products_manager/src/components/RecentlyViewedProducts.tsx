import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import useEmblaCarousel from "embla-carousel-react";
import { formatDistanceToNowStrict } from "date-fns";
import { arMA, fr } from "date-fns/locale";
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  History,
  MousePointerClick,
  Package,
  TriangleAlert,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { LazyImage } from "@/components/ui/LazyImage";
import { useRecentlyViewed } from "@/hooks/useRecentlyViewed";
import {
  RECENTLY_VIEWED_NAV_STATE,
  type RecentProduct,
  clearRecentlyViewed,
  nextRecentWeekReset,
  removeRecentProduct,
} from "@/lib/recentlyViewed";
import { cn } from "@/lib/utils";

function stockTone(item: RecentProduct) {
  if (item.remainingStock <= 0) {
    return {
      labelKey: "status.outOfStock",
      dot: "bg-red-500",
      pill: "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300",
    };
  }
  if (item.remainingStock <= item.minStockLevel) {
    return {
      labelKey: "status.lowStock",
      dot: "bg-amber-500",
      pill: "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
    };
  }
  return {
    labelKey: "status.inStock",
    dot: "bg-emerald-500",
    pill: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  };
}

/**
 * "Récemment consultés" — a swipeable carousel (Embla) of the products whose page was opened,
 * stored in the database. The list is emptied every Monday at 00:00:01 (local time).
 */
export function RecentlyViewedProducts() {
  const { t, i18n } = useTranslation();
  const { items, persistent, online } = useRecentlyViewed();
  const [confirmClear, setConfirmClear] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const dateLocale = i18n.language?.startsWith("ar") ? arMA : fr;

  // Embla: drag / touch swipe + the prev / next buttons of the header
  const [emblaRef, emblaApi] = useEmblaCarousel({
    align: "start",
    containScroll: "trimSnaps",
    skipSnaps: false,
    dragFree: false,
  });
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const updateArrows = useCallback(() => {
    if (!emblaApi) return;
    setCanPrev(emblaApi.canScrollPrev());
    setCanNext(emblaApi.canScrollNext());
  }, [emblaApi]);

  useEffect(() => {
    if (!emblaApi) return undefined;
    updateArrows();
    emblaApi.on("select", updateArrows);
    emblaApi.on("reInit", updateArrows);
    return () => {
      emblaApi.off("select", updateArrows);
      emblaApi.off("reInit", updateArrows);
    };
  }, [emblaApi, updateArrows, items.length]);

  // Keep "viewed 5 minutes ago" current while the dashboard stays open
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Images that failed to load (broken URL, file removed): the card shows the package icon
  // instead, like a product without an image. Keyed by URL so a new image is tried again.
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());
  const markImageFailed = useCallback((url: string) => {
    setFailedImages((previous) => {
      if (previous.has(url)) return previous;
      const next = new Set(previous);
      next.add(url);
      return next;
    });
  }, []);

  const viewedLabel = (viewedAt: string) => {
    const time = Date.parse(viewedAt);
    if (!time) return null;
    if (now - time < 60_000) return t("recent.justNow");
    return t("recent.viewed", {
      time: formatDistanceToNowStrict(time, { addSuffix: true, locale: dateLocale }),
    });
  };

  // Next reset: Monday 00:00:01 (= Monday 12:00:01 AM). Seconds are shown so the exact moment
  // (00:00:01, not 00:00:00) is visible in the header.
  const resetDate = nextRecentWeekReset(new Date(now));
  const resetLabel = resetDate.toLocaleString(i18n.language?.startsWith("ar") ? "ar-MA" : "fr-MA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  const handleClear = () => {
    clearRecentlyViewed();
    setConfirmClear(false);
    toast.success(t("recent.toast.cleared"));
  };

  return (
    <section
      aria-labelledby="recently-viewed-title"
      className="mb-6 rounded-xl border border-blue-100 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800"
    >
      {/* Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-800 text-white dark:bg-blue-500/20 dark:text-blue-300">
            <History className="h-4 w-4" />
          </span>
          <h2
            id="recently-viewed-title"
            className="text-base font-semibold text-blue-900 dark:text-blue-200"
          >
            {t("recent.title")}
          </h2>
          {items.length > 0 && (
            <span
              dir="ltr"
              className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-blue-800 dark:bg-blue-900/50 dark:text-blue-300"
              title={t("recent.total")}
            >
              {items.length}
            </span>
          )}
          {!online && items.length > 0 && (
            <output className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
              <WifiOff className="h-3.5 w-3.5" />
              {t("recent.offline")}
            </output>
          )}
        </div>

        <div className="flex items-center gap-1">
          <span className="hidden text-xs text-gray-500 md:inline dark:text-gray-400">
            {t("recent.weeklyHint", { date: resetLabel })}
          </span>
          {items.length > 0 && (
            <>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => emblaApi?.scrollPrev()}
                disabled={!canPrev}
                aria-label={t("recent.prev")}
                title={t("recent.prev")}
                className="h-8 w-8 rounded-full border-blue-200 text-blue-800 hover:bg-blue-50 dark:border-gray-600 dark:text-blue-300 dark:hover:bg-blue-950/40"
              >
                <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => emblaApi?.scrollNext()}
                disabled={!canNext}
                aria-label={t("recent.next")}
                title={t("recent.next")}
                className="h-8 w-8 rounded-full border-blue-200 text-blue-800 hover:bg-blue-50 dark:border-gray-600 dark:text-blue-300 dark:hover:bg-blue-950/40"
              >
                <ChevronRight className="h-4 w-4 rtl:rotate-180" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmClear(true)}
                className="h-8 text-gray-600 hover:bg-red-50 hover:text-red-700 dark:text-gray-300 dark:hover:bg-red-950/40 dark:hover:text-red-300"
              >
                <Eraser />
                {t("recent.clear")}
              </Button>
            </>
          )}
        </div>
      </div>

      {!persistent && (
        <p className="mb-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t("recent.storage")}
        </p>
      )}

      {items.length === 0 ? (
        // Empty state (nothing opened this week, or list cleared)
        <div className="flex items-center gap-3 rounded-lg border border-dashed border-blue-200 px-4 py-4 dark:border-gray-600">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
            <MousePointerClick className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{t("recent.empty")}</p>
            <p className="text-sm text-gray-500 dark:text-gray-400">{t("recent.emptyHint")}</p>
          </div>
        </div>
      ) : (
        // Swipeable carousel of the products opened this week, newest first
        <div
          ref={emblaRef}
          className="overflow-hidden"
          role="region"
          aria-roledescription="carousel"
          aria-label={t("recent.carouselLabel")}
        >
          <ul className="-ms-3 flex touch-pan-y select-none">
            {items.map((item) => {
              const tone = stockTone(item);
              const viewed = viewedLabel(item.viewedAt);
              const imageUrl = item.imageUrl && !failedImages.has(item.imageUrl) ? item.imageUrl : undefined;
              // The aria-label replaces the card text for screen readers, so it repeats
              // everything the card shows: name, category, stock status and viewed time
              const accessibleLabel = [
                t("recent.open", { name: item.name }),
                item.categoryName,
                `${t(tone.labelKey)} (${item.remainingStock})`,
                viewed,
              ]
                .filter(Boolean)
                .join(", ");
              return (
                <li
                  key={item.id}
                  className="min-w-0 flex-[0_0_86%] ps-3 sm:flex-[0_0_50%] lg:flex-[0_0_34%] 2xl:flex-[0_0_25%]"
                >
                  <div className="group relative h-full">
                    <Link
                      to={`/view/product/${item.id}`}
                      state={RECENTLY_VIEWED_NAV_STATE}
                      aria-label={accessibleLabel}
                      draggable={false}
                      className="flex h-full items-start gap-3 rounded-lg border border-gray-200 bg-gray-50/60 p-3 pe-8 transition-all hover:border-blue-300 hover:bg-white hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 dark:border-gray-700 dark:bg-gray-900/40 dark:hover:border-blue-500/60 dark:hover:bg-gray-900"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white ring-1 ring-gray-200 dark:bg-gray-800 dark:ring-gray-700">
                        {imageUrl ? (
                          <LazyImage
                            src={imageUrl}
                            alt=""
                            className="pointer-events-none h-full w-full object-cover"
                            placeholderClassName="h-full w-full bg-gray-200 dark:bg-gray-700 [&>svg]:h-4 [&>svg]:w-4"
                            onError={() => markImageFailed(imageUrl)}
                          />
                        ) : (
                          <Package className="h-5 w-5 text-gray-400" />
                        )}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="line-clamp-2 text-sm font-medium leading-snug text-gray-900 group-hover:text-blue-800 dark:text-gray-100 dark:group-hover:text-blue-300">
                          {item.name}
                        </span>
                        <span className="flex min-w-0 items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                          <span dir="ltr" className="shrink-0 font-mono tabular-nums">
                            #{item.id}
                          </span>
                          {item.categoryName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{item.categoryName}</span>
                            </>
                          )}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
                              tone.pill,
                            )}
                          >
                            <span className={cn("h-1.5 w-1.5 rounded-full", tone.dot)} />
                            {t(tone.labelKey)}
                            <span className="tabular-nums opacity-80">· {item.remainingStock}</span>
                          </span>
                          {viewed && (
                            <span className="text-[11px] text-gray-400 dark:text-gray-500">{viewed}</span>
                          )}
                        </span>
                      </span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => removeRecentProduct(item.id)}
                      aria-label={t("recent.remove", { name: item.name })}
                      title={t("recent.removeShort")}
                      className="absolute end-1.5 top-3 flex h-6 w-6 items-center justify-center rounded-full text-gray-400 opacity-0 transition hover:bg-gray-200 hover:text-gray-700 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 group-hover:opacity-100 dark:hover:bg-gray-700 dark:hover:text-gray-200 [@media(hover:none)]:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("recent.clearTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("recent.clearHint")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("actions.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleClear} className="bg-red-600 text-white hover:bg-red-700">
              {t("recent.clear")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

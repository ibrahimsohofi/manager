import { type KeyboardEvent, useCallback, useEffect, useState } from "react";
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
  Loader2,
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
  loadRecentlyViewed,
  reconcileRecentlyViewed,
  removeRecentProduct,
} from "@/lib/recentlyViewed";
import { cn } from "@/lib/utils";
import { api } from "@/services/api";
import type { Product } from "@/types";

type CheckStatus = "idle" | "checking" | "ready" | "offline";

/** Product requests sent at the same time when refreshing the list (it has no size limit) */
const REFRESH_CONCURRENCY = 6;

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
 * `Promise.allSettled` with at most `concurrency` tasks running at once, so a long list
 * does not flood the server. Stops starting new tasks once `isCancelled` returns true.
 */
async function settleWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  task: (item: T) => Promise<R>,
  isCancelled: () => boolean,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length && !isCancelled()) {
      const index = cursor++;
      try {
        results[index] = { status: "fulfilled", value: await task(items[index]) };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

export function RecentlyViewedProducts() {
  const { t, i18n } = useTranslation();
  const { items, persistent } = useRecentlyViewed();
  const [status, setStatus] = useState<CheckStatus>("idle");
  const [confirmClear, setConfirmClear] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const dateLocale = i18n.language?.startsWith("ar") ? arMA : fr;
  const isRtl = i18n.dir(i18n.language) === "rtl";

  // Infinite swiper: the strip loops back to the first product after the last one
  const [viewportRef, emblaApi] = useEmblaCarousel({
    loop: true,
    align: "start",
    slidesToScroll: "auto",
    skipSnaps: true,
    direction: isRtl ? "rtl" : "ltr",
  });
  const [nav, setNav] = useState({ canPrev: false, canNext: false, selected: 0, snapCount: 0 });

  useEffect(() => {
    if (!emblaApi) return;
    const update = () =>
      setNav({
        canPrev: emblaApi.canScrollPrev(),
        canNext: emblaApi.canScrollNext(),
        selected: emblaApi.selectedScrollSnap(),
        snapCount: emblaApi.scrollSnapList().length,
      });
    update();
    emblaApi.on("select", update).on("reInit", update);
    return () => {
      emblaApi.off("select", update).off("reInit", update);
    };
  }, [emblaApi]);

  const scrollPrev = useCallback(() => emblaApi?.scrollPrev(), [emblaApi]);
  const scrollNext = useCallback(() => emblaApi?.scrollNext(), [emblaApi]);
  const canSwipe = nav.canPrev || nav.canNext;

  // Left / right arrow keys while a card has the focus (mirrored in Arabic). When every
  // card already fits, the keys are left alone so the browser keeps its default behaviour.
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (!canSwipe) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const hasModifier =
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
      if (hasModifier) return;
      event.preventDefault();
      const towardNext = (event.key === "ArrowRight") !== isRtl;
      if (towardNext) scrollNext();
      else scrollPrev();
    },
    [canSwipe, isRtl, scrollNext, scrollPrev],
  );

  // Images that failed to load (broken URL, file removed): the card shows the package icon
  // instead, like a product without an image. Keyed by URL so a new image is tried again.
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const markImageFailed = useCallback((url: string) => {
    setFailedImages((previous) => {
      if (previous.has(url)) return previous;
      const next = new Set(previous);
      next.add(url);
      return next;
    });
  }, []);

  // Keep "viewed 5 minutes ago" current while the dashboard stays open
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Once per dashboard visit: refresh the card data (stock, name, image) and silently drop
  // products deleted since they were opened. A network / server failure keeps every entry.
  useEffect(() => {
    const snapshot = loadRecentlyViewed();
    if (snapshot.length === 0) {
      setStatus("ready");
      return;
    }
    let cancelled = false;
    setStatus("checking");
    settleWithConcurrency(
      snapshot,
      REFRESH_CONCURRENCY,
      (item) => api.getProductById(item.id),
      () => cancelled,
    ).then((results) => {
      if (cancelled) return;
      const fresh: Product[] = [];
      const missing: number[] = [];
      let failed = 0;
      for (let index = 0; index < results.length; index++) {
        const result = results[index];
        if (result.status === "fulfilled" && result.value.success && result.value.product) {
          fresh.push(result.value.product);
        } else if (result.status === "fulfilled" && result.value.notFound) {
          missing.push(snapshot[index].id);
        } else {
          failed++;
        }
      }
      reconcileRecentlyViewed(fresh, missing);
      setStatus(failed > 0 && fresh.length === 0 && missing.length === 0 ? "offline" : "ready");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const viewedLabel = (viewedAt: string) => {
    const time = Date.parse(viewedAt);
    if (!time) return null;
    if (now - time < 60_000) return t("recent.justNow");
    return t("recent.viewed", {
      time: formatDistanceToNowStrict(time, { addSuffix: true, locale: dateLocale }),
    });
  };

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
          {status === "checking" && items.length > 0 && (
            <output className="inline-flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t("recent.checking")}
            </output>
          )}
          {status === "offline" && items.length > 0 && (
            <output className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400">
              <WifiOff className="h-3.5 w-3.5" />
              {t("recent.offline")}
            </output>
          )}
        </div>

        <div className="flex items-center gap-1">
          <span className="hidden text-xs text-gray-500 sm:inline dark:text-gray-400">
            {t("recent.deviceOnly")}
          </span>
          {items.length > 0 && canSwipe && (
            <div className="ms-2 hidden items-center gap-1 sm:flex">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 border-blue-100 text-blue-800 hover:bg-blue-50 disabled:opacity-40 dark:border-gray-600 dark:text-blue-300 dark:hover:bg-gray-700"
                onClick={scrollPrev}
                disabled={!nav.canPrev}
                aria-label={t("recent.scrollPrev")}
              >
                <ChevronLeft className="rtl:rotate-180" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 border-blue-100 text-blue-800 hover:bg-blue-50 disabled:opacity-40 dark:border-gray-600 dark:text-blue-300 dark:hover:bg-gray-700"
                onClick={scrollNext}
                disabled={!nav.canNext}
                aria-label={t("recent.scrollNext")}
              >
                <ChevronRight className="rtl:rotate-180" />
              </Button>
            </div>
          )}
          {items.length > 0 && (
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
        // Empty state (new device, or list cleared)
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
        <div className="relative">
          {/* Swiper viewport (drag / swipe, arrows, keyboard) */}
          <div
            ref={viewportRef}
            dir={isRtl ? "rtl" : "ltr"}
            onKeyDown={handleKeyDown}
            className={cn("overflow-hidden", canSwipe && "cursor-grab active:cursor-grabbing")}
          >
            <ul className="-ms-3 flex touch-pan-y select-none py-1.5">
              {items.map((item) => {
                const tone = stockTone(item);
                const viewed = viewedLabel(item.viewedAt);
                const imageUrl =
                  item.imageUrl && !failedImages.has(item.imageUrl)
                    ? item.imageUrl
                    : undefined;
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
                    className="group relative min-w-0 shrink-0 grow-0 basis-[16.25rem] ps-3"
                  >
                    <Link
                      to={`/view/product/${item.id}`}
                      state={RECENTLY_VIEWED_NAV_STATE}
                      draggable={false}
                      aria-label={accessibleLabel}
                      className="flex h-full items-start gap-3 rounded-lg border border-gray-200 bg-gray-50/60 p-3 pe-8 transition-all hover:-translate-y-0.5 hover:border-blue-300 hover:bg-white hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 dark:border-gray-700 dark:bg-gray-900/40 dark:hover:border-blue-500/60 dark:hover:bg-gray-900"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white ring-1 ring-gray-200 dark:bg-gray-800 dark:ring-gray-700">
                        {imageUrl ? (
                          <LazyImage
                            src={imageUrl}
                            alt=""
                            draggable={false}
                            className="h-full w-full object-cover"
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
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Soft edges while the strip can still move (both sides: it loops) */}
          {nav.canNext && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 end-0 w-10 bg-gradient-to-l from-white to-transparent rtl:bg-gradient-to-r dark:from-gray-800"
            />
          )}
          {nav.canPrev && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 start-0 w-10 bg-gradient-to-r from-white to-transparent rtl:bg-gradient-to-l dark:from-gray-800"
            />
          )}

          {/* Position in the list */}
          {canSwipe && nav.snapCount > 1 && (
            <div
              aria-hidden="true"
              className="mx-auto mt-2 h-1 w-full max-w-xs overflow-hidden rounded-full bg-blue-50 dark:bg-gray-700"
            >
              <div
                className="h-full rounded-full bg-blue-700 transition-transform duration-300 ease-out dark:bg-blue-400"
                style={{
                  width: `${100 / nav.snapCount}%`,
                  transform: `translateX(${(isRtl ? -1 : 1) * nav.selected * 100}%)`,
                }}
              />
            </div>
          )}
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

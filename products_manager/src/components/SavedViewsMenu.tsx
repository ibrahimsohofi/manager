import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronDown,
  Lock,
  PackageX,
  Pencil,
  RotateCcw,
  Settings2,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSavedViews } from "@/hooks/useSavedViews";
import {
  BUILT_IN_VIEWS,
  DEFAULT_FILTERS,
  type InventoryFilters,
  type SavedView,
  SORT_OPTIONS,
  STOCK_STATUS_OPTIONS,
  VIEW_NAME_MAX_LENGTH,
  cleanViewName,
  describeFilters,
  filtersEqual,
  isDefaultFilters,
  isViewNameTaken,
  sortValue,
} from "@/lib/savedViews";
import { cn } from "@/lib/utils";
import type { Category } from "@/types";

interface SavedViewsMenuProps {
  /** Current dashboard controls */
  filters: InventoryFilters;
  categories: Category[];
  /** Restore every control of a view (or the defaults) */
  onApply: (filters: InventoryFilters) => void;
}

const TONE_CLASS = {
  low: "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300",
  out: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300",
  user: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300",
} as const;

const DIALOG_CONTENT_CLASS =
  "w-[calc(100%-2rem)] max-w-md rounded-xl p-6 bg-white dark:bg-gray-900 border-blue-200 dark:border-gray-700";

export function SavedViewsMenu({ filters, categories, onApply }: SavedViewsMenuProps) {
  const { t, i18n } = useTranslation();
  const { views, createView, renameView, deleteView } = useSavedViews();
  const [saveOpen, setSaveOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  // A dialog opened from the menu keeps focus: skip the menu's "focus the trigger on close"
  const openingDialog = useRef(false);

  const activeBuiltIn = BUILT_IN_VIEWS.find((view) => filtersEqual(view.filters, filters));
  const activeUserView = activeBuiltIn
    ? undefined
    : views.find((view) => filtersEqual(view.filters, filters));
  const activeLabel = activeBuiltIn ? t(activeBuiltIn.labelKey) : activeUserView?.name;
  const isDefault = isDefaultFilters(filters);
  const isUnsaved = !isDefault && !activeLabel;

  const warnStorage = () => toast.error(t("views.errors.storage"), { duration: 8000 });

  const openDialog = (open: (value: boolean) => void) => {
    openingDialog.current = true;
    open(true);
  };

  const handleSave = (name: string) => {
    const { view, stored } = createView(name, filters);
    setSaveOpen(false);
    if (stored) {
      toast.success(t("views.toast.saved", { name: view.name }));
    } else {
      warnStorage();
    }
  };

  const handleRename = (id: string, name: string) => {
    if (renameView(id, name)) {
      toast.success(t("views.toast.renamed", { name: cleanViewName(name) }));
    } else {
      warnStorage();
    }
  };

  const handleDelete = (view: SavedView) => {
    if (deleteView(view.id)) {
      toast.success(t("views.toast.deleted", { name: view.name }));
    } else {
      warnStorage();
    }
  };

  let saveHint: string | null = null;
  if (activeLabel) saveHint = t("views.alreadySaved", { name: activeLabel });
  else if (isDefault) saveHint = t("views.saveDisabledDefault");

  return (
    <>
      <DropdownMenu dir={i18n.dir()} modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            aria-label={activeLabel ? `${t("views.title")} : ${activeLabel}` : t("views.title")}
            className={cn(
              "w-full justify-between gap-2 border-blue-200 dark:border-gray-700 lg:w-auto lg:min-w-[9.5rem] lg:max-w-[15rem]",
              activeLabel &&
                "border-blue-700 bg-blue-50 text-blue-800 hover:bg-blue-100 hover:text-blue-900 dark:border-blue-400 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/40",
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Bookmark className={cn("shrink-0", activeLabel && "fill-current")} />
              <span className="truncate">{activeLabel ?? t("views.menu")}</span>
              {isUnsaved && (
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500"
                  title={t("views.unsaved")}
                  aria-label={t("views.unsaved")}
                />
              )}
            </span>
            <ChevronDown className="shrink-0 opacity-60" />
          </Button>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            if (openingDialog.current) {
              event.preventDefault();
              openingDialog.current = false;
            }
          }}
          className="w-[min(20rem,calc(100vw-2rem))] p-1.5 bg-white dark:bg-gray-900 border-blue-200 dark:border-gray-700"
        >
          <DropdownMenuLabel className="flex items-center justify-between gap-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t("views.builtIn.title")}
            <span className="flex items-center gap-1 text-[11px] font-normal normal-case tracking-normal">
              <Lock className="h-3 w-3" />
              {t("views.builtIn.readOnly")}
            </span>
          </DropdownMenuLabel>
          {BUILT_IN_VIEWS.map((view) => (
            <ViewMenuItem
              key={view.id}
              icon={view.tone === "low" ? <AlertTriangle className="h-3.5 w-3.5" /> : <PackageX className="h-3.5 w-3.5" />}
              iconClassName={TONE_CLASS[view.tone]}
              title={t(view.labelKey)}
              description={t(view.descriptionKey)}
              active={activeBuiltIn?.id === view.id}
              onSelect={() => onApply(view.filters)}
            />
          ))}

          <DropdownMenuSeparator />
          <DropdownMenuLabel className="flex items-center justify-between gap-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t("views.mine")}
            {views.length > 0 && (
              <span className="rounded-full bg-blue-100 px-1.5 text-[10px] font-semibold tabular-nums text-blue-800 dark:bg-blue-900/50 dark:text-blue-300">
                {views.length}
              </span>
            )}
          </DropdownMenuLabel>
          {views.length === 0 ? (
            <p className="px-2 pb-2 text-xs leading-relaxed text-muted-foreground">{t("views.empty")}</p>
          ) : (
            <div className="max-h-56 overflow-y-auto">
              {views.map((view) => (
                <ViewMenuItem
                  key={view.id}
                  icon={<Bookmark className="h-3.5 w-3.5" />}
                  iconClassName={TONE_CLASS.user}
                  title={view.name}
                  description={describeFilters(view.filters, categories, t)}
                  active={activeUserView?.id === view.id}
                  onSelect={() => onApply(view.filters)}
                />
              ))}
            </div>
          )}

          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={Boolean(saveHint)}
            onSelect={() => openDialog(setSaveOpen)}
            className="cursor-pointer items-start py-2"
          >
            <BookmarkPlus className="mt-0.5 text-blue-700 dark:text-blue-400" />
            <span className="min-w-0">
              <span className="block font-medium">{t("views.save")}</span>
              {saveHint && <span className="block truncate text-xs text-muted-foreground">{saveHint}</span>}
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={views.length === 0}
            onSelect={() => openDialog(setManageOpen)}
            className="cursor-pointer"
          >
            <Settings2 />
            {t("views.manage")}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={isDefault}
            onSelect={() => onApply(DEFAULT_FILTERS)}
            className="cursor-pointer"
          >
            <RotateCcw />
            {t("views.reset")}
          </DropdownMenuItem>
          <p className="mt-1 border-t border-gray-100 px-2 pt-2 pb-1 text-[11px] text-muted-foreground dark:border-gray-800">
            {t("views.storedLocally")}
          </p>
        </DropdownMenuContent>
      </DropdownMenu>

      <SaveViewDialog
        open={saveOpen}
        onOpenChange={setSaveOpen}
        filters={filters}
        categories={categories}
        views={views}
        onSave={handleSave}
      />
      <ManageViewsDialog
        open={manageOpen}
        onOpenChange={setManageOpen}
        views={views}
        categories={categories}
        activeId={activeUserView?.id}
        onRename={handleRename}
        onDelete={handleDelete}
      />
    </>
  );
}

function ViewMenuItem({
  icon,
  iconClassName,
  title,
  description,
  active,
  onSelect,
}: {
  icon: ReactNode;
  iconClassName: string;
  title: string;
  description: string;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <DropdownMenuItem
      onSelect={onSelect}
      aria-current={active ? "true" : undefined}
      className={cn(
        "cursor-pointer items-start gap-2.5 py-2",
        active && "bg-blue-50 dark:bg-blue-950/40",
      )}
    >
      <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md", iconClassName)}>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{description}</span>
      </span>
      {active && <Check className="mt-1 text-blue-700 dark:text-blue-400" />}
    </DropdownMenuItem>
  );
}

/** What a view stores, shown before saving */
function FiltersSummary({ filters, categories }: { filters: InventoryFilters; categories: Category[] }) {
  const { t } = useTranslation();
  const search = filters.search.trim();
  const category =
    filters.category === "all"
      ? t("categories.all")
      : (categories.find((c) => String(c.id) === filters.category)?.name ?? t("views.summary.deletedCategory"));
  const stock = STOCK_STATUS_OPTIONS.find((o) => o.value === filters.stockStatus);
  const sort = SORT_OPTIONS.find((o) => o.value === sortValue(filters));
  const rows = [
    {
      label: t("views.fields.search"),
      value: search
        ? search.startsWith("@")
          ? t("views.summary.idSearch", { value: search.slice(1).replace(/[^0-9]/g, "") })
          : t("views.summary.search", { value: search })
        : t("views.fields.none"),
    },
    { label: t("views.fields.category"), value: category },
    { label: t("views.fields.stockStatus"), value: stock ? t(stock.labelKey) : "" },
    { label: t("views.fields.sort"), value: sort ? t(sort.labelKey) : "" },
  ];

  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg border border-blue-100 bg-blue-50/50 p-3 text-sm dark:border-gray-700 dark:bg-gray-800/60">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="min-w-0 truncate font-medium text-gray-900 dark:text-gray-100">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function SaveViewDialog({
  open,
  onOpenChange,
  filters,
  categories,
  views,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: InventoryFilters;
  categories: Category[];
  views: SavedView[];
  onSave: (name: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Suggest a name from the current controls each time the dialog opens
  // biome-ignore lint/correctness/useExhaustiveDependencies: only reset when the dialog opens
  useEffect(() => {
    if (open) {
      setName(describeFilters(filters, categories, t).slice(0, VIEW_NAME_MAX_LENGTH));
      setError(null);
    }
  }, [open]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const clean = cleanViewName(name);
    if (!clean) {
      setError(t("views.errors.nameRequired"));
      return;
    }
    if (isViewNameTaken(views, clean)) {
      setError(t("views.errors.nameTaken"));
      return;
    }
    onSave(clean);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={DIALOG_CONTENT_CLASS}>
        <form onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader className="pr-8 text-start sm:text-start">
            <DialogTitle className="flex items-center gap-2 text-blue-800 dark:text-blue-400">
              <BookmarkPlus className="h-5 w-5 shrink-0" />
              {t("views.saveDialog.title")}
            </DialogTitle>
            <DialogDescription>{t("views.saveDialog.description")}</DialogDescription>
          </DialogHeader>

          <FiltersSummary filters={filters} categories={categories} />

          <div className="grid gap-2">
            <Label htmlFor="saved-view-name">{t("views.saveDialog.nameLabel")}</Label>
            <Input
              id="saved-view-name"
              value={name}
              maxLength={VIEW_NAME_MAX_LENGTH}
              placeholder={t("views.saveDialog.namePlaceholder")}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
              onFocus={(event) => event.currentTarget.select()}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "saved-view-name-error" : undefined}
              className={cn(error && "border-red-500 focus-visible:ring-red-500")}
            />
            {error && (
              <p id="saved-view-name-error" role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
          </div>

          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("actions.cancel")}
            </Button>
            <Button type="submit" className="bg-blue-800 text-white hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700">
              <BookmarkPlus />
              {t("views.saveDialog.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ManageViewsDialog({
  open,
  onOpenChange,
  views,
  categories,
  activeId,
  onRename,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  views: SavedView[];
  categories: Category[];
  activeId?: string;
  onRename: (id: string, name: string) => void;
  onDelete: (view: SavedView) => void;
}) {
  const { t } = useTranslation();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setEditingId(null);
      setConfirmId(null);
      setError(null);
    }
  }, [open]);

  const startRename = (view: SavedView) => {
    setConfirmId(null);
    setEditingId(view.id);
    setDraft(view.name);
    setError(null);
  };

  const cancelInline = () => {
    setEditingId(null);
    setConfirmId(null);
    setError(null);
  };

  const submitRename = (event: FormEvent, view: SavedView) => {
    event.preventDefault();
    const clean = cleanViewName(draft);
    if (!clean) {
      setError(t("views.errors.nameRequired"));
      return;
    }
    if (isViewNameTaken(views, clean, view.id)) {
      setError(t("views.errors.nameTaken"));
      return;
    }
    if (clean !== view.name) onRename(view.id, clean);
    setEditingId(null);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={DIALOG_CONTENT_CLASS}
        // Escape first leaves the inline rename / delete confirmation, then closes the dialog
        onEscapeKeyDown={(event) => {
          if (editingId || confirmId) {
            event.preventDefault();
            cancelInline();
          }
        }}
      >
        <DialogHeader className="pr-8 text-start sm:text-start">
          <DialogTitle className="flex items-center gap-2 text-blue-800 dark:text-blue-400">
            <Settings2 className="h-5 w-5 shrink-0" />
            {t("views.manageDialog.title")}
          </DialogTitle>
          <DialogDescription>{t("views.manageDialog.description")}</DialogDescription>
        </DialogHeader>

        {views.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-blue-200 px-4 py-8 text-center dark:border-gray-700">
            <Bookmark className="h-6 w-6 text-blue-300 dark:text-gray-600" />
            <p className="text-sm text-muted-foreground">{t("views.empty")}</p>
          </div>
        ) : (
          <ul className="-mx-1 grid max-h-[55vh] gap-2 overflow-y-auto px-1 py-0.5">
            {views.map((view) => (
              <li
                key={view.id}
                className={cn(
                  "rounded-lg border border-gray-200 p-3 transition-colors dark:border-gray-700",
                  confirmId === view.id && "border-red-300 bg-red-50/70 dark:border-red-800 dark:bg-red-950/30",
                  editingId === view.id && "border-blue-300 bg-blue-50/60 dark:border-blue-700 dark:bg-blue-950/30",
                )}
              >
                {editingId === view.id ? (
                  <form onSubmit={(event) => submitRename(event, view)} className="grid gap-2">
                    <Label htmlFor={`rename-${view.id}`} className="text-xs text-muted-foreground">
                      {t("views.saveDialog.nameLabel")}
                    </Label>
                    <Input
                      id={`rename-${view.id}`}
                      value={draft}
                      autoFocus
                      maxLength={VIEW_NAME_MAX_LENGTH}
                      onChange={(event) => {
                        setDraft(event.target.value);
                        setError(null);
                      }}
                      onFocus={(event) => event.currentTarget.select()}
                      aria-invalid={Boolean(error)}
                      className={cn("bg-white dark:bg-gray-900", error && "border-red-500 focus-visible:ring-red-500")}
                    />
                    {error && (
                      <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                        {error}
                      </p>
                    )}
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="ghost" size="sm" onClick={cancelInline}>
                        {t("actions.cancel")}
                      </Button>
                      <Button type="submit" size="sm" className="bg-blue-800 text-white hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700">
                        <Check />
                        {t("views.rename")}
                      </Button>
                    </div>
                  </form>
                ) : confirmId === view.id ? (
                  <div className="grid gap-3" role="alertdialog" aria-labelledby={`delete-${view.id}`}>
                    <div>
                      <p id={`delete-${view.id}`} className="text-sm font-semibold text-red-800 dark:text-red-300">
                        {t("views.confirmDelete", { name: view.name })}
                      </p>
                      <p className="text-xs text-red-700/80 dark:text-red-300/80">{t("views.confirmDeleteHint")}</p>
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="ghost" size="sm" onClick={cancelInline} autoFocus>
                        {t("actions.cancel")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          setConfirmId(null);
                          onDelete(view);
                        }}
                      >
                        <Trash2 />
                        {t("views.delete")}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-md", TONE_CLASS.user)}>
                      <Bookmark className={cn("h-4 w-4", activeId === view.id && "fill-current")} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 text-sm font-medium">
                        <span className="truncate">{view.name}</span>
                        {activeId === view.id && (
                          <span className="shrink-0 rounded-full bg-blue-100 px-1.5 py-px text-[10px] font-semibold text-blue-800 dark:bg-blue-900/50 dark:text-blue-300">
                            {t("views.active")}
                          </span>
                        )}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {describeFilters(view.filters, categories, t)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-gray-500 hover:text-blue-800 dark:text-gray-400 dark:hover:text-blue-300"
                        onClick={() => startRename(view)}
                        aria-label={`${t("views.rename")} : ${view.name}`}
                        title={t("views.rename")}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-gray-500 hover:bg-red-50 hover:text-red-700 dark:text-gray-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        onClick={() => {
                          setEditingId(null);
                          setError(null);
                          setConfirmId(view.id);
                        }}
                        aria-label={`${t("views.delete")} : ${view.name}`}
                        title={t("views.delete")}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("actions.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

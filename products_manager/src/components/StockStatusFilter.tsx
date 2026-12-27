import { useTranslation } from "react-i18next";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { STOCK_STATUS_OPTIONS, type StockStatusFilter as StockStatusValue } from "@/lib/savedViews";
import { cn } from "@/lib/utils";

interface StockStatusFilterProps {
  value: StockStatusValue;
  onChange: (value: StockStatusValue) => void;
}

/** Same colours as the status badges / stat cards: green in stock, orange low, red out */
const DOT_CLASS: Record<StockStatusValue, string> = {
  all: "bg-gray-300 dark:bg-gray-600",
  in_stock: "bg-green-600 dark:bg-green-400",
  low: "bg-orange-500 dark:bg-orange-400",
  out: "bg-red-600 dark:bg-red-400",
};

export function StockStatusFilter({ value, onChange }: StockStatusFilterProps) {
  const { t } = useTranslation();

  return (
    <Select value={value} onValueChange={(next) => onChange(next as StockStatusValue)}>
      <SelectTrigger
        aria-label={t("filters.stockStatus.label")}
        className={cn(
          "border-blue-200 focus:border-blue-400 focus:ring-blue-400 dark:border-gray-700",
          value === "low" && "border-orange-300 bg-orange-50/60 dark:border-orange-700 dark:bg-orange-950/20",
          value === "out" && "border-red-300 bg-red-50/60 dark:border-red-800 dark:bg-red-950/20",
        )}
      >
        <SelectValue placeholder={t("filters.stockStatus.label")} />
      </SelectTrigger>
      <SelectContent className="bg-white dark:bg-gray-900 border-blue-200 dark:border-gray-700">
        {STOCK_STATUS_OPTIONS.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            className="focus:bg-blue-50 focus:text-gray-900 dark:focus:bg-accent dark:focus:text-white"
          >
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={cn("h-2 w-2 shrink-0 rounded-full", DOT_CLASS[option.value])}
              />
              {t(option.labelKey)}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

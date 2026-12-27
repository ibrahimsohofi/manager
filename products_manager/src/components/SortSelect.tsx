import { ArrowDownUp } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  type InventoryFilters,
  SORT_OPTIONS,
  parseSortValue,
  sortValue,
} from "@/lib/savedViews";

type SortState = Pick<InventoryFilters, "sortBy" | "sortOrder">;

interface SortSelectProps {
  value: SortState;
  onChange: (value: SortState) => void;
}

export function SortSelect({ value, onChange }: SortSelectProps) {
  const { t } = useTranslation();

  return (
    <Select value={sortValue(value)} onValueChange={(next) => onChange(parseSortValue(next))}>
      <SelectTrigger
        aria-label={t("filters.sort.label")}
        // Icon + value grouped at the start, chevron (last svg) pushed to the end in LTR and RTL
        className="justify-start gap-2 text-start border-blue-200 focus:border-blue-400 focus:ring-blue-400 dark:border-gray-700 [&>svg:last-child]:ms-auto"
      >
        <ArrowDownUp aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-blue-400" />
        <SelectValue placeholder={t("filters.sort.label")} />
      </SelectTrigger>
      <SelectContent className="bg-white dark:bg-gray-900 border-blue-200 dark:border-gray-700">
        {SORT_OPTIONS.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            className="focus:bg-blue-50 focus:text-gray-900 dark:focus:bg-accent dark:focus:text-white"
          >
            {t(option.labelKey)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

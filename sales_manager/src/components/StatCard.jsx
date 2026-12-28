import { cn } from "../lib/utils";

// One KPI card shared by the Dashboard, Reports, Stock and Customers pages: the icon and label
// share the first row, the value gets the full width underneath. That way a long amount
// ("1 234 567,89 MAD") wraps inside the card instead of overflowing it, on any grid width.
//
// "540.136,10 MAD" -> { amount: "540.136,10", unit: "MAD" }. The browser breaks at the space
// between the two, so the currency is never split mid-word ("MA" / "D"); the amount itself only
// breaks inside its digits when it cannot fit on one line (`overflow-wrap: anywhere`).
const AMOUNT_RE = /^(.*\S)[\s\u00A0\u202F\u2009]+(\S+)$/;

export const splitAmount = (value) => {
  const text = String(value ?? "");
  const match = text.match(AMOUNT_RE);
  return match ? { amount: match[1], unit: match[2] } : { amount: text, unit: "" };
};

/** The amount + currency, LTR even in Arabic, with the currency kept on one piece. */
export const Amount = ({ value }) => {
  const { amount, unit } = splitAmount(value);
  return (
    <bdi dir="ltr">
      <span className="break-words [overflow-wrap:anywhere]">{amount}</span>
      {unit ? (
        <>
          {" "}
          <span className="whitespace-nowrap">{unit}</span>
        </>
      ) : null}
    </bdi>
  );
};

export default function StatCard({
  icon,
  iconWrapClassName = "",
  label,
  value,
  subtitle,
  valueClassName = "text-gray-900 dark:text-white",
  className = "",
}) {
  return (
    <div className={cn("min-w-0 rounded-lg bg-white p-5 shadow-lg dark:bg-gray-800", className)}>
      <div className="flex items-center gap-3">
        {icon ? (
          <div
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg",
              iconWrapClassName,
            )}
          >
            {icon}
          </div>
        ) : null}
        <h3 className="min-w-0 text-sm font-medium leading-snug text-gray-500 dark:text-gray-400">
          {label}
        </h3>
      </div>
      <p
        className={cn(
          "mt-3 min-w-0 whitespace-normal text-xl font-bold leading-tight tabular-nums 2xl:text-2xl",
          valueClassName,
        )}
      >
        <Amount value={value} />
      </p>
      {subtitle ? (
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{subtitle}</p>
      ) : null}
    </div>
  );
}

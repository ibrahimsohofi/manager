import { type FormEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Hash,
  Home,
  Loader2,
  Package,
  Search,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/services/api";
import type { Product } from "@/types";
import { Navbar } from "./Navbar";
import { parseSearchInput } from "./SearchBar";
import { useGoBack } from "@/hooks/useGoBack";

interface ProductNotFoundProps {
  productId?: string | number;
  showBackButton?: boolean;
}

/** Full-page background: same shell as the product page, so the app keeps its look. */
const PAGE_SHELL =
  "min-h-[calc(100vh-4rem)] bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 dark:from-gray-900 dark:via-blue-900/20 dark:to-indigo-900/20";

/** Amber "404" pill. */
function NotFoundBadge() {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/30 dark:text-amber-300">
      <AlertTriangle className="h-3.5 w-3.5" />
      {t("errors.notFound", "Erreur 404")}
    </span>
  );
}

/** "ID du produit recherché: #123" box, only when the URL carried an ID. */
function SearchedId({ productId }: { productId?: string | number }) {
  const { t } = useTranslation();
  if (productId === undefined || productId === null || productId === "") return null;
  return (
    <div className="rounded-xl border border-orange-200/80 bg-orange-50/60 px-4 py-3 dark:border-orange-900/50 dark:bg-orange-950/20">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
        {t("errors.searchedProductId", "ID du produit recherché:")}
      </p>
      <code
        dir="ltr"
        className="mt-1.5 inline-block max-w-full truncate rounded-md border border-orange-200 bg-white px-3 py-1 align-middle font-mono text-base font-semibold text-orange-600 dark:border-orange-900 dark:bg-gray-900 dark:text-orange-400"
      >
        {productId}
      </code>
    </div>
  );
}

/** How many matches the retry search lists under the box */
const MAX_SUGGESTIONS = 6;

/**
 * "Rechercher un autre produit": type a name or an @ID to open another product directly
 * from the not-found page. "@123" jumps to that product; anything else lists the first matches.
 */
function ProductSearchRetry() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Product[] | null>(null);
  const [searchedFor, setSearchedFor] = useState("");
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  // Only the answer of the latest search is shown (an older, slower reply is ignored)
  const requestRef = useRef(0);

  const parsed = parseSearchInput(query);
  const isIdMode = parsed.mode === "id";
  const openProduct = (id: number) => navigate(`/view/product/${id}`);

  const runSearch = async () => {
    const { mode, value } = parseSearchInput(query);
    if (!value) return;

    // "@123": go straight to that product (it may now exist or still be missing)
    if (mode === "id") {
      openProduct(Number(value));
      return;
    }

    const requestId = ++requestRef.current;
    setSearching(true);
    setFailed(false);
    setResults(null);
    setSearchedFor(value);
    try {
      const response = await api.getProducts(value, "all", 1, MAX_SUGGESTIONS);
      if (requestId !== requestRef.current) return;
      if (!response.success) {
        setFailed(true);
        setResults(null);
        return;
      }
      setResults(response.products || []);
    } catch {
      if (requestId !== requestRef.current) return;
      setFailed(true);
      setResults(null);
    } finally {
      if (requestId === requestRef.current) setSearching(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (searching || !parsed.value) return;
    void runSearch();
  };

  // A new query hides the previous answer until it is submitted again
  const handleChange = (value: string) => {
    setQuery(value);
    setResults(null);
    setFailed(false);
  };

  return (
    <section className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/50 p-4 text-start dark:border-blue-900/50 dark:bg-blue-950/20 sm:p-5">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
          {t("errors.searchAgain", "Rechercher un autre produit")}
        </h2>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {t(
            "errors.searchAgainHint",
            "Un nom, un mot du nom ou un @ID : les produits correspondants s'affichent.",
          )}
        </p>
      </div>

      <form onSubmit={handleSubmit} autoComplete="off" className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          {isIdMode ? (
            <Hash className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-600 dark:text-amber-400" />
          ) : (
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
          )}
          <Input
            type="search"
            value={query}
            onChange={(e) => handleChange(e.target.value)}
            placeholder={t("products.searchPlaceholder", "Rechercher par nom ou @ID...")}
            aria-label={t("errors.searchAgain", "Rechercher un autre produit")}
            aria-invalid={failed || undefined}
            className={`h-10 bg-white ps-9 pe-3 text-base dark:bg-gray-900 md:text-sm ${
              isIdMode ? "border-amber-300 focus-visible:ring-amber-400 dark:border-amber-700" : ""
            }`}
          />
          {isIdMode && parsed.value && (
            <span className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-400">
              ID: {parsed.value}
            </span>
          )}
        </div>

        <Button
          type="submit"
          disabled={searching || !parsed.value}
          className="h-10 shrink-0 bg-blue-600 px-4 text-white shadow-sm hover:bg-blue-700"
        >
          {searching ? <Loader2 className="animate-spin" /> : <Search />}
          {searching
            ? t("errors.searching", "Recherche…")
            : t("errors.searchAction", "Rechercher")}
        </Button>
      </form>

      {failed ? (
        <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
          {t("errors.searchFailed", "La recherche a échoué. Vérifiez la connexion au serveur.")}
        </p>
      ) : null}

      {results && results.length === 0 && !failed ? (
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {t("errors.searchNoMatch", {
            query: searchedFor,
            defaultValue: "Aucun produit ne correspond à « {{query}} ».",
          })}
        </p>
      ) : null}

      {results && results.length > 0 ? (
        <ul className="space-y-1.5" aria-label={t("errors.searchResults", "Produits trouvés")}>
          {results.map((product) => (
            <li key={product.id}>
              <button
                type="button"
                onClick={() => openProduct(product.id)}
                className="flex w-full items-center gap-3 rounded-lg border border-transparent bg-white px-3 py-2 text-start shadow-sm transition hover:border-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:bg-gray-900/60 dark:hover:border-blue-500/60 dark:hover:bg-gray-900"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
                  <Package className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                    {product.name}
                  </span>
                  <span className="flex min-w-0 items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                    <span dir="ltr" className="shrink-0 font-mono tabular-nums">
                      #{product.id}
                    </span>
                    {product.category_name ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{product.category_name}</span>
                      </>
                    ) : null}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function ProductNotFound({
  productId,
  showBackButton = true,
}: ProductNotFoundProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Direct link / new tab: no in-app history, so "back" goes to the dashboard
  const goBack = useGoBack("/");

  return (
    <>
      <Navbar />

      <main className={PAGE_SHELL}>
        <div className="container mx-auto flex min-h-[calc(100vh-4rem)] items-center justify-center px-4 py-10 sm:px-6">
          <Card className="w-full max-w-xl overflow-hidden rounded-2xl border border-blue-100/80 bg-white/90 shadow-xl backdrop-blur-sm dark:border-blue-900/40 dark:bg-gray-800/90">
            {/* Amber accent strip */}
            <div
              aria-hidden="true"
              className="h-1.5 w-full bg-gradient-to-r from-amber-400 via-orange-500 to-amber-400"
            />

            <CardHeader className="items-center gap-3 px-6 pb-4 pt-8 text-center sm:px-8">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-orange-100 ring-8 ring-orange-50 dark:bg-orange-900/30 dark:ring-orange-950/40">
                <Package className="h-10 w-10 text-orange-600 dark:text-orange-400" />
              </div>
              <CardTitle className="mt-2 text-2xl font-bold tracking-tight text-orange-800 dark:text-orange-400 sm:text-3xl">
                {t("errors.title")}
              </CardTitle>
              <NotFoundBadge />
            </CardHeader>

            <CardContent className="space-y-6 px-6 pb-8 pt-2 text-center sm:px-8">
              <p className="text-base leading-relaxed text-gray-600 dark:text-gray-300">
                {t(
                  "errors.productNotFound",
                  "Désolé, le produit que vous recherchez est introuvable.",
                )}
              </p>

              <SearchedId productId={productId} />

              <ProductSearchRetry />

              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-center">
                {showBackButton && (
                  <Button
                    variant="outline"
                    onClick={goBack}
                    className="h-10 w-full border-blue-200 px-5 text-blue-700 shadow-sm hover:bg-blue-50 hover:text-blue-800 dark:border-blue-700 dark:text-blue-400 dark:hover:bg-blue-900/20 dark:hover:text-blue-300 sm:w-auto"
                  >
                    <ArrowLeft className="rtl:rotate-180" />
                    {t("actions.goBack")}
                  </Button>
                )}

                <Button
                  onClick={() => navigate("/")}
                  className="h-10 w-full bg-blue-600 px-5 text-white shadow-lg transition hover:bg-blue-700 sm:w-auto"
                >
                  <Home />
                  {t("actions.backToDashboard", "Retour au tableau de bord")}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </main>
    </>
  );
}

// Compact version for inline use (e.g. inside another page or panel)
export function ProductNotFoundInline({
  productId,
}: {
  productId?: string | number;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const goBack = useGoBack("/");

  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-blue-100/80 bg-white/90 px-6 py-10 text-center shadow-sm dark:border-blue-900/40 dark:bg-gray-800/90">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-orange-100 ring-8 ring-orange-50 dark:bg-orange-900/30 dark:ring-orange-950/40">
        <Package className="h-8 w-8 text-orange-600 dark:text-orange-400" />
      </div>

      <div className="space-y-2">
        <h3 className="text-lg font-semibold text-orange-800 dark:text-orange-400">
          {t("errors.title")}
        </h3>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          {t("errors.productNotFound")}
        </p>
      </div>

      <NotFoundBadge />

      <SearchedId productId={productId} />

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-center">
        <Button
          variant="outline"
          size="sm"
          onClick={goBack}
          className="border-blue-200 text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:text-blue-400 dark:hover:bg-blue-900/20"
        >
          <ArrowLeft className="rtl:rotate-180" />
          {t("navigation.goBack", "Retour")}
        </Button>
        <Button
          size="sm"
          onClick={() => navigate("/")}
          className="bg-blue-600 text-white hover:bg-blue-700"
        >
          <Home />
          {t("navigation.dashboard", "Tableau de bord")}
        </Button>
      </div>
    </div>
  );
}

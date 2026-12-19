import { createContext, useContext, useMemo } from "react";
import { listCategories } from "@/api/categories";
import { useFetch } from "@/hooks/useFetch";

const CategoriesContext = createContext(null);

/** Loaded once after sign-in and shared by every page that needs a category picker. */
export function CategoriesProvider({ children }) {
  const { data, error, loading, reload } = useFetch(listCategories, []);
  const value = useMemo(() => {
    const categories = data ?? [];
    return {
      categories, loading, error, reload,
      expense: categories.filter((c) => c.type === "expense"),
      income: categories.filter((c) => c.type === "income"),
      byId: Object.fromEntries(categories.map((c) => [c.id, c])),
    };
  }, [data, error, loading, reload]);
  return <CategoriesContext.Provider value={value}>{children}</CategoriesContext.Provider>;
}

export function useCategories() {
  const ctx = useContext(CategoriesContext);
  if (!ctx) throw new Error("useCategories must be used inside <CategoriesProvider>");
  return ctx;
}

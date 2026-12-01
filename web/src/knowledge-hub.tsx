import type { ReactNode } from "react";
import type { Locale } from "./i18n";

// Library routes render their own task-specific headers and controls. This
// shell deliberately adds no second navigation layer or product actions.
export function KnowledgeShell({
  children,
}: {
  locale: Locale;
  role: "admin" | "editor" | "viewer";
  children: ReactNode;
}) {
  return <>{children}</>;
}

/** A zero-result search is not evidence that the organization has no inquiries. */
export function inquiryViewState(input: {
  loading: boolean;
  error: boolean;
  visibleCount: number;
  siteId: string;
  status: string;
  searchText: string;
}) {
  if (input.error) return "error";
  if (input.visibleCount) return "results";
  if (input.loading) return "loading";
  return input.siteId || input.status || input.searchText.trim()
    ? "no-match"
    : "empty";
}

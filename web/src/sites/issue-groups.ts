export type IssueLike = {
  code?: unknown;
  token?: unknown;
  excerpt?: unknown;
};

export type IssueGroup = {
  code: string;
  count: number;
  tokens: string[];
};

export function groupIssues(issues: IssueLike[]): IssueGroup[] {
  const groups: IssueGroup[] = [];
  const index = new Map<string, IssueGroup>();
  for (const issue of issues) {
    const code = typeof issue.code === "string" ? issue.code : "";
    let group = index.get(code);
    if (!group) {
      group = { code, count: 0, tokens: [] };
      index.set(code, group);
      groups.push(group);
    }
    group.count += 1;
    const raw = issue.token ?? issue.excerpt;
    const token = typeof raw === "string" ? raw.trim() : "";
    if (token && !group.tokens.includes(token)) group.tokens.push(token);
  }
  return groups;
}

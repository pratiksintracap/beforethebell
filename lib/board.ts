// Where a pre-IPO company plans to list: the main board of NSE/BSE or an SME platform (NSE Emerge / BSE SME). Pure, no
// server imports: used on investor cards, the deal page, the console and the pipeline filter.
export const BOARDS = [
  { id: "main", label: "Main Board", long: "Main board (NSE / BSE)" },
  { id: "sme", label: "SME", long: "SME platform (NSE Emerge / BSE SME)" },
] as const;
export type Board = (typeof BOARDS)[number]["id"];
export const isBoard = (v: unknown): v is Board => BOARDS.some((b) => b.id === v);
export const boardLabel = (b: string | null | undefined) => BOARDS.find((x) => x.id === b)?.label ?? null;
export const boardLong = (b: string | null | undefined) => BOARDS.find((x) => x.id === b)?.long ?? null;

// What the round sells: new shares (the money goes to the company) or existing shares (the money goes to the sellers).
export const ISSUES = [
  { id: "primary", label: "Primary", long: "Primary: new shares, the money goes to the company" },
  { id: "secondary", label: "Secondary", long: "Secondary: existing shares bought from holders" },
  { id: "mixed", label: "Primary + secondary", long: "Primary and secondary in one round" },
] as const;
export type Issue = (typeof ISSUES)[number]["id"];
export const isIssue = (v: unknown): v is Issue => ISSUES.some((b) => b.id === v);
export const issueLabel = (b: string | null | undefined) => ISSUES.find((x) => x.id === b)?.label ?? null;
export const issueLong = (b: string | null | undefined) => ISSUES.find((x) => x.id === b)?.long ?? null;
/** The issue tag only when the deal type does not already say it ("Pre-IPO primary" needs no "Primary" tag). */
export const issueTag = (issue: string | null | undefined, category: string) => {
  const l = issueLabel(issue);
  return l && !(issue !== "mixed" && category.toLowerCase().includes(issue ?? "")) ? l : null;
};
/** Filter test: "primary" and "secondary" both include mixed rounds. */
export const issueMatch = (issue: string | null | undefined, want: string) => issue === want || (issue === "mixed" && (want === "primary" || want === "secondary"));

/** The site's two shelves. Secondary: existing shares from a holder. Primary: everything else, growth rounds included.
 *  A mixed round sits on both. */
type Round = { issue?: string | null; category: string };
export const onSecondary = (d: Round) => d.issue === "secondary" || d.issue === "mixed" || (!d.issue && /secondary/i.test(d.category));
export const onPrimary = (d: Round) => d.issue === "mixed" || !onSecondary(d);

// The desk's own priority on a deal, so the team works the P1s first instead of reading 50 deals every day. Desk only:
// never shown to investors.
export const PRIORITIES = [
  { id: "p1", label: "P1", long: "P1: push now" },
  { id: "p2", label: "P2", long: "P2: working, steady" },
  { id: "p3", label: "P3", long: "P3: parked, check monthly" },
] as const;
export type Priority = (typeof PRIORITIES)[number]["id"];
export const isPriority = (v: unknown): v is Priority => PRIORITIES.some((b) => b.id === v);
export const priorityLabel = (b: string | null | undefined) => PRIORITIES.find((x) => x.id === b)?.label ?? null;
/** Sort key: P1 first, unset last. */
export const priorityRank = (b: string | null | undefined) => (b === "p1" ? 0 : b === "p2" ? 1 : b === "p3" ? 2 : 3);

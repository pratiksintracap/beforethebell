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

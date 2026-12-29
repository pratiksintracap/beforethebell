// Which database the site runs on. "us" is the original (US East); "sg" is the copy in Singapore, reached through the
// SG_* variables. The move is made by changing this one word (and the function region in vercel.json) and deploying;
// changing it back and deploying undoes it. See lib/db-move.ts.
export const DB_TARGET = "sg" as "us" | "sg";

/** Who is acting: a Before the Bell desk member (super admin or analyst), or the desk assistant (Claude) through the sealed exchange. */
export type OwnerActor = { kind: "owner"; userId: number; name: string; email: string };
export type AgentActor = { kind: "agent"; runId: string };
export type Actor = OwnerActor | AgentActor;

export class ValidationError extends Error {}
export class NotFoundError extends Error {}
export class ForbiddenError extends Error {}

/** Database context for an actor. */
export function ctxOf(a: Actor) {
  return a.kind === "owner" ? ({ role: "owner", userId: a.userId } as const) : ({ role: "agent" } as const);
}

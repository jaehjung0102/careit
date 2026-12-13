import { createSession } from "../../_lib/session";
import { HandoverError, type HandoverActor } from "../../handovers/_lib/contract";

export function draftAccess() {
  const session = createSession();
  async function authorizeResident(actor: HandoverActor, resident: string) {
    const team = await session.team(actor);
    const rows = await session.rows<{ id: string }>(actor, "residents",
      { select: "id", id: "eq." + resident, team_id: "eq." + team });
    if (rows.length !== 1 || rows[0].id !== resident)
      throw new HandoverError("NOT_FOUND", "어르신을 찾을 수 없습니다.");
  }
  return { ...session, authorizeResident };
}

import { createSession, unavailable } from "../../_lib/session";
import { HandoverError, HANDOVER_STATUSES, type Handover, type ImplementedHandoverEvent } from "./contract";
import type { CreateHandoverDependencies, HandoverRepository } from "./create-handover";
import type { HandoverDetailRepository, ActionResult } from "./handover-detail";
import type { HandoverListRepository } from "./list-handovers";

function verify(row: Handover, id: string) {
  if (!row || row.id !== id || !id || !HANDOVER_STATUSES.includes(row.status)
    || !Number.isSafeInteger(row.version) || row.version < 1 || !Number.isFinite(Date.parse(row.due_at))
    || !Number.isFinite(Date.parse(row.created_at))) unavailable();
}

// The SQL transaction owns the locked state transitions and replay check.
// Do not run the in-memory builder before the lock: retries can be past due.
export function storage(): CreateHandoverDependencies & {
  repository: HandoverRepository & HandoverDetailRepository & HandoverListRepository;
} {
  const session = createSession();
  const repository: HandoverRepository & HandoverDetailRepository & HandoverListRepository = {
    dataSource: "database",
    async createOnce(actor, input) {
      const saved = await session.rpc<{ handover: Handover; created: boolean }>(
        actor, "b2_write_handover", { p_id: input.id, p_action: "create", p_input: input });
      if (typeof saved?.created !== "boolean" || saved.handover?.sender_id !== actor.id) unavailable();
      verify(saved.handover, input.id);
      return saved;
    },
    async listVisible(actor, query, asOf) {
      const rows = await session.rpc<Handover[]>(actor, "b2_list_handovers",
        { p_query: query, p_at: asOf.toISOString() });
      if (!Array.isArray(rows)) unavailable();
      for (const row of rows) verify(row, row?.id);
      return rows;
    },
    async readVisible(actor, id) {
      const value = await session.rpc<{ handover: Handover; events: ImplementedHandoverEvent[] } | null>(
        actor, "b2_read_handover", { p_id: id });
      if (value === null) return null;
      verify(value.handover, id);
      if (!Array.isArray(value.events) || value.events.length !== value.handover.version
        || value.events.some(e => e.handover_id !== id)) unavailable();
      return value;
    },
    async changeOnce(actor, id, input) {
      const result = await session.rpc<ActionResult>(actor, "b2_write_handover",
        { p_id: id, p_action: input.action, p_input: input });
      verify(result?.handover, id);
      if (result.event?.request_id !== input.request_id || result.event.actor_id !== actor.id
        || result.event.handover_id !== id || result.event.action !== input.action) unavailable();
      return result;
    },
  };
  return {
    authenticate: session.authenticate, repository,
    async authorizeCreate(actor, input) {
      const team = await session.team(actor);
      const rows = await session.rows<{id: string}>(actor, "observations", {
        select: "id", id: "in.(" + input.observation_ids.join(",") + ")",
        resident_id: "eq." + input.resident_id, team_id: "eq." + team,
      });
      if (rows.length !== input.observation_ids.length) {
        throw new HandoverError("NOT_FOUND", "근거 기록을 확인해 주세요.");
      }
    },
  };
}

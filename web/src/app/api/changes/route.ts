import { createSession, unavailable } from "../_lib/session";
import { HandoverError } from "../handovers/_lib/contract";
import { createGetChanges } from "./_lib/get-changes";
import type { ComparisonObservation } from "../../../lib/analytics/changes";

type Snapshot = { current: ComparisonObservation; history: ComparisonObservation[]; complete: boolean };

export async function GET(request: Request) {
  const session = createSession();
  let snapshot: Snapshot | null = null;
  return createGetChanges({
    authenticate: session.authenticate,
    repository: {
      dataSource: "database",
      async getVisibleCurrent(actor, id, now) {
        const team = await session.team(actor);
        try {
          snapshot = await session.rpc<Snapshot | null>(actor, "b2_comparison_snapshot",
            { p_team: team, p_id: id, p_at: now.toISOString() });
          if (snapshot === null) return null;
          if (!snapshot?.current || !Array.isArray(snapshot.history) || snapshot.complete !== true) unavailable();
          return { record: snapshot.current, access_scope: "facility" };
        } catch (error) {
          if (!(error instanceof HandoverError) || error.code !== "DEPENDENCY_NOT_READY") throw error;
        }
        // #74 legacy rows have no approved inputs. Expose only the identity;
        // no category, timestamp, or water value may become an approved fact.
        const rows = await session.rows<{ id: string; resident_id: string }>(actor, "observations", {
          select: "id,resident_id", id: "eq." + id, team_id: "eq." + team,
        });
        if (!rows.length) return null;
        return { record: { id: rows[0].id, resident_id: rows[0].resident_id, observed_at: null,
          fields: {}, water_measurement: null }, access_scope: "facility" };
      },
      async readAllVisibleHistory(_actor, query) {
        if (!snapshot || snapshot.current.id !== query.current_observation_id) unavailable();
        return { records: snapshot.history, complete: snapshot.complete };
      },
    },
  })(request);
}

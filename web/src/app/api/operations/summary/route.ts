import { createSession, unavailable } from "../../_lib/session";
import { HandoverError } from "../../handovers/_lib/contract";
import type { OperationsHandover, OperationsObservation } from "../../../../lib/analytics/operations-summary";
import { createGetOperationsSummary } from "./_lib/get-operations-summary";

export async function GET(request: Request) {
  const session = createSession();
  return createGetOperationsSummary({
    authenticate: session.authenticate, dataSource: "database",
    async readAuthorizedSnapshot(actor, evaluatedAt) {
      const team = await session.team(actor);
      try {
        const result = await session.rpc<{ observations: OperationsObservation[]; handovers: OperationsHandover[] }>(
          actor, "b2_operations_snapshot", { p_team: team, p_at: evaluatedAt });
        if (!Array.isArray(result?.observations) || !Array.isArray(result?.handovers)) unavailable();
        return { ...result, complete: true };
      } catch (error) {
        // Only an absent RPC permits the observation-only path on the #71 schema.
        if (!(error instanceof HandoverError) || error.code !== "DEPENDENCY_NOT_READY") throw error;
      }
      const observations = await session.rows<OperationsObservation>(actor, "observation_export_rows", {
        select: "id,created_at,reflection_status", team_id: "eq." + team, created_at: "lte." + evaluatedAt,
      });
      return { observations, handovers: null, complete: true };
    },
  })(request);
}

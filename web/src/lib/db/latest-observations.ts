import { createClient } from "@/lib/supabase/client";

export type LatestVisibleObservation = {
  resident_id: string; team_id: string | null; current_observation_id: string;
  observation_version: number; created_at: string; observed_at: null; comparison_ready: false;
};
export type LatestVisibleObservationsPage = {
  data: LatestVisibleObservation[]; next_cursor: string | null;
  meta: { data_source: "database"; evaluated_at: string; selection_basis: "latest_stored";
    missing_comparison_context: string[] };
};

// NULL team selects private records only; an explicit team selects that team's RLS-visible rows.
export async function listLatestVisibleObservations(input: {
  teamId?: string; afterResidentId?: string; limit?: number;
} = {}): Promise<LatestVisibleObservationsPage> {
  const client = createClient();
  const identity = await client.auth.getUser();
  if (identity.error) throw identity.error;
  if (!identity.data.user || identity.data.user.is_anonymous) throw new Error("GitHub 로그인이 필요합니다.");
  const { data, error } = await client.rpc("list_latest_visible_observations", {
    p_team_id: input.teamId ?? null, p_after_resident_id: input.afterResidentId ?? null,
    p_limit: input.limit ?? 100,
  });
  if (error) throw error;
  return data as LatestVisibleObservationsPage;
}

import { createClient } from "@/lib/supabase/client";
import type { ExportSnapshot } from "./export-format";
export type { ObservationExportRow, ExportSnapshot, ReflectionStatus } from "./export-format";
export type ExportSelection = { id: string; version: number; reflection_revision: number };
export type ReflectionState = {
  observation_id: string; observation_version: number; status: "pending" | "reflected" | null;
  revision: number; updated_at: string | null; updated_by: string | null;
};

async function ready() {
  const client = createClient();
  const { data, error } = await client.auth.getUser();
  if (error) throw error;
  if (!data.user || data.user.is_anonymous) throw new Error("GitHub 로그인이 필요합니다.");
  return client;
}

// One page is never the complete export. Follow next_cursor and retain the selected versions.
export async function listObservationExportData(input: { after?: string; limit?: number; teamId?: string } = {}) {
  const client = await ready();
  const { data, error } = await client.rpc("list_observation_export_data", {
    p_after: input.after ?? null, p_limit: input.limit ?? 100, p_team_id: input.teamId ?? null,
  });
  if (error) throw error;
  return data as ExportSnapshot & { next_cursor: string | null };
}

// Call immediately before CSV/PDF output. A changed row/state makes the whole selection fail.
export async function prepareObservationExport(items: ExportSelection[]) {
  const client = await ready();
  const { data, error } = await client.rpc("prepare_observation_export", { p_items: items });
  if (error) throw error;
  return data as ExportSnapshot;
}

export async function setObservationReflection(input: ExportSelection & {
  status: "pending" | "reflected"; request_id: string;
}) {
  const client = await ready();
  const { data, error } = await client.rpc("set_observation_reflection", {
    p_id: input.id, p_version: input.version, p_expected_revision: input.reflection_revision,
    p_status: input.status, p_request_id: input.request_id,
  }).single<ReflectionState>();
  if (error) throw error;
  return data;
}

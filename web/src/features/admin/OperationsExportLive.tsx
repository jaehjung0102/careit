"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { describeConnection, type ApiFailure, type ConnectionNotice as Notice } from "@/features/connection/apiClient";
import { ConnectionNotice } from "@/features/connection/ConnectionNotice";
import { createExportTable, type ObservationExportRow } from "@/lib/db/export-format";
import { listObservationExportData, prepareObservationExport, setObservationReflection } from "@/lib/db/exports";
import { OperationsExport, type LiveExport } from "./OperationsExport";
import {
  EXPORT_BATCH, MAX_EXPORT_PAGES, applyReflection, chunk, classifyDbError, mergeSnapshots, selectionOf, toExportRecord,
} from "./exportData";
import { kstStamp, type ExportRecord } from "./operationsContract";

type LoadState =
  | null
  | { ok: true; rows: ObservationExportRow[]; truncated: boolean; evaluatedAt: string }
  | { ok: false; error: ApiFailure };

async function loadAll(): Promise<{ rows: ObservationExportRow[]; truncated: boolean; evaluatedAt: string }> {
  const rows: ObservationExportRow[] = [];
  let after: string | undefined;
  let evaluatedAt = "";
  for (let page = 0; page < MAX_EXPORT_PAGES; page++) {
    const res = await listObservationExportData({ after, limit: EXPORT_BATCH });
    rows.push(...res.data);
    evaluatedAt = res.meta.evaluated_at;
    if (!res.next_cursor) return { rows, truncated: false, evaluatedAt };
    after = res.next_cursor;
  }
  return { rows, truncated: true, evaluatedAt };
}

// #14: 로그인한 사용자가 볼 수 있는 실제 기록(#21 list_observation_export_data)을 먼저 불러온다.
// 로그인 전이거나 배포 DB에 출력 함수가 없을 때만 예시 기록을 '예시 데이터'로 보여 준다.
export function OperationsExportLive({ sample }: { sample: readonly ExportRecord[] }) {
  const [state, setState] = useState<LoadState>(null);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => {
    setState(null);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadAll()
      .then((r) => { if (!cancelled) setState({ ok: true, ...r }); })
      .catch((e: unknown) => { if (!cancelled) setState({ ok: false, error: classifyDbError(e) }); });
    return () => { cancelled = true; };
  }, [attempt]);

  const rows = state?.ok ? state.rows : null;
  const records = useMemo(() => (rows ? rows.map(toExportRecord) : []), [rows]);

  const live = useMemo<LiveExport>(() => ({
    async prepare(selected) {
      const selection = selectionOf(selected);
      const parts = [];
      for (const batch of chunk(selection)) parts.push(await prepareObservationExport(batch));
      return createExportTable(mergeSnapshots(parts, selection));
    },
    async reflect(record) {
      const result = await setObservationReflection({
        id: record.id, version: record.version, reflection_revision: record.reflection_revision,
        status: "reflected", request_id: crypto.randomUUID(),
      });
      setState((s) => (s?.ok
        ? { ...s, rows: s.rows.map((r) => (r.id === record.id && r.version === record.version ? applyReflection(r, result) : r)) }
        : s));
    },
    reload,
  }), [reload]);

  if (state?.ok) {
    const notice: Notice = {
      tone: "teal",
      title: `실제 기록 · ${state.rows.length}건`,
      detail: `${state.truncated ? `처음 ${state.rows.length}건만 불러왔어요. ` : ""}볼 수 있는 저장 기록을 ${kstStamp(state.evaluatedAt)}(서울) 기준으로 불러왔어요.`,
      showSample: false,
      canRetry: true,
    };
    return (
      <div className="space-y-3">
        <ConnectionNotice notice={notice} onRetry={reload} />
        <OperationsExport records={records} isMock={false} live={live} />
      </div>
    );
  }

  const notice = describeConnection(state === null ? null : { ok: false, error: state.error });
  return (
    <div className="space-y-3">
      <ConnectionNotice notice={notice} onRetry={reload} />
      {notice.showSample && <OperationsExport records={sample} isMock />}
    </div>
  );
}

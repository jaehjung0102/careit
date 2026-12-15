"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { SectionTitle } from "@/components/ui";
import { listLatestVisibleObservations, type LatestVisibleObservation } from "@/lib/db/latest-observations";
import { loadTeamDirectory, type Resident, type TeamMembership } from "@/lib/db/residents";
import { getAccessToken } from "@/features/connection/useApiResource";
import GitHubSignInButton from "@/components/GitHubSignInButton";
import { fetchChanges } from "./changeApi";
import { ChangeCard } from "./ChangeCard";
import { STATUS_DISPLAY, kstDateTime, type ChangesData } from "./changeContract";

type Directory = { memberships: TeamMembership[]; residents: Resident[] };
type Result = { kind: "loading" } | { kind: "ready"; data: ChangesData } | { kind: "error"; message: string };

async function loadLatestTeamRecords(teamId: string): Promise<LatestVisibleObservation[]> {
  const records: LatestVisibleObservation[] = [];
  let afterResidentId: string | undefined;
  do {
    const page = await listLatestVisibleObservations({ teamId, afterResidentId, limit: 200 });
    records.push(...page.data);
    afterResidentId = page.next_cursor ?? undefined;
  } while (afterResidentId);
  return records;
}

export function ChangeList() {
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [observations, setObservations] = useState<LatestVisibleObservation[]>([]);
  const [loadedTeamId, setLoadedTeamId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [observationId, setObservationId] = useState("");
  const [directoryError, setDirectoryError] = useState("");
  // 로그인 전이면 팀 정보를 부르지 않고 로그인 안내를 보여 준다(오류로 보이지 않게).
  const [needsLogin, setNeedsLogin] = useState(false);
  const [result, setResult] = useState<Result>({ kind: "loading" });
  const [reload, setReload] = useState(0);
  const refresh = useCallback(() => { setResult({ kind: "loading" }); setLoadedTeamId(""); setReload((value) => value + 1); }, []);

  useEffect(() => {
    let active = true;
    getAccessToken().then((token) => {
      if (!active) return null;
      setNeedsLogin(!token);
      return token ? loadTeamDirectory() : null;
    }).then((value) => {
      if (!active || !value) return;
      setDirectory(value);
      setTeamId((previous) => previous && value.memberships.some((m) => m.team_id === previous)
        ? previous : value.memberships[0]?.team_id ?? "");
      setDirectoryError("");
    }).catch((error: unknown) => {
      if (active) setDirectoryError(error instanceof Error ? error.message : "팀 정보를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
    });
    return () => { active = false; };
  }, [reload]);

  useEffect(() => {
    if (!teamId) return;
    let active = true;
    loadLatestTeamRecords(teamId).then((rows) => {
      if (!active) return;
      setObservations(rows);
      setLoadedTeamId(teamId);
      setObservationId((previous) => rows.some((row) => row.current_observation_id === previous) ? previous : rows[0]?.current_observation_id ?? "");
    }).catch((error: unknown) => {
      if (active) { setLoadedTeamId(teamId); setResult({ kind: "error", message: error instanceof Error ? error.message : "기록을 불러오지 못했습니다." }); }
    });
    return () => { active = false; };
  }, [teamId, reload]);

  const selected = useMemo(() => observations.find((row) => row.current_observation_id === observationId), [observations, observationId]);
  const resident = directory?.residents.find((row) => row.id === selected?.resident_id && row.team_id === teamId);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    fetchChanges(selected.resident_id, selected.current_observation_id, getAccessToken).then((response) => {
      if (!active) return;
      setResult(response.ok ? { kind: "ready", data: response.data }
        : { kind: "error", message: response.error.message });
    });
    return () => { active = false; };
  }, [selected, reload]);

  const counts = result.kind === "ready" ? result.data.results.reduce((summary, item) => {
    if (item.status === "changed") summary.changed++;
    else if (item.status === "unchanged") summary.unchanged++;
    else if (!STATUS_DISPLAY[item.status].compared) summary.notCompared++;
    return summary;
  }, { changed: 0, unchanged: 0, notCompared: 0 }) : null;

  return (
    <section className="panel">
      <div className="space-y-3 px-5 pb-4 pt-[22px] sm:px-6">
        <SectionTitle title="확인할 변화" subtitle="선택한 기록을 이전 7일의 승인된 기록과 비교합니다." />
        {needsLogin ? (
          <div className="space-y-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-700">
            <p>변화를 확인하려면 로그인해 주세요. 로그인하면 소속 팀의 기록을 이전 기록과 비교해 보여 줘요.</p>
            <GitHubSignInButton />
          </div>
        ) : directoryError ? (
          <div className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800" role="alert">
            {directoryError} <button type="button" onClick={refresh} className="ml-2 font-bold underline">다시 시도</button>
          </div>
        ) : directory && directory.memberships.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">소속 팀이 없습니다. 팀 등록 후 다시 확인해 주세요.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {directory && directory.memberships.length > 1 && (
              <label className="text-sm font-bold text-slate-700">소속 팀
                <select value={teamId} onChange={(event) => { setObservations([]); setObservationId(""); setLoadedTeamId(""); setResult({ kind: "loading" }); setTeamId(event.target.value); }} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 font-normal">
                  {directory.memberships.map((member) => <option key={member.team_id} value={member.team_id}>{member.teams.name}</option>)}
                </select>
              </label>
            )}
            {observations.length > 0 && (
              <label className="text-sm font-bold text-slate-700">비교할 관찰 기록
                <select value={observationId} onChange={(event) => { setResult({ kind: "loading" }); setObservationId(event.target.value); }} className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 font-normal">
                  {observations.map((row) => {
                    const person = directory?.residents.find((item) => item.id === row.resident_id && item.team_id === teamId);
                    return <option key={row.current_observation_id} value={row.current_observation_id}>{person?.name ?? "어르신"} · {kstDateTime(row.created_at)} 저장</option>;
                  })}
                </select>
              </label>
            )}
          </div>
        )}
      </div>
      {directory && teamId && loadedTeamId === teamId && observations.length === 0 && result.kind !== "error" ? (
        <p className="mx-5 mb-5 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500 sm:mx-6">비교할 팀 관찰 기록이 없습니다.</p>
      ) : result.kind === "loading" && teamId ? (
        <p className="px-5 pb-5 text-sm text-slate-500 sm:px-6">변화를 불러오는 중입니다.</p>
      ) : result.kind === "error" ? (
        <div className="mx-5 mb-5 rounded-xl border border-rose-100 bg-rose-50 p-5 text-sm sm:mx-6" role="alert">
          <p className="font-bold text-rose-800">변화를 확인하지 못했어요</p>
          <p className="mt-1 text-rose-700">{result.message}</p>
          <button type="button" onClick={refresh} className="mt-3 font-bold text-rose-700 underline">다시 시도</button>
        </div>
      ) : result.kind === "ready" && selected && counts ? (
        <>
          <p className="px-5 pb-3 text-xs text-slate-500 sm:px-6">변화 있음 {counts.changed} · 변화 없음 {counts.unchanged} · 비교하지 않음 {counts.notCompared} <span className="text-slate-400">(식사·수분 항목 기준)</span></p>
          <ul className="px-5 pb-5 sm:px-6 sm:pb-6">
            <ChangeCard name={resident?.name ?? "어르신"} room={resident?.room ?? ""} observedLabel={`${kstDateTime(selected.created_at)} 저장`} data={result.data} />
          </ul>
        </>
      ) : null}
    </section>
  );
}

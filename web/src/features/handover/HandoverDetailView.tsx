"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { ApiFailure } from "@/features/connection/apiClient";
import { HandoverActionPanel, type PatchSubmitter } from "./HandoverActionPanel";
import { fetchHandoverDetail, patchHandover, useHandoverMode, useLiveNames, type HandoverDetailData } from "./handoverApi";
import { HandoverConnection, HandoverLoadError } from "./HandoverConnection";
import { HandoverDemoBar } from "./HandoverDemoBar";
import { demoReason, type DemoReason } from "./handoverQuery";
import { HandoverDetail } from "./HandoverDetail";
import { toHandoverItem } from "./handoverData";
import { useHandoverStore } from "./handoverStore";

const NOT_FOUND_TEXT = "없는 인계이거나 볼 수 있는 범위가 아니에요. 같은 팀의 보낸 사람·담당자·관리자만 볼 수 있어요.";

export function HandoverDetailView({ id }: { id: string }) {
  const { mode, retry } = useHandoverMode();
  return (
    <div className="space-y-6">
      <HandoverConnection mode={mode} onRetry={retry} />
      {mode.kind === "live" && <LiveHandoverDetail id={id} userId={mode.userId} />}
      {mode.kind === "demo" && <DemoHandoverDetail id={id} reason={demoReason(mode.reason)} />}
    </div>
  );
}

type Load = { kind: "loading" } | { kind: "ready"; data: HandoverDetailData } | { kind: "error"; error: ApiFailure };

const submitLive: PatchSubmitter = (id, body) => patchHandover(id, body);

function LiveHandoverDetail({ id, userId }: { id: string; userId: string }) {
  const { names } = useLiveNames(userId);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let active = true;
    fetchHandoverDetail(id).then((r) => {
      if (!active) return;
      setLoad(r.ok ? { kind: "ready", data: r.data } : { kind: "error", error: r.error });
    });
    return () => { active = false; };
  }, [id, attempt]);

  if (load.kind === "loading") return <p role="status" className="panel p-6 text-center text-sm text-slate-500">인계를 불러오는 중이에요…</p>;
  if (load.kind === "error") {
    return (
      <div className="space-y-3">
        <HandoverLoadError error={load.error} notFoundText={NOT_FOUND_TEXT} onRetry={() => { setLoad({ kind: "loading" }); reload(); }} />
        <Link href="/handovers" className="text-link inline-block">인계 목록으로</Link>
      </div>
    );
  }

  const { handover, events } = load.data;
  const ordered = [...events].sort((a, b) => a.version_after - b.version_after);
  return (
    <HandoverDetail
      handover={handover}
      events={ordered}
      item={toHandoverItem(handover, names)}
      names={names}
      demo={false}
      actions={
        <HandoverActionPanel
          // 다시 불러와도 완료 안내·충돌 안내가 사라지지 않게 같은 패널을 유지한다. 새 동작은 항상 최신 version을 쓴다.
          key={handover.id}
          handover={handover}
          actorId={userId}
          submitPatch={submitLive}
          staffOptions={null}
          names={names}
          demo={false}
          // 성공 응답의 이벤트를 붙이는 대신 서버의 전체 이력을 다시 받는다(재시도 응답은 최초 이벤트라 순서가 다를 수 있음).
          onChanged={reload}
          onConflict={reload}
        />
      }
    />
  );
}

function DemoHandoverDetail({ id, reason }: { id: string; reason: DemoReason }) {
  const { handovers, events, actorId } = useHandoverStore();
  const handover = handovers.find((h) => h.id === id);

  if (!handover) {
    return (
      <section className="panel p-6 text-center">
        <p className="text-sm text-slate-600">인계를 찾을 수 없어요. 삭제되었거나 볼 수 있는 범위가 아닐 수 있어요.</p>
        <Link href="/handovers" className="text-link mt-3 inline-block">인계 목록으로</Link>
      </section>
    );
  }

  const ordered = [...(events[id] ?? [])].sort((a, b) => a.version_after - b.version_after);
  return (
    <div className="space-y-6">
      <HandoverDemoBar reason={reason} />
      <HandoverDetail
        handover={handover}
        events={ordered}
        item={toHandoverItem(handover)}
        actions={<HandoverActionPanel key={`${handover.id}:${actorId}`} handover={handover} actorId={actorId} />}
      />
    </div>
  );
}

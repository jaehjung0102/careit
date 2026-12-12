import summaryExample from "../../app/api/operations/summary/example-response.json";
import type { ExportRecord, OperationsSummaryResponse } from "./operationsContract";

// #29 집계 예시(B2-05 PR #65)를 그대로 쓴다. 2026-11-25 14:00 KST 기준.
export const MOCK_SUMMARY = summaryExample as OperationsSummaryResponse;

// record-1~3은 #65 fixture와 같은 id·저장 시각·반영 상태에 화면·내보내기 값을 더한 가상 데이터.
// record-4는 값이 비어 있는 과거 기록 표시를 확인하려고 F2가 추가했다. #71 merge 후 실제 조회로 교체한다.
export const MOCK_EXPORT_RECORDS: readonly ExportRecord[] = [
  {
    id: "record-1",
    resident_id: "resident-1",
    resident_name: "김영희",
    room: "201호",
    version: 1,
    observed_at: "2026-11-24T23:30:00+09:00",
    created_at: "2026-11-25T00:00:00+09:00",
    meal_period: null,
    meal: null,
    water: "보통",
    approved_text: "밤 순회 때 깨어 계셨고, 물을 보통 정도 드셨어요.",
    reflection_status: "reflected",
    reflection_revision: 2,
    reflected_at: "2026-11-25T09:20:00+09:00",
  },
  {
    id: "record-2",
    resident_id: "resident-2",
    resident_name: "박철수",
    room: "203호",
    version: 2,
    observed_at: "2026-11-25T10:50:00+09:00",
    created_at: "2026-11-25T11:00:00+09:00",
    meal_period: "아침",
    meal: "절반",
    water: "적음",
    approved_text: "아침 식사를 절반 드셨고, 수분 섭취는 적었어요.",
    reflection_status: "pending",
    reflection_revision: 1,
    reflected_at: null,
  },
  {
    id: "record-3",
    resident_id: "resident-3",
    resident_name: "이순자",
    room: "205호",
    version: 1,
    observed_at: "2026-11-24T18:10:00+09:00",
    created_at: "2026-11-24T23:59:00+09:00",
    meal_period: "저녁",
    meal: "전량",
    water: "충분",
    approved_text: "저녁 식사를 전량 드셨고, \"물도 충분히 마셨다\"고 하셨어요.",
    reflection_status: "pending",
    reflection_revision: 1,
    reflected_at: null,
  },
  {
    // F2 추가: 현재 DB처럼 관찰 시각·승인 문장이 없고, 권한상 이름·호실이 보이지 않는 기록.
    // 11/23 저장·반영 완료라 #29 예시의 '오늘 저장 2'와 '반영 대기 2'는 그대로다.
    id: "record-4",
    resident_id: "resident-4",
    resident_name: null,
    room: null,
    version: 1,
    observed_at: null,
    created_at: "2026-11-23T16:20:00+09:00",
    meal_period: "점심",
    meal: "3/4",
    water: "보통",
    approved_text: null,
    reflection_status: "reflected",
    reflection_revision: 1,
    reflected_at: "2026-11-24T09:00:00+09:00",
  },
];

export function getSampleOperations() {
  return { summary: MOCK_SUMMARY, records: MOCK_EXPORT_RECORDS.map((r) => ({ ...r })) };
}

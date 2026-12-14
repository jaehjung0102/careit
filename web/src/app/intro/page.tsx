import type { Metadata } from "next";
import { ServiceIntroPage } from "@/components/ServiceIntro";

export const metadata: Metadata = { title: "돌봄잇 소개 | 돌봄 기록과 인계" };

export default function IntroPage() {
  return <ServiceIntroPage />;
}

import { createOpenAIPostDraft } from "./_lib/openai-post-draft";
import { draftAccess } from "./_lib/access";

export async function POST(request: Request) {
  const { authenticate, authorizeResident } = draftAccess();
  return createOpenAIPostDraft({
    authenticate, authorizeResident,
    openai: { apiKey: process.env.OPENAI_API_KEY ?? "", model: process.env.OPENAI_DRAFT_MODEL || undefined },
  })(request);
}

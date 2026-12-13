import { createOpenAIDraftProvider, openAIDraftOptionsFromEnv } from "../../../lib/ai/drafts/openai-provider";
import { createPostDraft } from "./_lib/post-draft";
import { draftAccess } from "./_lib/access";

export async function POST(request: Request) {
  const { authenticate, authorizeResident } = draftAccess();
  return createPostDraft({
    authenticate, authorizeResident,
    provider: {
      generate(input, context) {
        const options = openAIDraftOptionsFromEnv(process.env);
        return createOpenAIDraftProvider(options).generate(input, context);
      },
    },
  })(request);
}

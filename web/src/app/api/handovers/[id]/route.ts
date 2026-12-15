import { createHandoverDetail } from "../_lib/handover-detail";

import { storage } from "../_lib/storage";
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  return createHandoverDetail(storage()).get(request, (await context.params).id);
}

export async function PATCH(request: Request, context: Context) {
  return createHandoverDetail(storage()).patch(request, (await context.params).id);
}

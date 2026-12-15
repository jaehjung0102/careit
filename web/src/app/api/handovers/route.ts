import { createPostHandover } from "./_lib/create-handover";
import { createGetHandovers } from "./_lib/list-handovers";

import { storage } from "./_lib/storage";

export async function POST(request: Request) { return createPostHandover(storage())(request); }
export async function GET(request: Request) { return createGetHandovers(storage())(request); }

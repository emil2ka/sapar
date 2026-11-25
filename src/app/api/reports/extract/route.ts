import { defaultDeps, handleExtract } from "@/server/handlers";

export async function POST(request: Request): Promise<Response> {
  return handleExtract(request, defaultDeps());
}

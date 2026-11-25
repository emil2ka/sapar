import { defaultDeps, handleOptions, handleExtract } from "@/server/handlers";

export async function POST(request: Request): Promise<Response> {
  return handleExtract(request, defaultDeps());
}

export function OPTIONS(request: Request): Response {
  return handleOptions(request, defaultDeps());
}

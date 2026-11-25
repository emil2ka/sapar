import { defaultDeps, handleOptions, handleExplain } from "@/server/handlers";

export async function POST(request: Request): Promise<Response> {
  return handleExplain(request, defaultDeps());
}

export function OPTIONS(request: Request): Response {
  return handleOptions(request, defaultDeps());
}

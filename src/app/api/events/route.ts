import { defaultDeps, handleOptions, handleEvents } from "@/server/handlers";

export async function GET(request: Request): Promise<Response> {
  return handleEvents(request, defaultDeps());
}

export function OPTIONS(request: Request): Response {
  return handleOptions(request, defaultDeps());
}

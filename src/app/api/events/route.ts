import { defaultDeps, handleEvents } from "@/server/handlers";

export async function GET(request: Request): Promise<Response> {
  return handleEvents(request, defaultDeps());
}

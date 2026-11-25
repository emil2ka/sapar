import { defaultDeps, handleExplain } from "@/server/handlers";

export async function POST(request: Request): Promise<Response> {
  return handleExplain(request, defaultDeps());
}

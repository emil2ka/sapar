import { defaultDeps, handleOptions, handleSubmitReport } from "@/server/handlers";

export async function POST(request: Request): Promise<Response> {
  return handleSubmitReport(request, defaultDeps());
}

export function OPTIONS(request: Request): Response {
  return handleOptions(request, defaultDeps());
}

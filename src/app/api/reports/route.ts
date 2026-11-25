import { defaultDeps, handleSubmitReport } from "@/server/handlers";

export async function POST(request: Request): Promise<Response> {
  return handleSubmitReport(request, defaultDeps());
}

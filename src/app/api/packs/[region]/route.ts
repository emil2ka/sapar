import { defaultDeps, handleOptions, handlePack } from "@/server/handlers";

export async function GET(request: Request, { params }: RouteContext<"/api/packs/[region]">): Promise<Response> {
  const { region } = await params;
  return handlePack(request, region, defaultDeps());
}

export function OPTIONS(request: Request): Response {
  return handleOptions(request, defaultDeps());
}

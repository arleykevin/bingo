import { readAuth, respond } from "@/lib/http";
import { getView } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };

export async function GET(request: Request, { params }: Context) {
  return respond(async () => {
    const { code } = await params;
    return getView(code, readAuth(request), request.headers.get("x-heartbeat"));
  });
}

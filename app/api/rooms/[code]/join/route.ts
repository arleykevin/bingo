import { readBody, respond } from "@/lib/http";
import { joinRoom } from "@/lib/rooms";

type Context = { params: Promise<{ code: string }> };

export async function POST(request: Request, { params }: Context) {
  return respond(async () => {
    const { code } = await params;
    const body = await readBody(request);
    return joinRoom(code, body.name);
  });
}

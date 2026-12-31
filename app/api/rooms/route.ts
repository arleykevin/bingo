import { readBody, respond } from "@/lib/http";
import { createRoom } from "@/lib/rooms";

export async function POST(request: Request) {
  return respond(async () => {
    const body = await readBody(request);
    return createRoom(body.name);
  });
}

import { respond } from "@/lib/http";
import { createRoom } from "@/lib/rooms";

export async function POST() {
  return respond(() => createRoom());
}

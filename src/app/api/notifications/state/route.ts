import { withUser } from "@/lib/db";
import { loadState } from "@/lib/notifications";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

// What the screen polls to stay current: the signed-in person's unread count and a token that changes when their notifications change. Nothing
// else, and only their own (my_notification_state). The session is checked without counting as activity, so polling never keeps an idle session
// alive; a signed-out or expired session gets 401 and the screen simply stops updating.
export async function GET() {
  const s = await getSession({ touch: false });
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (!s || s.mustChange) return Response.json({ error: "signed out" }, { status: 401, headers });
  try { return Response.json(await withUser(s.id, (tx) => loadState(tx)), { headers }); }
  catch { return Response.json({ error: "unavailable" }, { status: 503, headers }); }
}

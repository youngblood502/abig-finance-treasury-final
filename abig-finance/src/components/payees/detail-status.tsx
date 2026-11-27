import { Badge } from "@/components/ui/badge";

/** What details that were never accepted in the earlier application carry wherever someone decides about them. Nothing for any other status: it is history and decides nothing. */
export function DetailStatus({ status }: { status: string | null | undefined }) {
  if (status !== "PENDING" && status !== "REJECTED") return null;
  return <Badge variant="warning">{status === "REJECTED" ? "Was rejected" : "Was never verified"}</Badge>;
}

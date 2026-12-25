export type Message = {
  ride: string;
  seq: number;
  sender: "passenger" | "driver";
  nonce: string;
  body: string;
  sent_at: string;
};

function valid(row: Partial<Message> | null, ride: string): row is Message {
  return (
    !!row &&
    row.ride === ride &&
    Number.isInteger(row.seq) &&
    row.seq! > 0 &&
    row.seq! <= 200 &&
    (row.sender === "passenger" || row.sender === "driver") &&
    typeof row.body === "string" &&
    !!row.body &&
    typeof row.nonce === "string" &&
    typeof row.sent_at === "string" &&
    Number.isFinite(Date.parse(row.sent_at))
  );
}

// The cursor only advances across consecutive rows, even when the socket
// overtakes a pending HTTP read or the sender's acknowledgement.
export function chatDelivery(ride: string, render: (rows: Message[]) => void) {
  const rows = new Map<number, Message>();
  let cursor = 0;
  function accept(batch: (Partial<Message> | null)[]) {
    const before = cursor;
    let incomplete = false;
    for (const row of batch) {
      if (!valid(row, ride)) {
        incomplete = true;
        continue;
      }
      if (!rows.has(row.seq)) rows.set(row.seq, row);
    }
    while (rows.has(cursor + 1)) cursor++;
    if (cursor !== before) render(Array.from({ length: cursor }, (_, i) => rows.get(i + 1)!));
    return incomplete || rows.size > cursor;
  }
  return { cursor: () => cursor, accept };
}

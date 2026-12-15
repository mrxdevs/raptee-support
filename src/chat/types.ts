export type Role = "agent" | "rider";
export type Actor = { tenant: string; sub: string; name: string; role: Role };
export type Ticket = {
  id: string;
  ref: string;
  subject: string;
  customer: string;
  category: string;
  channel: string;
  status: "New" | "In progress" | "Awaiting confirmation" | "Closed";
  owner: string | null;
  version: number;
  updated_at: string;
};
export type Message = {
  id: string;
  seq: number;
  kind: "rider" | "agent" | "note";
  author: string;
  body: string;
  created_at: string;
};

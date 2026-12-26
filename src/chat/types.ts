export type Role = "agent" | "rider";
export type Device = {
  customer?: string;
  vin_no: string;
  user_type: string;
  model: string | null;
  reg_no: string | null;
};
export type Actor = {
  tenant: string;
  sub: string;
  cs_id?: string;
  devices?: Device[];
  name: string;
  role: Role;
  channel?: "App" | "Web";
  email?: string;
  admin?: boolean;
  staffRole?: import("./roles").StaffRole;
  permissions?: readonly import("./roles").Permission[];
  revision?: number;
};
export type TypingNotice = {
  type: "typing";
  tenant: string;
  rider: string;
  vin?: string;
  case_id: string;
  sub: string;
  role: Role;
  name: string;
  typing: boolean;
};
export type CompletedSession = {
  session_no: number;
  message_ids: string[];
  id: string;
  started_at: string;
  ended_at: string;
  agent_name: string;
  duration_ms: number;
};
export type Feedback = {
  session_no?: number;
  session_id: string;
  message_id: string;
  rating: number | null;
  comment: string | null;
};
export type Ticket = {
  feedback?: Feedback[];
  active_session?: {
    id: string;
    session_no: number;
    elapsed_ms: number;
  } | null;
  customer_phone?: string | null;
  id: string;
  cs_id?: string | null;
  vin_no?: string | null;
  user_type?: string | null;
  support_code?: string | null;
  last_author?: string;
  last_kind?: Role;
  last_time?: string;
  last_delivered?: string | null;
  last_read?: string | null;
  pending?: string[] | null;
  unread?: number;
  latest?: string;
  total_unread?: number;
  ref: string;
  subject: string;
  customer: string;
  category: string;
  channel: string;
  status: "New" | "In progress" | "Awaiting confirmation" | "Closed";
  owner: string | null;
  assignee_ids?: string[];
  version: number;
  updated_at: string;
};
export type Message = {
  edited_at?: string | null;
  recipients?:
    | {
        name: string;
        self: boolean;
        delivered_at: string;
        read_at: string | null;
      }[]
    | null;
  content?: import("./content").Content | null;
  expired?: boolean;
  id: string;
  channel?: string | null;
  mine: boolean;
  quote?: {
    id: string;
    kind: Role;
    author: string;
    body: string;
    mine: boolean;
  } | null;
  reply_to?: string | null;
  delivered_at?: string | null;
  read_at?: string | null;
  seq: number;
  kind: "rider" | "agent" | "note";
  author: string;
  body: string;
  created_at: string;
};

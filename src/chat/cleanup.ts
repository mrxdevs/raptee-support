import { db } from "../db";
import { removeMedia } from "./media-store";

// Only unclaimed uploads past their claim window and explicitly expired
// messages qualify. A null expires_at on a sent message is permanent.
export async function cleanupMedia(apply = false) {
  const store = await db();
  const eligible = `SELECT u.id FROM chat_uploads u LEFT JOIN messages m ON m.id=u.message_id
 WHERE (u.processing_at IS NULL OR u.processing_at<now()-interval '10 minutes')
 AND ((u.message_id IS NULL AND u.created_at<now()-interval '24 hours') OR m.expires_at<=now())`;
  const files = await store.query<{ id: string }>(
    eligible + " ORDER BY u.created_at LIMIT 100",
  );
  const expired = "expires_at<=now() AND content IS NOT NULL";
  const count = await store.query(
    "SELECT count(*) AS total FROM messages WHERE " + expired,
  );
  if (apply) {
    for (const { id } of files.rows) {
      await store.tx(async (q) => {
        const locked = await q.query(
          eligible + " AND u.id=$1 FOR UPDATE OF u SKIP LOCKED",
          [id],
        );
        if (!locked.rows.length) return;
        await removeMedia(id + ".preview");
        await removeMedia(id);
        await q.query("DELETE FROM chat_uploads WHERE id=$1", [id]);
      });
    }
    await store.query("UPDATE messages SET content=NULL WHERE " + expired);
  }
  return {
    apply,
    eligibleFiles: files.rows.length,
    expiredMessages: Number(count.rows[0].total),
  };
}

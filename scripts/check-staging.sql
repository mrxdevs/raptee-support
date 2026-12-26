\set ON_ERROR_STOP on
BEGIN READ ONLY;
SELECT current_database(), current_timestamp, current_setting('server_version');
SELECT to_regclass('public.message_receipts') AS receipts,
       to_regclass('public.customers_support_number') AS customer_index,
       to_regclass('public.chat_sessions_number') AS session_index;
SELECT table_name, column_name, data_type, is_identity
FROM information_schema.columns
WHERE table_schema='public' AND (table_name,column_name) IN
 (('customers','support_no'),('messages','edited_at'),('chat_sessions','session_no'),
 ('message_receipts','delivered_at'),('message_receipts','read_at'))
ORDER BY 1,2;
SELECT count(*) FILTER (WHERE support_no IS NULL) AS missing_support_numbers FROM customers;
SELECT count(*) FILTER (WHERE session_no IS NULL) AS missing_session_numbers FROM chat_sessions;
COMMIT;

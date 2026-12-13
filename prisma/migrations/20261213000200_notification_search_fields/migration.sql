-- Notification search looks only in what a notification says to people.
--
-- 20261213000100_notification_inbox searched every value of a notification's payload, so internal codes and identifiers (an event's stage, a credit
-- kind such as DEBIT_REVERSAL, ids, paths) also matched. Applied migrations are never edited; this one narrows the search on every database,
-- new or upgraded. Nothing else changes: same arguments, same columns, same order, same privileges.

-- The payload fields a notification shows as text (src/lib/notification-text.ts): the payment reference, the people, the payee, the account, the
-- company and the reason. p_pattern is already an escaped ILIKE pattern (% and _ in what was typed are plain characters).
CREATE FUNCTION notification_search_match(p_payload jsonb, p_pattern text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM jsonb_each_text(coalesce(p_payload, '{}'::jsonb)) kv
                  WHERE kv.key IN ('request_no','actor_name','requested_by_name','reason','supplier_name','person_name','company_name','account_label')
                    AND kv.value ILIKE p_pattern) $$;
REVOKE ALL ON FUNCTION notification_search_match(jsonb, text) FROM PUBLIC;

-- The list, for the bell and the page. p_view: INBOX (not cleared), UNREAD, ACTION (needs the person's action now), ARCHIVED (cleared).
-- p_search looks in what the notification says to people (notification_search_match) and its company's name; % and _ are plain characters.
CREATE OR REPLACE FUNCTION my_notification_list(p_view text, p_search text, p_from date, p_to date, p_company uuid, p_types text[], p_limit integer, p_offset integer)
RETURNS TABLE (id uuid, event_type text, request_id uuid, company_id uuid, company_name text, payload jsonb, created_at timestamptz, read_at timestamptz,
               archived_at timestamptz, actionable boolean, flag text, day_group text, total bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH queue AS (SELECT coalesce(array_agg(q.request_id), '{}') AS ids FROM app_actionable_requests() q),
  args AS (
    SELECT CASE WHEN upper(coalesce(p_view, 'INBOX')) IN ('INBOX','UNREAD','ACTION','ARCHIVED') THEN upper(coalesce(p_view, 'INBOX')) ELSE 'INBOX' END AS v,
           CASE WHEN length(btrim(coalesce(p_search, ''))) BETWEEN 1 AND 100
                THEN '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' END AS pat),
  mine AS (
    SELECT n.*, CASE WHEN n.company_id IN (SELECT app_readable_companies()) THEN c.legal_name END AS cname
      FROM user_notifications n CROSS JOIN args a LEFT JOIN companies c ON c.id = n.company_id
     WHERE n.user_id = app_user_id() AND app_visible_notification(n.request_id)
       AND CASE a.v WHEN 'ARCHIVED' THEN n.archived_at IS NOT NULL ELSE n.archived_at IS NULL END
       AND (a.v <> 'UNREAD' OR n.read_at IS NULL)
       AND (p_from IS NULL OR addis_day(n.created_at) >= p_from) AND (p_to IS NULL OR addis_day(n.created_at) <= p_to)
       AND (p_company IS NULL OR n.company_id = p_company)
       AND (p_types IS NULL OR cardinality(p_types) = 0 OR n.event_type = ANY (p_types))),
  found AS (
    SELECT m.*, notification_actionable(m.event_type, m.request_id, m.payload, m.read_at IS NOT NULL, qu.ids) AS act, notification_day_group(m.created_at) AS grp
      FROM mine m CROSS JOIN args a CROSS JOIN queue qu
     WHERE a.pat IS NULL OR m.cname ILIKE a.pat OR notification_search_match(m.payload, a.pat))
  SELECT f.id, f.event_type, f.request_id, f.company_id, f.cname, f.payload, f.created_at, f.read_at, f.archived_at, f.act,
         (SELECT s.flag FROM payment_credit_summary(f.request_id) s), f.grp, count(*) OVER ()
    FROM found f CROSS JOIN args a
   WHERE a.v <> 'ACTION' OR f.act
   ORDER BY CASE WHEN a.v = 'ARCHIVED' THEN f.archived_at END DESC NULLS LAST,
            CASE f.grp WHEN 'TODAY' THEN 0 WHEN 'YESTERDAY' THEN 1 ELSE 2 END, f.act DESC, f.created_at DESC, f.id
   LIMIT least(greatest(coalesce(p_limit, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0) $$;

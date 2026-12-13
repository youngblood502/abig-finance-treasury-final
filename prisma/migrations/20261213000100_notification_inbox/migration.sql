-- ABIG-PMS: the notification inbox (bell and Notifications page).
--
--   * Archive: a person clears a notification from their inbox and can restore it. user_notifications.archived_at; an archived notification is
--     always read (a check), so the unread count never includes something the person cleared. Nothing is deleted: the history stays.
--   * Clearing, restoring and "clear all read" change only the signed-in person's own rows, through functions (the application role still
--     cannot update or delete the table).
--   * my_notification_list replaces my_notifications (20261213000000): one function for the bell and the page, with the views Inbox, Unread,
--     Action required and Archived, a text search, the same filters, and an order that groups by Today, Yesterday and Earlier (Addis Ababa days)
--     with what needs the person's action first in each group.
--   * my_notification_counts: the page's summary. my_notification_state: the unread count and a short token that changes whenever the person's
--     notifications change (new, read, cleared or restored), polled by the screen to refresh without reloading.
--   * Whether something needs action is still decided from the workflow (notification_needs_action), never from the notification: a request
--     waiting for someone stays in their approval queue whether its notification is read, cleared or restored.
--   * Privacy is unchanged: only the person's own rows, only about what they may still see (app_visible_notification), company names only for
--     companies they may read.

ALTER TABLE user_notifications ADD COLUMN archived_at timestamptz;
ALTER TABLE user_notifications ADD CONSTRAINT user_notifications_archived_read_chk CHECK (archived_at IS NULL OR read_at IS NOT NULL);
CREATE INDEX user_notifications_inbox_idx ON user_notifications (user_id, created_at DESC) WHERE archived_at IS NULL;
CREATE INDEX user_notifications_archived_idx ON user_notifications (user_id, archived_at DESC) WHERE archived_at IS NOT NULL;

-- Clearing one: archived, and read if it was not. Returns how many changed (0 for someone else's or one already cleared).
CREATE FUNCTION archive_notification(p_id uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n int;
BEGIN
  IF app_user_id() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  UPDATE user_notifications SET archived_at = now(), read_at = coalesce(read_at, now()) WHERE id = p_id AND user_id = app_user_id() AND archived_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n;
END $$;

-- Restoring one: back in the inbox, still read.
CREATE FUNCTION restore_notification(p_id uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n int;
BEGIN
  IF app_user_id() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  UPDATE user_notifications SET archived_at = NULL WHERE id = p_id AND user_id = app_user_id() AND archived_at IS NOT NULL;
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n;
END $$;

-- "Clear all read": every read notification still in the inbox. Unread ones stay.
CREATE FUNCTION archive_read_notifications() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n int;
BEGIN
  IF app_user_id() IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501'; END IF;
  UPDATE user_notifications SET archived_at = now() WHERE user_id = app_user_id() AND read_at IS NOT NULL AND archived_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n;
END $$;

-- Today, yesterday or earlier, in Addis Ababa days.
CREATE FUNCTION notification_day_group(p_at timestamptz) RETURNS text LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN addis_day(p_at) >= addis_day(now()) THEN 'TODAY' WHEN addis_day(p_at) = addis_day(now()) - 1 THEN 'YESTERDAY' ELSE 'EARLIER' END $$;

DROP FUNCTION my_notifications(date, date, uuid, text[], text, integer, integer);

-- notification_needs_action for many rows at once: the person's approval queue is read once, not once per notification. The same answer for every
-- event type (for the approval events notification_needs_action asks exactly whether the request is in that queue).
CREATE FUNCTION notification_actionable(p_type text, p_request uuid, p_payload jsonb, p_read boolean, p_queue uuid[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN p_type IN ('REQUEST_SUBMITTED','REQUEST_RESTARTED','REQUEST_VERIFIED') THEN coalesce(p_request = ANY (p_queue), false)
              ELSE notification_needs_action(p_type, p_request, p_payload, p_read) END $$;

-- The list, for the bell and the page. p_view: INBOX (not cleared), UNREAD, ACTION (needs the person's action now), ARCHIVED (cleared).
-- p_search looks in what the notification says (payment reference, people, reason, payee, account) and its company's name.
CREATE FUNCTION my_notification_list(p_view text, p_search text, p_from date, p_to date, p_company uuid, p_types text[], p_limit integer, p_offset integer)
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
     WHERE a.pat IS NULL OR m.cname ILIKE a.pat OR EXISTS (SELECT 1 FROM jsonb_each_text(m.payload) kv WHERE kv.value ILIKE a.pat))
  SELECT f.id, f.event_type, f.request_id, f.company_id, f.cname, f.payload, f.created_at, f.read_at, f.archived_at, f.act,
         (SELECT s.flag FROM payment_credit_summary(f.request_id) s), f.grp, count(*) OVER ()
    FROM found f CROSS JOIN args a
   WHERE a.v <> 'ACTION' OR f.act
   ORDER BY CASE WHEN a.v = 'ARCHIVED' THEN f.archived_at END DESC NULLS LAST,
            CASE f.grp WHEN 'TODAY' THEN 0 WHEN 'YESTERDAY' THEN 1 ELSE 2 END, f.act DESC, f.created_at DESC, f.id
   LIMIT least(greatest(coalesce(p_limit, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0) $$;

-- The page's summary: what is in each view, among the notifications the person may still see.
CREATE FUNCTION my_notification_counts() RETURNS TABLE (inbox integer, unread integer, action integer, archived integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH queue AS (SELECT coalesce(array_agg(q.request_id), '{}') AS ids FROM app_actionable_requests() q)
  SELECT count(*) FILTER (WHERE n.archived_at IS NULL)::int,
         count(*) FILTER (WHERE n.read_at IS NULL)::int,
         count(*) FILTER (WHERE n.archived_at IS NULL AND notification_actionable(n.event_type, n.request_id, n.payload, n.read_at IS NOT NULL, qu.ids))::int,
         count(*) FILTER (WHERE n.archived_at IS NOT NULL)::int
    FROM user_notifications n CROSS JOIN queue qu WHERE n.user_id = app_user_id() AND app_visible_notification(n.request_id) $$;

-- For refreshing the screen: the unread count, and a token that changes when a notification arrives, is read, cleared or restored.
CREATE FUNCTION my_notification_state() RETURNS TABLE (unread integer, version text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*) FILTER (WHERE n.read_at IS NULL AND app_visible_notification(n.request_id))::int,
         md5(concat_ws('|', count(*), count(n.read_at), count(n.archived_at), max(n.created_at), max(n.read_at), max(n.archived_at)))
    FROM user_notifications n WHERE n.user_id = app_user_id() $$;

REVOKE ALL ON FUNCTION archive_notification(uuid), restore_notification(uuid), archive_read_notifications(), notification_day_group(timestamptz),
  notification_actionable(text, uuid, jsonb, boolean, uuid[]),
  my_notification_list(text, text, date, date, uuid, text[], integer, integer), my_notification_counts(), my_notification_state() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION archive_notification(uuid), restore_notification(uuid), archive_read_notifications(),
  my_notification_list(text, text, date, date, uuid, text[], integer, integer), my_notification_counts(), my_notification_state() TO abig_app;

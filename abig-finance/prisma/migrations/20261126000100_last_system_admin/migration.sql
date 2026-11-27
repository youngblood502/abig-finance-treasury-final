-- R5 (decided 26 November 2026): there is always at least one active system administrator. Whatever the path (admin_deactivate_user, the administration
-- screen's removal of administrator rights, a direct statement by the owner role, a deletion), a change that would leave none is refused.
-- Concurrency: every change that takes away an active administrator takes the same transaction lock first, then counts the others. Two administrators acting
-- against each other at the same moment therefore run one after the other; the second sees the first one's change (READ COMMITTED: each statement reads what was
-- committed before it started) and is refused if it would be the last. The lock is held to the end of the transaction, so the first change is committed (or rolled
-- back) before the second counts.
CREATE FUNCTION users_keep_an_admin() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE target uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
BEGIN
  IF OLD.is_system_admin AND OLD.is_active AND (TG_OP = 'DELETE' OR NOT (NEW.is_system_admin AND NEW.is_active)) THEN
    PERFORM pg_advisory_xact_lock(hashtext('abig:last-system-administrator'));
    IF NOT EXISTS (SELECT 1 FROM users WHERE id <> target AND is_system_admin AND is_active) THEN
      RAISE EXCEPTION 'this is the last active system administrator: make someone else an administrator first' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
-- Named to run before the other triggers of users (they run by name), so nothing else happens to a change that is refused.
CREATE TRIGGER users_aa_keep_an_admin BEFORE UPDATE OF is_system_admin, is_active OR DELETE ON users FOR EACH ROW EXECUTE FUNCTION users_keep_an_admin();
REVOKE EXECUTE ON FUNCTION users_keep_an_admin() FROM PUBLIC;

-- Access checks for the Coal IMS foundation (migration 071).
-- Runs in a transaction and leaves nothing behind.
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_user UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::TEXT, TRUE);
END;
$$;

-- Runs a statement and insists that it fails with the given SQLSTATE.
CREATE FUNCTION pg_temp.must_fail(p_sql TEXT, p_state TEXT, p_what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = p_state THEN RETURN; END IF;
    RAISE EXCEPTION '% failed with % (%), expected %', p_what, SQLSTATE, SQLERRM, p_state;
  END;
  RAISE EXCEPTION '% was allowed', p_what;
END;
$$;

CREATE FUNCTION pg_temp.must(p_ok BOOLEAN, p_what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'check failed: %', p_what; END IF;
END;
$$;

-- ---------- Sign-up ----------
INSERT INTO auth.users (id, email) VALUES ('a1000000-0000-4000-8000-000000000001', 'owner@ims.test');
SELECT pg_temp.must((SELECT account_role = 'owner' FROM profiles WHERE user_id = 'a1000000-0000-4000-8000-000000000001'), 'first sign-up is owner');
SELECT pg_temp.must_fail(
  $$INSERT INTO auth.users (id, email) VALUES ('a1000000-0000-4000-8000-0000000000ff', 'stranger@ims.test')$$,
  '42501', 'sign-up without an invitation');
SELECT pg_temp.must_fail(
  $$INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('a1000000-0000-4000-8000-0000000000ff', 'stranger@ims.test', '{"invite_token":"wrong"}')$$,
  '42501', 'sign-up with a made-up invitation');

SELECT set_config('t.acc', (SELECT account_id::TEXT FROM profiles WHERE user_id = 'a1000000-0000-4000-8000-000000000001'), TRUE);
SELECT pg_temp.must((SELECT count(*) = 69 FROM ims_entry_fields), 'default fields are created');
SELECT pg_temp.must((SELECT default_currency = 'INR' FROM accounts WHERE id = current_setting('t.acc')::UUID), 'currency is INR');

-- ---------- Owner sets things up ----------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000001');
INSERT INTO ims_locations (id, account_id, name, kind) VALUES
  ('10000000-0000-4000-8000-000000000001', current_setting('t.acc')::UUID, 'Port A', 'port');
INSERT INTO ims_clients (account_id, name) VALUES (current_setting('t.acc')::UUID, 'Shree Enterprises');
SELECT pg_temp.must_fail(
  $$INSERT INTO ims_clients (account_id, name) VALUES (current_setting('t.acc')::UUID, ' shree enterprises')$$,
  '23505', 'duplicate client name');

-- A WhatsApp-only person, later invited to log in.
SELECT set_config('t.staff', ims_save_staff(NULL, 'Ravi', '919812345678', TRUE, FALSE, FALSE,
  ARRAY['10000000-0000-4000-8000-000000000001']::UUID[], ARRAY['purchases.log'])::TEXT, TRUE);
SELECT pg_temp.must_fail(
  $$SELECT ims_save_staff(NULL, 'Other', '919812345678', TRUE, FALSE, TRUE, '{}', '{}')$$,
  '23505', 'two active people with one number');
SELECT pg_temp.must_fail(
  $$SELECT ims_save_staff(NULL, 'Other', NULL, TRUE, FALSE, TRUE, '{}', '{}')$$,
  '23514', 'active person with neither phone nor login');
SELECT pg_temp.must_fail(
  $$SELECT ims_save_staff(current_setting('t.staff')::UUID, 'Ravi', '919812345678', TRUE, FALSE, TRUE, '{}', ARRAY['admin.everything'])$$,
  '23514', 'unknown permission');
SELECT pg_temp.must_fail(
  $$SELECT ims_save_staff(current_setting('t.staff')::UUID, 'Ravi', '919812345678', TRUE, TRUE, TRUE, '{}', '{}')$$,
  '23514', 'admin without a login');
INSERT INTO account_invitations (account_id, token_hash, role, expires_at, staff_id)
VALUES (current_setting('t.acc')::UUID, encode(sha256('good-token'), 'hex'), 'viewer', NOW() + INTERVAL '1 day', current_setting('t.staff')::UUID);

RESET ROLE;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('a1000000-0000-4000-8000-000000000002', 'ravi@ims.test', '{"invite_token":"good-token"}');
SELECT pg_temp.must((SELECT user_id = 'a1000000-0000-4000-8000-000000000002' FROM ims_staff WHERE id = current_setting('t.staff')::UUID), 'invitation links the existing person');
SELECT pg_temp.must((SELECT count(*) = 2 FROM ims_staff), 'no duplicate person after joining');
SELECT pg_temp.must((SELECT count(*) = 1 FROM accounts), 'still one company');
SELECT pg_temp.must_fail(
  $$INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('a1000000-0000-4000-8000-0000000000ff', 'again@ims.test', '{"invite_token":"good-token"}')$$,
  '42501', 'using an invitation twice');

-- Chat data containing a price.
INSERT INTO contacts (id, user_id, account_id, phone) VALUES
  ('c1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', current_setting('t.acc')::UUID, '919800000000');
INSERT INTO conversations (id, user_id, account_id, contact_id) VALUES
  ('d1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001', current_setting('t.acc')::UUID, 'c1000000-0000-4000-8000-000000000001');
INSERT INTO messages (conversation_id, sender_type, content_text) VALUES
  ('d1000000-0000-4000-8000-000000000001', 'customer', 'price 6200');
INSERT INTO storage.objects (bucket_id, name) VALUES
  ('chat-media', 'account-' || current_setting('t.acc') || '/inbound/slip.jpg');
INSERT INTO pipelines (user_id, account_id, name) VALUES
  ('a1000000-0000-4000-8000-000000000001', current_setting('t.acc')::UUID, 'Old CRM');

-- ---------- Someone with one permission ----------
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000002');
SELECT pg_temp.must(ims_can('purchases.log'), 'granted permission works');
SELECT pg_temp.must(NOT ims_can('purchases.approve'), 'other permissions stay off');
SELECT pg_temp.must(ims_my_access()->'permissions' = '["purchases.log"]', 'access summary');
SELECT pg_temp.must((SELECT count(*) = 1 FROM ims_locations), 'can read locations');
SELECT pg_temp.must((SELECT count(*) = 0 FROM ims_clients), 'clients hidden');
SELECT pg_temp.must((SELECT count(*) = 0 FROM ims_staff), 'staff list hidden');
SELECT pg_temp.must((SELECT count(*) = 0 FROM ims_audit_log), 'history hidden');
SELECT pg_temp.must((SELECT count(*) = 0 FROM messages), 'chats hidden');
SELECT pg_temp.must((SELECT count(*) = 0 FROM conversations), 'conversations hidden');
SELECT pg_temp.must((SELECT count(*) = 0 FROM contacts), 'contacts hidden');
SELECT pg_temp.must((SELECT count(*) = 0 FROM storage.objects WHERE bucket_id = 'chat-media'), 'chat photos hidden');
SELECT pg_temp.must((SELECT count(*) = 0 FROM pipelines), 'old CRM hidden');
SELECT pg_temp.must_fail($$SELECT dashboard_overview(7, 'UTC')$$, '42501', 'old dashboard summary');
SELECT pg_temp.must_fail(
  $$INSERT INTO ims_locations (account_id, name, kind) VALUES (current_setting('t.acc')::UUID, 'X', 'port')$$,
  '42501', 'adding a location without permission');
SELECT pg_temp.must_fail(
  $$INSERT INTO ims_staff_permissions (staff_id, account_id, permission) VALUES (current_setting('t.staff')::UUID, current_setting('t.acc')::UUID, 'prices.sale')$$,
  '42501', 'granting yourself a permission');
SELECT pg_temp.must_fail(
  $$SELECT ims_save_staff(current_setting('t.staff')::UUID, 'Ravi', NULL, TRUE, TRUE, TRUE, '{}', '{}')$$,
  '42501', 'making yourself an admin');
SELECT pg_temp.must_fail($$SELECT ims_seed_account(current_setting('t.acc')::UUID)$$, '42501', 'calling an internal function');
SELECT pg_temp.must_fail($$SELECT * FROM ims_installation$$, '42501', 'reading the sign-up switch');
WITH u AS (UPDATE ims_settings SET weight_tolerance_pct = 99 RETURNING 1)
SELECT pg_temp.must((SELECT count(*) = 0 FROM u), 'limits cannot be changed');

-- ---------- Switching permissions on and off ----------
SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000001');
SELECT ims_save_staff(current_setting('t.staff')::UUID, 'Ravi', '919812345678', TRUE, FALSE, TRUE, '{}',
  ARRAY['parties.view', 'chats.view_all']);
SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000002');
SELECT pg_temp.must(NOT ims_can('purchases.log'), 'removed permission stops working');
SELECT pg_temp.must((SELECT count(*) = 1 FROM ims_clients), 'clients visible once allowed');
SELECT pg_temp.must((SELECT count(*) = 1 FROM messages), 'chats visible once allowed');
SELECT pg_temp.must((SELECT count(*) = 1 FROM storage.objects WHERE bucket_id = 'chat-media'), 'chat photos visible once allowed');
SELECT pg_temp.must_fail(
  $$INSERT INTO ims_clients (account_id, name) VALUES (current_setting('t.acc')::UUID, 'New')$$,
  '42501', 'editing clients with view only');

SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000001');
SELECT ims_save_staff(current_setting('t.staff')::UUID, 'Ravi', '919812345678', FALSE, FALSE, TRUE, '{}',
  ARRAY['parties.view', 'chats.view_all']);
SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000002');
SELECT pg_temp.must((SELECT count(*) = 0 FROM ims_clients) AND (SELECT count(*) = 0 FROM messages)
  AND (SELECT count(*) = 0 FROM ims_locations), 'a deactivated person sees nothing');

-- ---------- Approvals ----------
SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000001');
SELECT pg_temp.must_fail(
  $$UPDATE ims_process_settings SET required_approvals = 2 WHERE process = 'order'$$,
  '23514', 'more approvals than approvers');
SELECT ims_save_staff(current_setting('t.staff')::UUID, 'Ravi', '919812345678', TRUE, FALSE, TRUE, '{}', ARRAY['orders.approve']);
SELECT pg_temp.must_fail(
  $$SELECT ims_save_settings('{"weight_tolerance_pct": 2.5}', '{"order": 2, "purchase": 9}')$$,
  '23514', 'saving settings with one bad approval count');
SELECT pg_temp.must((SELECT weight_tolerance_pct = 1 FROM ims_settings), 'a refused save changes nothing');
SELECT ims_save_settings('{"weight_tolerance_pct": 2.5}', '{"order": 2}');
SELECT pg_temp.must((SELECT weight_tolerance_pct = 2.5 AND draft_days = 7 FROM ims_settings), 'limits are saved');
SELECT pg_temp.must((SELECT approvers = 2 FROM ims_approver_counts() WHERE process = 'order'), 'approver count');

-- ---------- Fields ----------
SELECT pg_temp.must_fail($$UPDATE ims_entry_fields SET requirement = 'off' WHERE process = 'purchase' AND key = 'weight'$$,
  '23514', 'turning off a field stock depends on');
SELECT pg_temp.must_fail($$UPDATE ims_entry_fields SET is_locked = FALSE WHERE key = 'weight'$$, '42501', 'unlocking a field');
UPDATE ims_entry_fields SET requirement = 'off', label = 'Ship owner' WHERE process = 'purchase' AND key = 'boat_owner';
WITH d AS (DELETE FROM ims_entry_fields WHERE key = 'boat_owner' RETURNING 1)
SELECT pg_temp.must((SELECT count(*) = 0 FROM d), 'built-in fields cannot be deleted');
INSERT INTO ims_entry_fields (account_id, process, key, label, field_type)
VALUES (current_setting('t.acc')::UUID, 'purchase', 'custom_lr', 'LR number', 'text');
DELETE FROM ims_entry_fields WHERE key = 'custom_lr';

-- ---------- Admin rules ----------
SELECT pg_temp.must_fail(
  $$SELECT ims_save_staff((SELECT id FROM ims_staff WHERE user_id = auth.uid()), 'Me', NULL, TRUE, FALSE, TRUE, '{}', '{}')$$,
  '23514', 'owner giving up admin');
SELECT pg_temp.must_fail(
  $$SELECT ims_save_staff((SELECT id FROM ims_staff WHERE user_id = auth.uid()), 'Me', NULL, FALSE, TRUE, TRUE, '{}', '{}')$$,
  '23514', 'deactivating an admin');
SELECT ims_save_staff(current_setting('t.staff')::UUID, 'Ravi', '919812345678', TRUE, TRUE, TRUE, '{}', '{}');
SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000002');
SELECT pg_temp.must(ims_is_admin() AND ims_can('prices.sale'), 'the admin switch grants everything');
SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000001');
SELECT pg_temp.must((SELECT count(*) > 5 FROM ims_audit_log WHERE actor_user_id = auth.uid()), 'changes are recorded');
SELECT pg_temp.must_fail($$DELETE FROM ims_audit_log$$, '42501', 'deleting history');

-- ---------- Leaving ----------
SELECT remove_account_member('a1000000-0000-4000-8000-000000000002');
SELECT pg_temp.must((SELECT NOT is_active AND user_id IS NULL FROM ims_staff WHERE id = current_setting('t.staff')::UUID),
  'a removed person is deactivated');
SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000002');
SELECT pg_temp.must((SELECT count(*) = 0 FROM ims_locations WHERE account_id = current_setting('t.acc')::UUID)
  AND (SELECT count(*) = 0 FROM messages), 'a removed person sees nothing');

-- ---------- Coming back ----------
SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000001');
SELECT ims_save_staff(current_setting('t.staff')::UUID, 'Ravi', '919812345678', TRUE, FALSE, TRUE, '{}', ARRAY['orders.log']);
INSERT INTO account_invitations (account_id, token_hash, role, expires_at, staff_id)
VALUES (current_setting('t.acc')::UUID, encode(sha256('second-token'), 'hex'), 'viewer', NOW() + INTERVAL '1 day', current_setting('t.staff')::UUID);
SELECT pg_temp.act_as('a1000000-0000-4000-8000-000000000002');
INSERT INTO ims_grades (account_id, name) VALUES (ims_account_id(), 'Real data');
SELECT pg_temp.must_fail($$SELECT redeem_invitation(encode(sha256('second-token'), 'hex'))$$, '23505',
  'joining while the previous company holds coal data');
RESET ROLE;
DELETE FROM ims_grades WHERE name = 'Real data';
SET LOCAL ROLE authenticated;
SELECT redeem_invitation(encode(sha256('second-token'), 'hex'));
SELECT pg_temp.must(ims_can('orders.log') AND NOT ims_is_admin()
  AND ims_my_access()->>'staff_id' = current_setting('t.staff'), 'a returning person keeps their record');

RESET ROLE;
ROLLBACK;

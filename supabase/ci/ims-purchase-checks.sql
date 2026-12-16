-- Checks for purchases, approvals and stock (migration 072).
-- Runs in a transaction and leaves nothing behind.
BEGIN;

CREATE FUNCTION pg_temp.act_as(p_who TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', current_setting('t.' || p_who), 'role', 'authenticated')::TEXT, TRUE);
END;
$$;

-- Runs a statement and insists that it fails with an error containing the text or SQLSTATE.
CREATE FUNCTION pg_temp.must_fail(p_sql TEXT, p_error TEXT, p_what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = p_error OR position(p_error IN SQLERRM) > 0 THEN RETURN; END IF;
    RAISE EXCEPTION '% failed with % (%), expected %', p_what, SQLSTATE, SQLERRM, p_error;
  END;
  RAISE EXCEPTION '% was allowed', p_what;
END;
$$;

CREATE FUNCTION pg_temp.must(p_ok BOOLEAN, p_what TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'check failed: %', p_what; END IF;
END;
$$;

CREATE FUNCTION pg_temp.put(p_name TEXT, p_value UUID) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('t.' || p_name, p_value::TEXT, TRUE);
END;
$$;
CREATE FUNCTION pg_temp.id(p_name TEXT) RETURNS UUID LANGUAGE sql AS $$ SELECT current_setting('t.' || p_name)::UUID $$;

-- Stock of everything the caller can see, in kg.
CREATE FUNCTION pg_temp.stock() RETURNS NUMERIC LANGUAGE sql AS $$ SELECT COALESCE(sum(weight_kg), 0) FROM ims_stock $$;

CREATE FUNCTION pg_temp.purchase(p_kg NUMERIC, p_challan TEXT, p_location TEXT DEFAULT 'port') RETURNS JSONB LANGUAGE sql AS $$
  SELECT jsonb_build_object('to_location', pg_temp.id(p_location), 'grade', pg_temp.id('grade'), 'weight', p_kg,
    'boat_name', 'MV Sagar', 'boat_owner', 'Sagar Lines', 'challan_no', p_challan, 'entry_date', NOW())
$$;

-- ---------- People ----------
-- owner: admin · ravi: logs · anil, bina: approve · port B only: chetan
SELECT pg_temp.put('owner', 'a2000000-0000-4000-8000-000000000001');
INSERT INTO auth.users (id, email) VALUES (pg_temp.id('owner'), 'owner@ims2.test');
SELECT pg_temp.put('acc', (SELECT account_id FROM profiles WHERE user_id = pg_temp.id('owner')));

DO $$
DECLARE
  p RECORD;
  v_staff UUID;
BEGIN
  INSERT INTO ims_locations (account_id, name, kind) VALUES
    (pg_temp.id('acc'), 'Port A', 'port'), (pg_temp.id('acc'), 'Port B', 'port');
  INSERT INTO ims_grades (account_id, name) VALUES (pg_temp.id('acc'), 'G1'), (pg_temp.id('acc'), 'G2');
  INSERT INTO ims_grades (account_id, name, is_active) VALUES (pg_temp.id('acc'), 'Old grade', FALSE);
  INSERT INTO ims_suppliers (account_id, name) VALUES (pg_temp.id('acc'), 'Sagar Traders');
  PERFORM pg_temp.put('port', (SELECT id FROM ims_locations WHERE name = 'Port A'));
  PERFORM pg_temp.put('portb', (SELECT id FROM ims_locations WHERE name = 'Port B'));
  PERFORM pg_temp.put('grade', (SELECT id FROM ims_grades WHERE name = 'G1'));
  PERFORM pg_temp.put('grade2', (SELECT id FROM ims_grades WHERE name = 'G2'));
  PERFORM pg_temp.put('oldgrade', (SELECT id FROM ims_grades WHERE name = 'Old grade'));
  PERFORM pg_temp.put('supplier', (SELECT id FROM ims_suppliers));

  FOR p IN SELECT * FROM (VALUES
    ('ravi', 'a2000000-0000-4000-8000-000000000002'::UUID, ARRAY['purchases.log', 'purchases.approve', 'purchases.correct'], TRUE),
    ('anil', 'a2000000-0000-4000-8000-000000000003', ARRAY['purchases.approve', 'prices.purchase', 'stock.view', 'stock.adjust'], TRUE),
    ('bina', 'a2000000-0000-4000-8000-000000000004', ARRAY['purchases.approve'], TRUE),
    ('chetan', 'a2000000-0000-4000-8000-000000000005', ARRAY['purchases.log', 'purchases.view', 'purchases.approve', 'stock.view', 'stock.adjust'], FALSE),
    ('nobody', 'a2000000-0000-4000-8000-000000000006', ARRAY[]::TEXT[], TRUE)
  ) AS x(who, uid, perms, everywhere) LOOP
    PERFORM pg_temp.put(p.who, p.uid);
    INSERT INTO account_invitations (account_id, token_hash, role, expires_at)
    VALUES (pg_temp.id('acc'), encode(sha256(convert_to(p.who, 'UTF8')), 'hex'), 'viewer', NOW() + INTERVAL '1 day');
    INSERT INTO auth.users (id, email, raw_user_meta_data)
    VALUES (p.uid, p.who || '@ims2.test', jsonb_build_object('invite_token', p.who, 'full_name', p.who));
    SELECT id INTO v_staff FROM ims_staff WHERE user_id = p.uid;
    INSERT INTO ims_staff_permissions (staff_id, account_id, permission)
    SELECT v_staff, pg_temp.id('acc'), unnest(p.perms);
    IF NOT p.everywhere THEN
      UPDATE ims_staff SET all_locations = FALSE WHERE id = v_staff;
      INSERT INTO ims_staff_locations (staff_id, location_id, account_id)
      VALUES (v_staff, pg_temp.id('portb'), pg_temp.id('acc'));
    END IF;
  END LOOP;
END;
$$;
UPDATE ims_process_settings SET required_approvals = 2 WHERE process = 'purchase';

SET LOCAL ROLE authenticated;

-- ---------- Logging ----------
SELECT pg_temp.act_as('ravi');
SELECT pg_temp.put('p1', ims_save_purchase(NULL, pg_temp.purchase(30000, '4471') - 'weight', '{}'));
SELECT pg_temp.must((SELECT ref = 'P-1001' AND status = 'draft' FROM ims_entries WHERE id = pg_temp.id('p1')), 'draft gets a reference');
SELECT pg_temp.must_fail($$SELECT ims_submit_entry(pg_temp.id('p1'))$$, 'ims_missing_fields:weight,purchase_price', 'submitting with details missing');
SELECT ims_save_purchase(pg_temp.id('p1'), pg_temp.purchase(30000, '4471') || '{"origin":"Indonesia","made_up":"x"}', '{"purchase_price":6200}');
SELECT pg_temp.must((SELECT details->>'origin' = 'Indonesia' AND NOT details ? 'made_up' FROM ims_entries WHERE id = pg_temp.id('p1')), 'only known details are kept');
SELECT pg_temp.must_fail($$SELECT ims_save_purchase(pg_temp.id('p1'), pg_temp.purchase(-5, 'x'), '{}')$$, 'ims_field_invalid:weight', 'negative weight');
SELECT pg_temp.must_fail($$SELECT ims_save_purchase(pg_temp.id('p1'), pg_temp.purchase(0, 'x'), '{}')$$, 'ims_field_invalid:weight', 'zero weight');
SELECT pg_temp.must_fail($$SELECT ims_save_purchase(pg_temp.id('p1'), pg_temp.purchase(5, 'x') || '{"gcv":"high"}', '{}')$$, 'ims_field_invalid:gcv', 'text in a number field');
SELECT pg_temp.must_fail($$SELECT ims_save_purchase(pg_temp.id('p1'), pg_temp.purchase(5, 'x') || jsonb_build_object('grade', pg_temp.id('oldgrade')), '{}')$$, 'ims_field_invalid:grade', 'inactive grade');
SELECT pg_temp.must_fail($$SELECT ims_save_purchase(pg_temp.id('p1'), pg_temp.purchase(5, 'x') || '{"entry_date":"2999-01-01"}', '{}')$$, 'ims_field_invalid:entry_date', 'date in the future');
SELECT pg_temp.must_fail($$SELECT ims_save_purchase(pg_temp.id('p1'), pg_temp.purchase(5, 'x'), '{"purchase_price":-1}')$$, 'ims_field_invalid:purchase_price', 'negative price');

SELECT pg_temp.act_as('anil');
SELECT pg_temp.must(NOT EXISTS (SELECT 1 FROM ims_entries), 'drafts are private');
SELECT pg_temp.must_fail($$SELECT ims_save_purchase(NULL, pg_temp.purchase(5, 'x'), '{}')$$, '42501', 'logging without permission');
SELECT pg_temp.must_fail($$SELECT ims_submit_entry(pg_temp.id('p1'))$$, 'P0002', 'submitting someone else''s draft');
SELECT pg_temp.act_as('chetan');
SELECT pg_temp.must_fail($$SELECT ims_save_purchase(NULL, pg_temp.purchase(5, 'x'), '{}')$$, 'ims_field_invalid:to_location', 'logging at a location not allowed');

-- Nothing can be written directly.
SELECT pg_temp.act_as('owner');
SELECT pg_temp.must_fail($$UPDATE ims_entries SET status = 'approved'$$, '42501', 'direct change to an entry');
SELECT pg_temp.must_fail($$DELETE FROM ims_stock_movements$$, '42501', 'direct delete of stock');
SELECT pg_temp.must_fail($$SELECT ims_post_entry(pg_temp.id('p1'))$$, '42501', 'posting stock directly');

-- ---------- Approval ----------
SELECT pg_temp.act_as('ravi');
SELECT pg_temp.must(ims_submit_entry(pg_temp.id('p1')) = 'pending', 'submitted');
SELECT pg_temp.must_fail($$SELECT ims_save_purchase(pg_temp.id('p1'), pg_temp.purchase(1, 'x'), '{}')$$, 'ims_entry_locked', 'changing a waiting entry');
SELECT pg_temp.must_fail($$SELECT ims_decide_entry(pg_temp.id('p1'), 1, TRUE, NULL)$$, 'ims_own_entry', 'approving your own entry');
SELECT pg_temp.must((SELECT amount = 6200 FROM ims_entry_prices), 'you see the price you typed');

SELECT pg_temp.act_as('nobody');
SELECT pg_temp.must_fail($$SELECT ims_decide_entry(pg_temp.id('p1'), 1, TRUE, NULL)$$, 'P0002', 'approving without permission');
SELECT pg_temp.must_fail($$SELECT ims_entry_state(pg_temp.id('p1'))$$, 'P0002', 'opening an entry without permission');
SELECT pg_temp.act_as('chetan');
SELECT pg_temp.must_fail($$SELECT ims_decide_entry(pg_temp.id('p1'), 1, TRUE, NULL)$$, 'P0002', 'approving at another location');
SELECT pg_temp.must(NOT EXISTS (SELECT 1 FROM ims_waiting_for_me()), 'nothing waits for someone who cannot approve it');

SELECT pg_temp.act_as('bina');
SELECT pg_temp.must((SELECT count(*) = 1 FROM ims_waiting_for_me()), 'the approver is asked');
SELECT pg_temp.must(NOT EXISTS (SELECT 1 FROM ims_entry_prices), 'price is hidden without permission');
SELECT pg_temp.must(ims_entry_state(pg_temp.id('p1'))->'hidden_prices' = '["purchase_price"]', 'a hidden price is mentioned');
SELECT pg_temp.must(ims_decide_entry(pg_temp.id('p1'), 1, TRUE, NULL) = 'pending', 'first of two approvals');
SELECT pg_temp.must_fail($$SELECT ims_decide_entry(pg_temp.id('p1'), 1, TRUE, NULL)$$, 'ims_already_decided', 'one person approving twice');

-- Taking it back cancels the approval already given.
SELECT pg_temp.act_as('ravi');
SELECT ims_withdraw_entry(pg_temp.id('p1'));
SELECT ims_submit_entry(pg_temp.id('p1'));
SELECT pg_temp.act_as('anil');
SELECT pg_temp.must((SELECT amount = 6200 FROM ims_entry_prices), 'price is visible with permission');
SELECT pg_temp.must_fail($$SELECT ims_decide_entry(pg_temp.id('p1'), 1, TRUE, NULL)$$, 'ims_entry_changed', 'approving an old version');
SELECT pg_temp.must(ims_decide_entry(pg_temp.id('p1'), 2, TRUE, NULL) = 'pending', 'earlier approval no longer counts');
SELECT pg_temp.must(pg_temp.stock() = 0, 'no stock before final approval');
SELECT pg_temp.act_as('bina');
SELECT pg_temp.must(ims_decide_entry(pg_temp.id('p1'), 2, TRUE, NULL) = 'approved', 'final approval');
SELECT pg_temp.must_fail($$SELECT ims_decide_entry(pg_temp.id('p1'), 2, TRUE, NULL)$$, 'ims_entry_changed', 'approving after it is finished');
SELECT pg_temp.must(pg_temp.stock() = 0, 'stock is hidden without permission');
SELECT pg_temp.act_as('anil');
SELECT pg_temp.must((SELECT weight_kg = 30000 AND lot_ref = 'P-1001' AND boat_name = 'MV Sagar' FROM ims_stock), 'stock appears once, in its own lot');
SELECT pg_temp.act_as('chetan');
SELECT pg_temp.must(pg_temp.stock() = 0 AND NOT EXISTS (SELECT 1 FROM ims_lots), 'stock elsewhere is hidden');
SELECT pg_temp.act_as('ravi');
SELECT pg_temp.must(NOT EXISTS (SELECT 1 FROM ims_entry_prices), 'your typed price is hidden once approved');

-- ---------- Rejection ----------
SELECT pg_temp.put('p2', ims_save_purchase(NULL, pg_temp.purchase(1000, ' 4471 ') || '{"gross_weight":1500,"tare_weight":400}', '{"purchase_price":1}'));
SELECT pg_temp.must(ims_entry_state(pg_temp.id('p2'))->'warnings' @> '[{"code":"duplicate_challan","refs":"P-1001"},{"code":"net_weight"}]', 'repeated challan and wrong net weight are pointed out');
SELECT ims_submit_entry(pg_temp.id('p2'));
SELECT pg_temp.act_as('anil');
SELECT pg_temp.must_fail($$SELECT ims_decide_entry(pg_temp.id('p2'), 1, FALSE, ' ')$$, 'ims_reason_required', 'rejecting without a reason');
SELECT pg_temp.must(ims_decide_entry(pg_temp.id('p2'), 1, FALSE, 'Wrong challan') = 'rejected', 'one rejection stops it');
SELECT pg_temp.act_as('bina');
SELECT pg_temp.must_fail($$SELECT ims_decide_entry(pg_temp.id('p2'), 1, TRUE, NULL)$$, 'ims_entry_changed', 'approving after a rejection');
SELECT pg_temp.act_as('ravi');
SELECT ims_save_purchase(pg_temp.id('p2'), pg_temp.purchase(1000, '4472', 'portb'), '{}');
SELECT pg_temp.must(ims_submit_entry(pg_temp.id('p2')) = 'pending', 'fixed and sent again');
SELECT pg_temp.act_as('chetan');
SELECT pg_temp.must((SELECT count(*) = 1 FROM ims_entries), 'a limited person sees only their location');
SELECT ims_decide_entry(pg_temp.id('p2'), 2, TRUE, NULL);
SELECT pg_temp.act_as('owner');
SELECT ims_decide_entry(pg_temp.id('p2'), 2, TRUE, NULL);
SELECT pg_temp.must(pg_temp.stock() = 31000, 'both purchases are in stock');

-- ---------- Adjustment ----------
SELECT pg_temp.put('lot', (SELECT lot_id FROM ims_stock WHERE lot_ref = 'P-1001'));
SELECT pg_temp.act_as('anil');
SELECT pg_temp.must_fail($$SELECT ims_submit_adjustment(pg_temp.id('lot'), pg_temp.id('port'), 30000, 'count')$$, 'ims_no_change', 'adjusting to the same weight');
SELECT pg_temp.must_fail($$SELECT ims_submit_adjustment(pg_temp.id('lot'), pg_temp.id('port'), 29000, '')$$, 'ims_reason_required', 'adjusting without a reason');
SELECT pg_temp.must_fail($$SELECT ims_submit_adjustment(pg_temp.id('lot'), pg_temp.id('port'), -1, 'count')$$, 'ims_field_invalid', 'counting below zero');
SELECT pg_temp.must_fail($$SELECT ims_submit_adjustment(pg_temp.id('lot'), pg_temp.id('portb'), 5, 'count')$$, 'P0002', 'adjusting a lot where it never was');
SELECT pg_temp.put('a1', ims_submit_adjustment(pg_temp.id('lot'), pg_temp.id('port'), 29000, 'Monthly count'));
SELECT pg_temp.must_fail($$SELECT ims_submit_adjustment(pg_temp.id('lot'), pg_temp.id('port'), 28000, 'Again')$$, '23505', 'two waiting counts of one lot');
SELECT pg_temp.must_fail($$SELECT ims_decide_entry(pg_temp.id('a1'), 1, TRUE, NULL)$$, 'ims_own_entry', 'approving your own adjustment');
SELECT pg_temp.act_as('ravi');
SELECT pg_temp.must_fail($$SELECT ims_submit_adjustment(pg_temp.id('lot'), pg_temp.id('port'), 5, 'x')$$, '42501', 'adjusting without permission');
SELECT pg_temp.act_as('owner');
SELECT pg_temp.must(ims_decide_entry(pg_temp.id('a1'), 1, TRUE, NULL) = 'approved', 'adjustment approved');
SELECT pg_temp.must(pg_temp.stock() = 30000, 'adjustment changes stock');

-- ---------- Corrections ----------
SELECT pg_temp.act_as('ravi');
SELECT pg_temp.must_fail($$SELECT ims_start_correction(pg_temp.id('p1'), FALSE, '')$$, 'ims_reason_required', 'correcting without a reason');
SELECT pg_temp.put('c1', ims_start_correction(pg_temp.id('p1'), FALSE, 'Slip says 29,800'));
SELECT pg_temp.must_fail($$SELECT ims_start_correction(pg_temp.id('p1'), FALSE, 'Again')$$, 'idx_ims_one_open_correction', 'two corrections at once');
SELECT pg_temp.must(NOT EXISTS (SELECT 1 FROM ims_entry_prices WHERE entry_id = pg_temp.id('c1')), 'a correction does not reveal the price');
SELECT ims_save_purchase(pg_temp.id('c1'), pg_temp.purchase(500, '4471'), '{}');
SELECT ims_submit_entry(pg_temp.id('c1'));
SELECT pg_temp.act_as('anil');
SELECT pg_temp.must((SELECT amount = 6200 FROM ims_entry_prices WHERE entry_id = pg_temp.id('c1')), 'the price is carried over');
SELECT ims_decide_entry(pg_temp.id('c1'), 1, TRUE, NULL);
-- 30,000 bought, 1,000 found missing: correcting the purchase to 500 would leave -500.
SELECT pg_temp.act_as('bina');
SELECT pg_temp.must_fail($$SELECT ims_decide_entry(pg_temp.id('c1'), 1, TRUE, NULL)$$, 'ims_stock_negative', 'a correction that makes stock negative');
SELECT pg_temp.must((SELECT status = 'pending' FROM ims_entries WHERE id = pg_temp.id('c1')), 'a blocked correction changes nothing');
SELECT pg_temp.act_as('ravi');
SELECT ims_withdraw_entry(pg_temp.id('c1'));
SELECT ims_save_purchase(pg_temp.id('c1'), pg_temp.purchase(29800, '4471'), '{}');
SELECT ims_submit_entry(pg_temp.id('c1'));
SELECT pg_temp.act_as('anil'); SELECT ims_decide_entry(pg_temp.id('c1'), 2, TRUE, NULL);
SELECT pg_temp.act_as('bina'); SELECT ims_decide_entry(pg_temp.id('c1'), 2, TRUE, NULL);
SELECT pg_temp.act_as('owner');
SELECT pg_temp.must((SELECT weight_kg = 28800 AND lot_ref = 'P-1001' FROM ims_stock WHERE lot_id = pg_temp.id('lot')), 'corrected weight, same lot');
SELECT pg_temp.must((SELECT status = 'corrected' FROM ims_entries WHERE id = pg_temp.id('p1')), 'the old entry is marked');
SELECT pg_temp.must((SELECT count(*) = 4 FROM ims_stock_movements WHERE lot_id = pg_temp.id('lot')), 'the full history remains');
SELECT pg_temp.must_fail($$SELECT ims_start_correction(pg_temp.id('p1'), FALSE, 'x')$$, 'ims_entry_changed', 'correcting an entry that was replaced');

-- Another grade becomes another lot; cancelling takes the stock out again.
SELECT pg_temp.put('c2', ims_start_correction(pg_temp.id('p2'), FALSE, 'Wrong grade'));
SELECT ims_save_purchase(pg_temp.id('c2'), pg_temp.purchase(1000, '4472', 'portb') || jsonb_build_object('grade', pg_temp.id('grade2')), '{}');
SELECT ims_submit_entry(pg_temp.id('c2'));
SELECT ims_decide_entry(pg_temp.id('c2'), 1, TRUE, NULL);
SELECT pg_temp.act_as('bina'); SELECT ims_decide_entry(pg_temp.id('c2'), 1, TRUE, NULL);
SELECT pg_temp.act_as('owner');
SELECT pg_temp.must((SELECT count(*) = 1 AND min(weight_kg) = 1000 FROM ims_stock WHERE location_id = pg_temp.id('portb') AND grade_id = pg_temp.id('grade2')), 'stock moves to the new grade');
SELECT pg_temp.must(pg_temp.stock() = 29800, 'the grade change adds nothing');
SELECT pg_temp.put('v1', ims_start_correction(pg_temp.id('c2'), TRUE, 'Logged twice'));
SELECT pg_temp.must((SELECT status = 'pending' AND required_approvals = 2 FROM ims_entries WHERE id = pg_temp.id('v1')), 'cancelling needs approval');
SELECT ims_decide_entry(pg_temp.id('v1'), 1, FALSE, 'Not a duplicate');
SELECT pg_temp.must((ims_entry_state(pg_temp.id('c2'))->>'can_correct')::BOOLEAN, 'a refused cancellation can be asked again');
SELECT pg_temp.put('v2', ims_start_correction(pg_temp.id('c2'), TRUE, 'It is, see challan'));
SELECT ims_decide_entry(pg_temp.id('v2'), 1, TRUE, NULL);
SELECT pg_temp.act_as('bina'); SELECT ims_decide_entry(pg_temp.id('v2'), 1, TRUE, NULL);
SELECT pg_temp.act_as('owner');
SELECT pg_temp.must(pg_temp.stock() = 28800, 'a cancelled purchase leaves stock');

-- ---------- Files ----------
SELECT pg_temp.act_as('ravi');
SELECT pg_temp.put('p3', ims_save_purchase(NULL, pg_temp.purchase(10, 'f1'), '{"purchase_price":1}'));
SELECT set_config('t.path', pg_temp.id('acc') || '/' || pg_temp.id('p3') || '/slip.jpg', TRUE);
INSERT INTO storage.objects (bucket_id, name) VALUES ('ims-files', current_setting('t.path'));
SELECT pg_temp.must(ims_add_entry_file(pg_temp.id('p3'), 'weighbridge_slip', current_setting('t.path'), 'slip.jpg', 'image/jpeg', repeat('a', 64)) IS NOT NULL, 'file added');
SELECT pg_temp.must_fail($$SELECT ims_add_entry_file(pg_temp.id('p3'), 'weighbridge_slip', pg_temp.id('acc') || '/' || pg_temp.id('p1') || '/x.jpg', 'x.jpg', 'image/jpeg', repeat('a', 64))$$, 'ims_field_invalid', 'attaching a file of another entry');
SELECT pg_temp.must_fail($$SELECT ims_add_entry_file(pg_temp.id('p3'), 'boat_name', current_setting('t.path'), 'x.jpg', 'image/jpeg', repeat('a', 64))$$, 'ims_field_invalid', 'a file on a text field');
SELECT pg_temp.must_fail($$INSERT INTO storage.objects (bucket_id, name) VALUES ('ims-files', pg_temp.id('acc') || '/' || pg_temp.id('p1') || '/x.jpg')$$, '42501', 'uploading to a finished entry');
SELECT pg_temp.must((SELECT count(*) = 1 FROM storage.objects WHERE bucket_id = 'ims-files'), 'you can open your own file');
SELECT ims_submit_entry(pg_temp.id('p3'));
SELECT pg_temp.act_as('bina');
SELECT pg_temp.must(NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'ims-files') AND NOT EXISTS (SELECT 1 FROM ims_entry_files), 'photos may show prices, so they are hidden');
SELECT pg_temp.must((ims_entry_state(pg_temp.id('p3'))->>'hidden_files')::INT = 1, 'a hidden photo is mentioned');
SELECT pg_temp.act_as('anil');
SELECT pg_temp.must((SELECT count(*) = 1 FROM storage.objects WHERE bucket_id = 'ims-files'), 'photos open with the price permission');
SELECT pg_temp.act_as('ravi');
SELECT ims_cancel_entry(pg_temp.id('p3'));
SELECT pg_temp.must_fail($$SELECT ims_submit_entry(pg_temp.id('p3'))$$, 'ims_entry_locked', 'submitting a cancelled entry');

-- ---------- Settings ----------
SELECT pg_temp.put('old', ims_save_purchase(NULL, '{}', '{}'));
RESET ROLE;
UPDATE ims_entries SET updated_at = NOW() - INTERVAL '8 days' WHERE id = pg_temp.id('old');
UPDATE ims_process_settings SET required_approvals = 0 WHERE process = 'purchase';
SET LOCAL ROLE authenticated;
SELECT pg_temp.put('p4', ims_save_purchase(NULL, pg_temp.purchase(200, 'z1'), '{"purchase_price":1}'));
SELECT pg_temp.must((SELECT status = 'cancelled' FROM ims_entries WHERE id = pg_temp.id('old')), 'old drafts are cancelled');
SELECT pg_temp.must(ims_submit_entry(pg_temp.id('p4')) = 'approved', 'no approval needed when set to 0');
SELECT pg_temp.put('v3', ims_start_correction(pg_temp.id('p4'), TRUE, 'Mistake'));
SELECT pg_temp.must((SELECT status = 'pending' FROM ims_entries WHERE id = pg_temp.id('v3')), 'a correction is always approved by someone');

-- Someone switched off can do nothing, whatever they had.
RESET ROLE;
UPDATE ims_staff SET is_active = FALSE WHERE user_id = pg_temp.id('ravi');
SET LOCAL ROLE authenticated;
SELECT pg_temp.must(NOT EXISTS (SELECT 1 FROM ims_entries), 'a deactivated person sees nothing');
SELECT pg_temp.must_fail($$SELECT ims_save_purchase(NULL, '{}', '{}')$$, '42501', 'a deactivated person logging');
SELECT pg_temp.must_fail($$SELECT ims_cancel_entry(pg_temp.id('v3'))$$, 'P0002', 'a deactivated person cancelling');

-- ---------- The books add up ----------
RESET ROLE;
SELECT pg_temp.must(
  (SELECT sum(weight_kg) FROM ims_stock_movements)
  = (SELECT sum(weight_kg) FROM ims_entries WHERE status = 'approved' AND NOT is_void),
  'stock equals approved purchases and adjustments');
SELECT pg_temp.must_fail($$UPDATE ims_stock_movements SET weight_kg = 1$$, '42501', 'rewriting history');
DO $$
BEGIN
  DELETE FROM accounts WHERE id = pg_temp.id('acc');
  RAISE EXCEPTION 'a company with stock was deleted' USING ERRCODE = 'ZZ001';
EXCEPTION WHEN foreign_key_violation OR insufficient_privilege THEN NULL;
END;
$$;

ROLLBACK;

-- ============================================================
-- 072 — Purchases, approvals and stock (PRD phase 2)
--
--   1. Entries, their prices, files and approval decisions
--   2. Lots and stock movements
--   3. Who can see what
--   4. Save, submit, approve, withdraw, cancel, correct, adjust
--   5. Private storage for entry files
--
-- People can only read these tables. Every change goes through the
-- functions in part 4, so the rules hold whoever is calling.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Entries
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ims_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  process TEXT NOT NULL CHECK (process IN ('purchase', 'adjustment')),
  ref_no INTEGER NOT NULL,
  -- What people call it, e.g. "P-1042".
  ref TEXT NOT NULL,
  -- 'corrected' means a later approved correction has replaced this entry.
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'approved', 'rejected', 'cancelled', 'corrected')),
  -- Goes up with every submission; a decision only counts for the one it was made on.
  revision INTEGER NOT NULL DEFAULT 0,
  required_approvals INTEGER,
  created_by UUID NOT NULL,
  -- Kept as it was, so history stays readable for people who cannot see the staff list.
  created_by_name TEXT NOT NULL,
  location_id UUID,
  grade_id UUID,
  supplier_id UUID,
  -- Always kg. For an adjustment this is the change, and can be negative.
  weight_kg NUMERIC(12, 3),
  entry_date TIMESTAMPTZ,
  -- Every other detail, by field key. Prices and files have their own tables.
  details JSONB NOT NULL DEFAULT '{}',
  lot_id UUID,
  correction_of UUID,
  -- A correction that cancels the entry instead of changing it.
  is_void BOOLEAN NOT NULL DEFAULT FALSE,
  -- Why a correction or an adjustment was made.
  reason TEXT CHECK (length(reason) <= 1000),
  submitted_at TIMESTAMPTZ,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  search TEXT GENERATED ALWAYS AS (lower(
    ref || ' ' || COALESCE(details->>'boat_name', '') || ' ' || COALESCE(details->>'boat_owner', '')
    || ' ' || COALESCE(details->>'challan_no', '')
  )) STORED,
  UNIQUE (id, account_id),
  UNIQUE (account_id, process, ref_no),
  FOREIGN KEY (created_by, account_id) REFERENCES ims_staff (id, account_id),
  FOREIGN KEY (location_id, account_id) REFERENCES ims_locations (id, account_id),
  FOREIGN KEY (grade_id, account_id) REFERENCES ims_grades (id, account_id),
  FOREIGN KEY (supplier_id, account_id) REFERENCES ims_suppliers (id, account_id),
  FOREIGN KEY (correction_of, account_id) REFERENCES ims_entries (id, account_id),
  CHECK (weight_kg <> 0 AND (process = 'adjustment' OR weight_kg > 0)),
  CHECK (status IN ('draft', 'cancelled') OR
         (location_id IS NOT NULL AND grade_id IS NOT NULL AND weight_kg IS NOT NULL
          AND entry_date IS NOT NULL AND required_approvals IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_ims_entries_list ON ims_entries (account_id, process, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ims_entries_pending ON ims_entries (account_id) WHERE status = 'pending';
-- A rejected cancellation is finished; a rejected change can still be fixed.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ims_one_open_correction
  ON ims_entries (correction_of)
  WHERE status IN ('draft', 'pending') OR (status = 'rejected' AND NOT is_void);

CREATE TABLE IF NOT EXISTS ims_entry_prices (
  entry_id UUID NOT NULL,
  account_id UUID NOT NULL,
  field_key TEXT NOT NULL,
  price_kind TEXT NOT NULL CHECK (price_kind IN ('purchase', 'sale')),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount >= 0),
  -- Who typed it. Null when a correction copied it.
  entered_by UUID,
  PRIMARY KEY (entry_id, field_key),
  FOREIGN KEY (entry_id, account_id) REFERENCES ims_entries (id, account_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ims_entry_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id UUID NOT NULL,
  account_id UUID NOT NULL,
  field_key TEXT NOT NULL,
  -- A correction shares the files of the entry it corrects, so not unique.
  path TEXT NOT NULL,
  file_name TEXT NOT NULL CHECK (length(file_name) BETWEEN 1 AND 200),
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (entry_id, account_id) REFERENCES ims_entries (id, account_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_ims_entry_files_entry ON ims_entry_files (entry_id);
CREATE INDEX IF NOT EXISTS idx_ims_entry_files_path ON ims_entry_files (path);
CREATE INDEX IF NOT EXISTS idx_ims_entry_files_sha ON ims_entry_files (account_id, sha256);

CREATE TABLE IF NOT EXISTS ims_entry_decisions (
  entry_id UUID NOT NULL,
  account_id UUID NOT NULL,
  revision INTEGER NOT NULL,
  staff_id UUID NOT NULL,
  staff_name TEXT NOT NULL,
  approved BOOLEAN NOT NULL,
  reason TEXT CHECK (length(reason) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Each person counts once per submission.
  PRIMARY KEY (entry_id, revision, staff_id),
  FOREIGN KEY (entry_id, account_id) REFERENCES ims_entries (id, account_id) ON DELETE CASCADE,
  CHECK (approved OR length(btrim(reason)) > 0)
);

-- ------------------------------------------------------------
-- 2. Lots and stock movements
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ims_lots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL,
  -- The reference of the purchase that created it; never changes.
  ref TEXT NOT NULL,
  -- The entry that currently describes it: the purchase, or its latest correction.
  entry_id UUID NOT NULL,
  grade_id UUID NOT NULL,
  boat_name TEXT,
  received_at TIMESTAMPTZ NOT NULL,
  UNIQUE (id, account_id),
  FOREIGN KEY (entry_id, account_id) REFERENCES ims_entries (id, account_id) ON DELETE CASCADE,
  FOREIGN KEY (grade_id, account_id) REFERENCES ims_grades (id, account_id)
);

ALTER TABLE ims_entries DROP CONSTRAINT IF EXISTS ims_entries_lot_fkey;
ALTER TABLE ims_entries ADD CONSTRAINT ims_entries_lot_fkey
  FOREIGN KEY (lot_id, account_id) REFERENCES ims_lots (id, account_id);
-- Two counts of the same coal waiting together would both be applied.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ims_one_pending_adjustment
  ON ims_entries (lot_id, location_id) WHERE process = 'adjustment' AND status = 'pending';

-- Stock is the sum of these rows and nothing else.
CREATE TABLE IF NOT EXISTS ims_stock_movements (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id UUID NOT NULL,
  entry_id UUID NOT NULL,
  lot_id UUID NOT NULL,
  location_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('purchase', 'reversal', 'adjustment')),
  weight_kg NUMERIC(12, 3) NOT NULL CHECK (weight_kg <> 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- One entry can never move the same stock twice.
  UNIQUE (entry_id, kind, lot_id, location_id),
  FOREIGN KEY (entry_id, account_id) REFERENCES ims_entries (id, account_id) ON DELETE CASCADE,
  FOREIGN KEY (lot_id, account_id) REFERENCES ims_lots (id, account_id),
  FOREIGN KEY (location_id, account_id) REFERENCES ims_locations (id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_ims_movements_lot ON ims_stock_movements (lot_id, location_id);
CREATE INDEX IF NOT EXISTS idx_ims_movements_account ON ims_stock_movements (account_id, id DESC);

-- Stock history is permanent. This also stops a company that has any from
-- being deleted, for example by removing the owner's login.
CREATE OR REPLACE FUNCTION public.ims_keep_movements()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'stock movements cannot be changed' USING ERRCODE = '42501';
END;
$$;
DROP TRIGGER IF EXISTS ims_keep_movements ON ims_stock_movements;
CREATE TRIGGER ims_keep_movements
  BEFORE UPDATE OR DELETE ON ims_stock_movements
  FOR EACH ROW EXECUTE FUNCTION public.ims_keep_movements();

-- Checked once per statement, so a correction can take out the old weight
-- and put in the new one together. Locking the lots makes people who move
-- the same coal at the same moment wait for each other.
CREATE OR REPLACE FUNCTION public.ims_check_stock()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM 1 FROM ims_lots WHERE id IN (SELECT lot_id FROM added) ORDER BY id FOR UPDATE;
  IF EXISTS (
    SELECT 1 FROM ims_stock_movements m
    WHERE (m.lot_id, m.location_id) IN (SELECT lot_id, location_id FROM added)
    GROUP BY m.lot_id, m.location_id
    HAVING sum(m.weight_kg) < 0
  ) THEN
    RAISE EXCEPTION 'ims_stock_negative' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS ims_check_stock ON ims_stock_movements;
CREATE TRIGGER ims_check_stock
  AFTER INSERT ON ims_stock_movements
  REFERENCING NEW TABLE AS added
  FOR EACH STATEMENT EXECUTE FUNCTION public.ims_check_stock();

CREATE OR REPLACE VIEW ims_stock WITH (security_invoker = true) AS
  SELECT m.account_id, m.location_id, l.grade_id, m.lot_id, l.ref AS lot_ref, l.boat_name,
         l.received_at, l.entry_id, sum(m.weight_kg) AS weight_kg
  FROM ims_stock_movements m
  JOIN ims_lots l ON l.id = m.lot_id
  GROUP BY m.account_id, m.location_id, l.grade_id, m.lot_id, l.ref, l.boat_name, l.received_at, l.entry_id
  HAVING sum(m.weight_kg) <> 0;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['ims_entries', 'ims_entry_prices', 'ims_entry_files', 'ims_lots'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS ims_audit ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER ims_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I
       FOR EACH ROW EXECUTE FUNCTION public.ims_audit()', t);
  END LOOP;
END;
$$;

-- ------------------------------------------------------------
-- 3. Who can see what
-- ------------------------------------------------------------

-- Someone allowed to adjust stock can approve another person's adjustment.
CREATE OR REPLACE FUNCTION public.ims_approve_permission(p_process TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_process
    WHEN 'purchase' THEN 'purchases.approve'
    WHEN 'order' THEN 'orders.approve'
    WHEN 'dispatch' THEN 'dispatch.approve'
    WHEN 'receipt' THEN 'receipts.approve'
    WHEN 'delivery' THEN 'deliveries.approve'
    WHEN 'adjustment' THEN 'stock.adjust'
  END;
$$;

-- The signed-in person's staff record; null when they are deactivated.
CREATE OR REPLACE FUNCTION public.ims_staff_id()
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.id
  FROM profiles p
  JOIN ims_staff s ON s.user_id = p.user_id AND s.account_id = p.account_id
  WHERE p.user_id = auth.uid() AND s.is_active;
$$;

CREATE OR REPLACE FUNCTION public.ims_visible_locations()
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT l.id
  FROM ims_locations l
  JOIN ims_staff s ON s.id = ims_staff_id() AND s.account_id = l.account_id
  WHERE ims_is_admin() OR s.all_locations OR EXISTS (
    SELECT 1 FROM ims_staff_locations sl WHERE sl.staff_id = s.id AND sl.location_id = l.id
  );
$$;

-- Your own entries always; other people's once they have been submitted.
CREATE OR REPLACE FUNCTION public.ims_can_see_entry(
  p_account UUID, p_process TEXT, p_status TEXT, p_submitted_at TIMESTAMPTZ, p_created_by UUID, p_location UUID
) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    p_account = ims_account_id() AND (
      ims_is_admin()
      OR p_created_by = ims_staff_id()
      OR (
        p_status <> 'draft' AND p_submitted_at IS NOT NULL
        AND CASE p_process
          WHEN 'purchase' THEN
            ims_can('purchases.view') OR ims_can('purchases.approve') OR ims_can('purchases.correct')
          WHEN 'adjustment' THEN ims_can('stock.view') OR ims_can('stock.adjust')
          ELSE FALSE
        END
        AND p_location IN (SELECT ims_visible_locations())
      )
    ), FALSE);
$$;

CREATE OR REPLACE FUNCTION public.ims_can_approve_entry(e ims_entries)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    e.account_id = ims_account_id()
    AND e.status = 'pending'
    AND ims_can(ims_approve_permission(e.process))
    AND e.location_id IN (SELECT ims_visible_locations())
    AND (ims_is_admin() OR e.created_by <> ims_staff_id())
    AND NOT EXISTS (
      SELECT 1 FROM ims_entry_decisions d
      WHERE d.entry_id = e.id AND d.revision = e.revision AND d.staff_id = ims_staff_id()
    ), FALSE);
$$;

-- Only the person who logged an entry changes it, and only before approval.
CREATE OR REPLACE FUNCTION public.ims_can_edit_entry(p_entry_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM ims_entries e
    WHERE e.id = p_entry_id
      AND e.account_id = ims_account_id()
      AND e.created_by = ims_staff_id()
      AND e.process = 'purchase'
      AND NOT e.is_void
      AND e.status IN ('draft', 'rejected')
      AND ims_can(CASE WHEN e.correction_of IS NULL THEN 'purchases.log' ELSE 'purchases.correct' END)
  );
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ims_entries', 'ims_entry_prices', 'ims_entry_files', 'ims_entry_decisions', 'ims_lots', 'ims_stock_movements'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read', t);
  END LOOP;
END;
$$;
REVOKE ALL ON ims_stock FROM anon, authenticated;
GRANT SELECT ON ims_stock TO authenticated, service_role;

CREATE POLICY ims_entries_read ON ims_entries FOR SELECT TO authenticated
  USING (ims_can_see_entry(account_id, process, status, submitted_at, created_by, location_id));

-- Subqueries on ims_entries below are themselves limited by the policy above.
CREATE POLICY ims_entry_decisions_read ON ims_entry_decisions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM ims_entries e WHERE e.id = entry_id));

-- Without the price permission you see only what you typed or photographed
-- yourself, and only until the entry is approved.
CREATE POLICY ims_entry_prices_read ON ims_entry_prices FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM ims_entries e
    WHERE e.id = entry_id AND (
      (SELECT ims_can('prices.purchase')) AND price_kind = 'purchase'
      OR (SELECT ims_can('prices.sale')) AND price_kind = 'sale'
      OR entered_by = (SELECT ims_staff_id()) AND e.status IN ('draft', 'pending', 'rejected')
    )
  ));
CREATE POLICY ims_entry_files_read ON ims_entry_files FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM ims_entries e
    WHERE e.id = entry_id AND (
      (SELECT ims_can('prices.purchase'))
      OR uploaded_by = (SELECT ims_staff_id()) AND e.status IN ('draft', 'pending', 'rejected')
    )
  ));

CREATE POLICY ims_stock_movements_read ON ims_stock_movements FOR SELECT TO authenticated
  USING (account_id = (SELECT ims_account_id())
         AND ((SELECT ims_can('stock.view')) OR (SELECT ims_can('stock.adjust')))
         AND location_id IN (SELECT ims_visible_locations()));
CREATE POLICY ims_lots_read ON ims_lots FOR SELECT TO authenticated
  USING (account_id = (SELECT ims_account_id())
         AND EXISTS (SELECT 1 FROM ims_stock_movements m WHERE m.lot_id = ims_lots.id));

-- ------------------------------------------------------------
-- 4. Changing entries
-- ------------------------------------------------------------

-- Unfinished entries are cancelled after the number of days in settings.
CREATE OR REPLACE FUNCTION public.ims_expire_drafts(p_account UUID)
RETURNS VOID
LANGUAGE sql SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE ims_entries e SET status = 'cancelled'
  FROM ims_settings s
  WHERE s.account_id = p_account AND e.account_id = p_account AND e.status = 'draft'
    AND e.updated_at < NOW() - make_interval(days => s.draft_days);
$$;

CREATE OR REPLACE FUNCTION public.ims_next_ref(p_account UUID, p_process TEXT)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ims_ref:' || p_process), hashtext(p_account::TEXT));
  RETURN (SELECT COALESCE(max(ref_no), 1000) + 1 FROM ims_entries
          WHERE account_id = p_account AND process = p_process);
END;
$$;

-- Lock an entry the caller may see, or fail as if it did not exist.
CREATE OR REPLACE FUNCTION public.ims_lock_entry(p_entry_id UUID)
RETURNS ims_entries
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e ims_entries;
BEGIN
  SELECT * INTO e FROM ims_entries WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND OR ims_staff_id() IS NULL
     OR NOT ims_can_see_entry(e.account_id, e.process, e.status, e.submitted_at, e.created_by, e.location_id) THEN
    RAISE EXCEPTION 'entry not found' USING ERRCODE = 'P0002';
  END IF;
  RETURN e;
END;
$$;

-- Check the free-form details against the fields set up by the admin.
-- Values for fields that are switched off are dropped.
CREATE OR REPLACE FUNCTION public.ims_clean_details(p_account UUID, p_process TEXT, p_values JSONB)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  f ims_entry_fields;
  v JSONB;
  v_text TEXT;
  v_ok BOOLEAN;
  v_out JSONB := '{}';
BEGIN
  FOR f IN
    SELECT * FROM ims_entry_fields
    WHERE account_id = p_account AND process = p_process AND requirement <> 'off'
      AND field_type NOT IN ('reference', 'money', 'photo')
      AND key NOT IN ('weight', 'entry_date')
  LOOP
    v := p_values->f.key;
    v_text := btrim(p_values->>f.key);
    CONTINUE WHEN v_text IS NULL OR v_text = '';
    BEGIN
      v_ok := CASE f.field_type
        WHEN 'text' THEN
          jsonb_typeof(v) = 'string' AND length(v_text) <= CASE f.key WHEN 'notes' THEN 2000 ELSE 200 END
        WHEN 'choice' THEN jsonb_typeof(v) = 'string' AND v_text = ANY (f.choices)
        WHEN 'date' THEN
          jsonb_typeof(v) = 'string' AND length(v_text) <= 40 AND v_text::TIMESTAMPTZ IS NOT NULL
        ELSE jsonb_typeof(v) = 'number' AND v_text::NUMERIC BETWEEN 0 AND 999999999
      END;
    EXCEPTION WHEN data_exception THEN
      v_ok := FALSE;
    END;
    IF v_ok IS NOT TRUE THEN
      RAISE EXCEPTION 'ims_field_invalid:%', f.key USING ERRCODE = '23514';
    END IF;
    v_out := v_out || jsonb_build_object(f.key, CASE jsonb_typeof(v) WHEN 'string' THEN to_jsonb(v_text) ELSE v END);
  END LOOP;
  RETURN v_out;
END;
$$;

-- Create a draft purchase (p_entry_id null) or change one. Both arguments
-- are keyed by field. Prices left out of p_prices are not touched, because
-- the person saving may not be allowed to see them.
CREATE OR REPLACE FUNCTION public.ims_save_purchase(p_entry_id UUID, p_values JSONB, p_prices JSONB)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID := ims_account_id();
  v_staff UUID := ims_staff_id();
  v_no INTEGER;
  e ims_entries;
  v_location UUID := NULLIF(p_values->>'to_location', '')::UUID;
  v_grade UUID := NULLIF(p_values->>'grade', '')::UUID;
  v_supplier UUID := NULLIF(p_values->>'supplier', '')::UUID;
  v_weight NUMERIC := NULLIF(p_values->>'weight', '')::NUMERIC;
  v_date TIMESTAMPTZ := NULLIF(p_values->>'entry_date', '')::TIMESTAMPTZ;
  v_key TEXT;
  v_amount NUMERIC;
  v_kind TEXT;
BEGIN
  IF p_entry_id IS NULL THEN
    IF v_staff IS NULL OR NOT ims_can('purchases.log') THEN
      RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
    END IF;
    PERFORM ims_expire_drafts(v_account);
    v_no := ims_next_ref(v_account, 'purchase');
    INSERT INTO ims_entries (account_id, process, ref_no, ref, created_by, created_by_name)
    SELECT v_account, 'purchase', v_no, 'P-' || v_no, v_staff, full_name FROM ims_staff WHERE id = v_staff
    RETURNING * INTO e;
  ELSE
    e := ims_lock_entry(p_entry_id);
    IF NOT ims_can_edit_entry(e.id) THEN
      RAISE EXCEPTION 'ims_entry_locked' USING ERRCODE = '23514';
    END IF;
  END IF;

  -- Something already on the entry may since have been made inactive; only
  -- a new choice has to be active.
  IF v_location IS DISTINCT FROM e.location_id AND v_location IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM ims_locations WHERE id = v_location AND is_active AND id IN (SELECT ims_visible_locations())
  ) THEN
    RAISE EXCEPTION 'ims_field_invalid:to_location' USING ERRCODE = '23514';
  END IF;
  IF v_grade IS DISTINCT FROM e.grade_id AND v_grade IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM ims_grades WHERE id = v_grade AND account_id = v_account AND is_active
  ) THEN
    RAISE EXCEPTION 'ims_field_invalid:grade' USING ERRCODE = '23514';
  END IF;
  IF v_supplier IS DISTINCT FROM e.supplier_id AND v_supplier IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM ims_suppliers WHERE id = v_supplier AND account_id = v_account AND is_active
  ) THEN
    RAISE EXCEPTION 'ims_field_invalid:supplier' USING ERRCODE = '23514';
  END IF;
  IF NOT (round(v_weight, 3) > 0 AND v_weight < 999999999) THEN
    RAISE EXCEPTION 'ims_field_invalid:weight' USING ERRCODE = '23514';
  END IF;
  IF v_date > NOW() + INTERVAL '1 day' OR v_date < '2000-01-01' THEN
    RAISE EXCEPTION 'ims_field_invalid:entry_date' USING ERRCODE = '23514';
  END IF;

  UPDATE ims_entries
  SET location_id = v_location, grade_id = v_grade, supplier_id = v_supplier,
      weight_kg = v_weight, entry_date = v_date,
      details = ims_clean_details(v_account, 'purchase', p_values),
      updated_at = NOW()
  WHERE id = e.id;

  FOR v_key IN SELECT jsonb_object_keys(COALESCE(p_prices, '{}')) LOOP
    SELECT price_kind INTO v_kind FROM ims_entry_fields
    WHERE account_id = v_account AND process = 'purchase' AND key = v_key
      AND field_type = 'money' AND requirement <> 'off';
    CONTINUE WHEN NOT FOUND;
    v_amount := NULLIF(p_prices->>v_key, '')::NUMERIC;
    IF NOT (v_amount BETWEEN 0 AND 999999999999) THEN
      RAISE EXCEPTION 'ims_field_invalid:%', v_key USING ERRCODE = '23514';
    END IF;
    IF v_amount IS NULL THEN
      DELETE FROM ims_entry_prices WHERE entry_id = e.id AND field_key = v_key;
    ELSE
      INSERT INTO ims_entry_prices (entry_id, account_id, field_key, price_kind, amount, entered_by)
      VALUES (e.id, v_account, v_key, v_kind, v_amount, v_staff)
      ON CONFLICT (entry_id, field_key)
      DO UPDATE SET amount = EXCLUDED.amount, entered_by = EXCLUDED.entered_by
      WHERE ims_entry_prices.amount <> EXCLUDED.amount;
    END IF;
  END LOOP;
  RETURN e.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ims_add_entry_file(
  p_entry_id UUID, p_field_key TEXT, p_path TEXT, p_file_name TEXT, p_mime_type TEXT, p_sha256 TEXT
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e ims_entries := ims_lock_entry(p_entry_id);
  v_id UUID;
BEGIN
  IF NOT ims_can_edit_entry(e.id) THEN
    RAISE EXCEPTION 'ims_entry_locked' USING ERRCODE = '23514';
  END IF;
  -- Nobody may attach, and so open, a file that belongs to another entry.
  IF NOT starts_with(p_path, e.account_id || '/' || e.id || '/') OR NOT EXISTS (
    SELECT 1 FROM ims_entry_fields
    WHERE account_id = e.account_id AND process = e.process AND key = p_field_key
      AND field_type = 'photo' AND requirement <> 'off'
  ) THEN
    RAISE EXCEPTION 'ims_field_invalid:%', p_field_key USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) FROM ims_entry_files WHERE entry_id = e.id) >= 20 THEN
    RAISE EXCEPTION 'ims_too_many_files' USING ERRCODE = '23514';
  END IF;
  INSERT INTO ims_entry_files (entry_id, account_id, field_key, path, file_name, mime_type, sha256, uploaded_by)
  VALUES (e.id, e.account_id, p_field_key, p_path, p_file_name, p_mime_type, p_sha256, ims_staff_id())
  RETURNING id INTO v_id;
  UPDATE ims_entries SET updated_at = NOW() WHERE id = e.id;
  RETURN v_id;
END;
$$;

-- Takes the file off the entry. The stored file stays, out of reach,
-- because a correction may share it and the audit history refers to it.
CREATE OR REPLACE FUNCTION public.ims_remove_entry_file(p_file_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e ims_entries := ims_lock_entry((SELECT entry_id FROM ims_entry_files WHERE id = p_file_id));
BEGIN
  IF NOT ims_can_edit_entry(e.id) THEN
    RAISE EXCEPTION 'ims_entry_locked' USING ERRCODE = '23514';
  END IF;
  DELETE FROM ims_entry_files WHERE id = p_file_id;
END;
$$;

-- Required details that an entry does not have yet.
CREATE OR REPLACE FUNCTION public.ims_missing_fields(e ims_entries)
RETURNS TEXT[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(array_agg(f.key ORDER BY f.position, f.created_at), '{}')
  FROM ims_entry_fields f
  WHERE f.account_id = e.account_id AND f.process = e.process AND f.requirement = 'required'
    AND NOT e.is_void
    AND NOT CASE
      WHEN f.key = 'to_location' THEN e.location_id IS NOT NULL
      WHEN f.key = 'grade' THEN e.grade_id IS NOT NULL
      WHEN f.key = 'supplier' THEN e.supplier_id IS NOT NULL
      WHEN f.key = 'weight' THEN e.weight_kg IS NOT NULL
      WHEN f.key = 'entry_date' THEN e.entry_date IS NOT NULL
      WHEN f.field_type = 'money' THEN
        EXISTS (SELECT 1 FROM ims_entry_prices p WHERE p.entry_id = e.id AND p.field_key = f.key)
      WHEN f.field_type = 'photo' THEN
        EXISTS (SELECT 1 FROM ims_entry_files x WHERE x.entry_id = e.id AND x.field_key = f.key)
      ELSE e.details ? f.key
    END;
$$;

-- Final approval: mark the entry approved and move the stock, in the
-- caller's transaction. The entry row is already locked.
CREATE OR REPLACE FUNCTION public.ims_post_entry(p_entry_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e ims_entries;
  o ims_entries;
  v_lot UUID;
BEGIN
  SELECT * INTO e FROM ims_entries WHERE id = p_entry_id FOR UPDATE;

  IF e.process = 'adjustment' THEN
    INSERT INTO ims_stock_movements (account_id, entry_id, lot_id, location_id, kind, weight_kg)
    VALUES (e.account_id, e.id, e.lot_id, e.location_id, 'adjustment', e.weight_kg);
    UPDATE ims_entries SET status = 'approved', decided_at = NOW() WHERE id = e.id;
    RETURN;
  END IF;

  IF e.correction_of IS NOT NULL THEN
    SELECT * INTO o FROM ims_entries WHERE id = e.correction_of FOR UPDATE;
    IF o.status <> 'approved' THEN
      RAISE EXCEPTION 'ims_entry_changed' USING ERRCODE = '23514';
    END IF;
    -- Coal of another grade is another lot.
    IF e.is_void OR e.grade_id = o.grade_id THEN
      v_lot := o.lot_id;
    END IF;
  END IF;

  IF v_lot IS NULL THEN
    INSERT INTO ims_lots (account_id, ref, entry_id, grade_id, boat_name, received_at)
    VALUES (e.account_id, e.ref, e.id, e.grade_id, e.details->>'boat_name', e.entry_date)
    RETURNING id INTO v_lot;
  ELSIF NOT e.is_void THEN
    UPDATE ims_lots
    SET entry_id = e.id, boat_name = e.details->>'boat_name', received_at = e.entry_date
    WHERE id = v_lot;
  END IF;

  INSERT INTO ims_stock_movements (account_id, entry_id, lot_id, location_id, kind, weight_kg)
  SELECT e.account_id, e.id, x.lot, x.location, x.kind, x.kg
  FROM (VALUES
    (o.lot_id, o.location_id, 'reversal', -o.weight_kg),
    (v_lot, e.location_id, 'purchase', CASE WHEN NOT e.is_void THEN e.weight_kg END)
  ) AS x(lot, location, kind, kg)
  WHERE x.kg IS NOT NULL;

  UPDATE ims_entries SET status = 'corrected' WHERE id = o.id;
  UPDATE ims_entries SET status = 'approved', decided_at = NOW(), lot_id = v_lot WHERE id = e.id;
END;
$$;

-- The person who logged it confirms the details and sends it for approval.
CREATE OR REPLACE FUNCTION public.ims_submit_entry(p_entry_id UUID)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e ims_entries := ims_lock_entry(p_entry_id);
  v_missing TEXT[];
  v_required INTEGER;
BEGIN
  IF NOT (ims_can_edit_entry(e.id) OR (e.is_void AND e.status = 'draft' AND e.created_by = ims_staff_id())) THEN
    RAISE EXCEPTION 'ims_entry_locked' USING ERRCODE = '23514';
  END IF;
  v_missing := ims_missing_fields(e);
  IF cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION 'ims_missing_fields:%', array_to_string(v_missing, ',') USING ERRCODE = '23514';
  END IF;

  SELECT required_approvals INTO v_required FROM ims_process_settings
  WHERE account_id = e.account_id AND process = e.process;
  -- Changing approved stock always needs somebody to agree.
  IF e.correction_of IS NOT NULL THEN
    v_required := GREATEST(v_required, 1);
  END IF;

  UPDATE ims_entries
  SET status = 'pending', revision = revision + 1, required_approvals = v_required,
      -- Only empty when the admin does not ask for a date.
      entry_date = COALESCE(entry_date, NOW()),
      submitted_at = NOW(), decided_at = NULL, updated_at = NOW()
  WHERE id = e.id;
  IF v_required = 0 THEN
    PERFORM ims_post_entry(e.id);
    RETURN 'approved';
  END IF;
  RETURN 'pending';
END;
$$;

-- p_revision is the submission the approver was looking at.
CREATE OR REPLACE FUNCTION public.ims_decide_entry(
  p_entry_id UUID, p_revision INTEGER, p_approve BOOLEAN, p_reason TEXT
) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e ims_entries := ims_lock_entry(p_entry_id);
  v_staff UUID := ims_staff_id();
BEGIN
  IF e.status <> 'pending' OR e.revision IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION 'ims_entry_changed' USING ERRCODE = '23514';
  END IF;
  IF e.created_by = v_staff AND NOT ims_is_admin() THEN
    RAISE EXCEPTION 'ims_own_entry' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM ims_entry_decisions
             WHERE entry_id = e.id AND revision = e.revision AND staff_id = v_staff) THEN
    RAISE EXCEPTION 'ims_already_decided' USING ERRCODE = '23514';
  END IF;
  IF p_approve IS NULL OR NOT ims_can_approve_entry(e) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF NOT p_approve AND COALESCE(btrim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'ims_reason_required' USING ERRCODE = '23514';
  END IF;

  INSERT INTO ims_entry_decisions (entry_id, account_id, revision, staff_id, staff_name, approved, reason)
  SELECT e.id, e.account_id, e.revision, v_staff, full_name, p_approve, NULLIF(btrim(p_reason), '')
  FROM ims_staff WHERE id = v_staff;

  IF NOT p_approve THEN
    UPDATE ims_entries SET status = 'rejected', decided_at = NOW(), updated_at = NOW() WHERE id = e.id;
    RETURN 'rejected';
  END IF;
  IF (SELECT count(*) FROM ims_entry_decisions
      WHERE entry_id = e.id AND revision = e.revision AND approved) >= e.required_approvals THEN
    PERFORM ims_post_entry(e.id);
    RETURN 'approved';
  END IF;
  RETURN 'pending';
END;
$$;

-- Take a waiting entry back to change it. Approvals so far stop counting,
-- because submitting again starts a new revision.
CREATE OR REPLACE FUNCTION public.ims_withdraw_entry(p_entry_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e ims_entries := ims_lock_entry(p_entry_id);
BEGIN
  IF e.status <> 'pending' OR e.created_by <> ims_staff_id() OR e.process <> 'purchase' OR e.is_void THEN
    RAISE EXCEPTION 'ims_entry_locked' USING ERRCODE = '23514';
  END IF;
  UPDATE ims_entries SET status = 'draft', updated_at = NOW() WHERE id = e.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ims_cancel_entry(p_entry_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e ims_entries := ims_lock_entry(p_entry_id);
BEGIN
  IF e.status NOT IN ('draft', 'pending', 'rejected')
     OR NOT (e.created_by = ims_staff_id() OR ims_is_admin()) THEN
    RAISE EXCEPTION 'ims_entry_locked' USING ERRCODE = '23514';
  END IF;
  UPDATE ims_entries SET status = 'cancelled', updated_at = NOW() WHERE id = e.id;
END;
$$;

-- Approved entries are never changed. This makes a copy to change, or
-- (p_void) asks for the entry to be cancelled, which is sent straight away.
CREATE OR REPLACE FUNCTION public.ims_start_correction(p_entry_id UUID, p_void BOOLEAN, p_reason TEXT)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  o ims_entries := ims_lock_entry(p_entry_id);
  v_staff UUID := ims_staff_id();
  v_no INTEGER;
  v_id UUID;
BEGIN
  IF NOT ims_can('purchases.correct') OR NOT (o.location_id IN (SELECT ims_visible_locations())) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF o.process <> 'purchase' OR o.status <> 'approved' OR o.is_void THEN
    RAISE EXCEPTION 'ims_entry_changed' USING ERRCODE = '23514';
  END IF;
  IF COALESCE(btrim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'ims_reason_required' USING ERRCODE = '23514';
  END IF;
  PERFORM ims_expire_drafts(o.account_id);

  v_no := ims_next_ref(o.account_id, o.process);
  INSERT INTO ims_entries
    (account_id, process, ref_no, ref, created_by, created_by_name, location_id, grade_id, supplier_id,
     weight_kg, entry_date, details, correction_of, is_void, reason)
  SELECT o.account_id, o.process, v_no, 'P-' || v_no, v_staff, s.full_name, o.location_id, o.grade_id,
         o.supplier_id, o.weight_kg, o.entry_date, o.details, o.id, p_void, btrim(p_reason)
  FROM ims_staff s WHERE s.id = v_staff
  RETURNING id INTO v_id;
  INSERT INTO ims_entry_prices (entry_id, account_id, field_key, price_kind, amount)
  SELECT v_id, account_id, field_key, price_kind, amount FROM ims_entry_prices WHERE entry_id = o.id;
  INSERT INTO ims_entry_files (entry_id, account_id, field_key, path, file_name, mime_type, sha256, uploaded_by)
  SELECT v_id, account_id, field_key, path, file_name, mime_type, sha256, uploaded_by
  FROM ims_entry_files WHERE entry_id = o.id;

  IF p_void THEN
    PERFORM ims_submit_entry(v_id);
  END IF;
  RETURN v_id;
END;
$$;

-- After a physical count: the person gives the weight that is really
-- there, and the difference is what gets approved.
CREATE OR REPLACE FUNCTION public.ims_submit_adjustment(
  p_lot_id UUID, p_location_id UUID, p_counted_kg NUMERIC, p_reason TEXT
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID := ims_account_id();
  v_staff UUID := ims_staff_id();
  v_counted NUMERIC := round(p_counted_kg, 3);
  v_system NUMERIC;
  v_grade UUID;
  v_no INTEGER;
  v_id UUID;
BEGIN
  IF v_staff IS NULL OR NOT ims_can('stock.adjust')
     OR NOT (p_location_id IN (SELECT ims_visible_locations())) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  -- Held until the count is saved, so the weight cannot move in between.
  SELECT grade_id INTO v_grade FROM ims_lots WHERE id = p_lot_id AND account_id = v_account FOR UPDATE;
  SELECT sum(m.weight_kg) INTO v_system FROM ims_stock_movements m
  WHERE m.lot_id = p_lot_id AND m.location_id = p_location_id AND m.account_id = v_account;
  IF v_system IS NULL THEN
    RAISE EXCEPTION 'no such stock' USING ERRCODE = 'P0002';
  END IF;
  IF v_counted IS NULL OR v_counted < 0 OR v_counted >= 999999999 THEN
    RAISE EXCEPTION 'ims_field_invalid:weight' USING ERRCODE = '23514';
  END IF;
  IF v_counted = v_system THEN
    RAISE EXCEPTION 'ims_no_change' USING ERRCODE = '23514';
  END IF;
  IF COALESCE(btrim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'ims_reason_required' USING ERRCODE = '23514';
  END IF;

  v_no := ims_next_ref(v_account, 'adjustment');
  INSERT INTO ims_entries
    (account_id, process, ref_no, ref, status, revision, required_approvals, created_by, created_by_name,
     location_id, grade_id, lot_id, weight_kg, entry_date, details, reason, submitted_at)
  SELECT v_account, 'adjustment', v_no, 'A-' || v_no, 'pending', 1, 1, v_staff, s.full_name,
         p_location_id, v_grade, p_lot_id, v_counted - v_system, NOW(),
         jsonb_build_object('system_kg', v_system, 'counted_kg', v_counted), btrim(p_reason), NOW()
  FROM ims_staff s WHERE s.id = v_staff
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- Things an approver should look at before deciding.
CREATE OR REPLACE FUNCTION public.ims_entry_warnings(e ims_entries)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  WITH others AS (
    SELECT o.* FROM ims_entries o
    WHERE o.account_id = e.account_id AND o.process = e.process AND o.id <> e.id
      AND o.status IN ('pending', 'approved') AND NOT o.is_void
      -- A correction naturally repeats the entry it corrects.
      AND o.id IS DISTINCT FROM e.correction_of AND o.correction_of IS DISTINCT FROM e.id
  ), found AS (
    SELECT 'duplicate_challan' AS code, string_agg(o.ref, ', ' ORDER BY o.ref_no) AS refs
    FROM others o
    WHERE lower(btrim(o.details->>'challan_no')) = lower(btrim(e.details->>'challan_no'))
    UNION ALL
    SELECT 'duplicate_file', string_agg(DISTINCT o.ref, ', ')
    FROM others o
    JOIN ims_entry_files theirs ON theirs.entry_id = o.id
    JOIN ims_entry_files mine ON mine.entry_id = e.id AND mine.sha256 = theirs.sha256
    UNION ALL
    SELECT 'net_weight', ''
    WHERE abs((e.details->>'gross_weight')::NUMERIC - (e.details->>'tare_weight')::NUMERIC - e.weight_kg) > 1
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('code', code, 'refs', refs)), '[]')
  FROM found
  WHERE refs IS NOT NULL AND e.process = 'purchase' AND NOT e.is_void
    AND e.status IN ('draft', 'pending', 'rejected');
$$;

-- Everything the entry screen needs beyond the row itself.
CREATE OR REPLACE FUNCTION public.ims_entry_state(p_entry_id UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  e ims_entries;
  v_me UUID := ims_staff_id();
  v_prices BOOLEAN := ims_can('prices.purchase');
  v_open BOOLEAN;
BEGIN
  SELECT * INTO e FROM ims_entries WHERE id = p_entry_id;
  IF NOT FOUND OR v_me IS NULL
     OR NOT ims_can_see_entry(e.account_id, e.process, e.status, e.submitted_at, e.created_by, e.location_id) THEN
    RAISE EXCEPTION 'entry not found' USING ERRCODE = 'P0002';
  END IF;
  v_open := e.status IN ('draft', 'pending', 'rejected');

  RETURN jsonb_build_object(
    'location', (SELECT name FROM ims_locations WHERE id = e.location_id),
    'grade', (SELECT name FROM ims_grades WHERE id = e.grade_id),
    'supplier', (SELECT name FROM ims_suppliers WHERE id = e.supplier_id),
    'lot', (SELECT concat_ws(' · ', l.ref, l.boat_name) FROM ims_lots l WHERE l.id = e.lot_id),
    'missing', to_jsonb(CASE WHEN e.status IN ('draft', 'rejected') AND e.process = 'purchase'
                             THEN ims_missing_fields(e) ELSE '{}'::TEXT[] END),
    'warnings', ims_entry_warnings(e),
    'hidden_prices', (
      SELECT COALESCE(jsonb_agg(p.field_key), '[]') FROM ims_entry_prices p
      WHERE p.entry_id = e.id AND NOT v_prices AND NOT (v_open AND p.entered_by IS NOT DISTINCT FROM v_me)),
    'hidden_files', (
      SELECT count(*) FROM ims_entry_files x
      WHERE x.entry_id = e.id AND NOT v_prices AND NOT (v_open AND x.uploaded_by = v_me)),
    'corrects', (SELECT jsonb_build_object('id', o.id, 'ref', o.ref) FROM ims_entries o WHERE o.id = e.correction_of),
    'corrected_by', (
      SELECT jsonb_build_object('id', c.id, 'ref', c.ref, 'status', c.status) FROM ims_entries c
      WHERE c.correction_of = e.id AND c.status IN ('pending', 'approved', 'corrected')
      ORDER BY c.ref_no DESC LIMIT 1),
    'can_edit', ims_can_edit_entry(e.id),
    'can_approve', ims_can_approve_entry(e),
    'can_withdraw', e.status = 'pending' AND e.created_by = v_me AND e.process = 'purchase' AND NOT e.is_void,
    'can_cancel', v_open AND (e.created_by = v_me OR ims_is_admin()),
    'can_correct', e.process = 'purchase' AND e.status = 'approved' AND NOT e.is_void
      AND ims_can('purchases.correct') AND e.location_id IN (SELECT ims_visible_locations())
      AND NOT EXISTS (SELECT 1 FROM ims_entries c
                      WHERE c.correction_of = e.id
                        AND (c.status IN ('draft', 'pending') OR (c.status = 'rejected' AND NOT c.is_void)))
  );
END;
$$;

-- Entries waiting for the signed-in person's approval.
CREATE OR REPLACE FUNCTION public.ims_waiting_for_me()
RETURNS SETOF UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.id FROM ims_entries e
  WHERE e.account_id = ims_account_id() AND e.status = 'pending' AND ims_can_approve_entry(e);
$$;

-- Choices for the purchase form. Whoever may log a purchase can pick a
-- supplier by name without being allowed to open the supplier list.
CREATE OR REPLACE FUNCTION public.ims_purchase_options()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account UUID := ims_account_id();
BEGIN
  IF NOT (ims_can('purchases.log') OR ims_can('purchases.correct')) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'to_location', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY lower(name)), '[]')
                    FROM ims_locations WHERE is_active AND id IN (SELECT ims_visible_locations())),
    'grade', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY lower(name)), '[]')
              FROM ims_grades WHERE is_active AND account_id = v_account),
    'supplier', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY lower(name)), '[]')
                 FROM ims_suppliers WHERE is_active AND account_id = v_account)
  );
END;
$$;

-- ------------------------------------------------------------
-- 5. Files: <company>/<entry>/<name> in a private bucket
-- ------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('ims-files', 'ims-files', FALSE, 8388608,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE
SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.ims_can_upload_to(p_path TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_path ~ '^[0-9a-f-]{36}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-z.-]+$'
    THEN split_part(p_path, '/', 1) = ims_account_id()::TEXT
         AND ims_can_edit_entry(split_part(p_path, '/', 2)::UUID)
    ELSE FALSE
  END;
$$;

DROP POLICY IF EXISTS ims_files_upload ON storage.objects;
CREATE POLICY ims_files_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'ims-files' AND public.ims_can_upload_to(name));
-- Open a file only when its row in ims_entry_files is visible, prices included.
DROP POLICY IF EXISTS ims_files_read ON storage.objects;
CREATE POLICY ims_files_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'ims-files'
         AND EXISTS (SELECT 1 FROM public.ims_entry_files f WHERE f.path = storage.objects.name));

-- ------------------------------------------------------------
-- Function access: nothing is callable unless listed here.
-- ------------------------------------------------------------
REVOKE ALL ON FUNCTION
  public.ims_keep_movements(), public.ims_check_stock(), public.ims_staff_id(), public.ims_visible_locations(),
  public.ims_can_see_entry(UUID, TEXT, TEXT, TIMESTAMPTZ, UUID, UUID), public.ims_can_approve_entry(ims_entries),
  public.ims_can_edit_entry(UUID), public.ims_expire_drafts(UUID), public.ims_next_ref(UUID, TEXT),
  public.ims_lock_entry(UUID), public.ims_clean_details(UUID, TEXT, JSONB),
  public.ims_save_purchase(UUID, JSONB, JSONB),
  public.ims_add_entry_file(UUID, TEXT, TEXT, TEXT, TEXT, TEXT), public.ims_remove_entry_file(UUID),
  public.ims_missing_fields(ims_entries), public.ims_post_entry(UUID), public.ims_submit_entry(UUID),
  public.ims_decide_entry(UUID, INTEGER, BOOLEAN, TEXT), public.ims_withdraw_entry(UUID),
  public.ims_cancel_entry(UUID), public.ims_start_correction(UUID, BOOLEAN, TEXT),
  public.ims_submit_adjustment(UUID, UUID, NUMERIC, TEXT), public.ims_entry_warnings(ims_entries),
  public.ims_entry_state(UUID), public.ims_waiting_for_me(), public.ims_purchase_options(),
  public.ims_can_upload_to(TEXT)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.ims_staff_id(), public.ims_visible_locations(),
  public.ims_can_see_entry(UUID, TEXT, TEXT, TIMESTAMPTZ, UUID, UUID),
  public.ims_save_purchase(UUID, JSONB, JSONB),
  public.ims_add_entry_file(UUID, TEXT, TEXT, TEXT, TEXT, TEXT), public.ims_remove_entry_file(UUID),
  public.ims_submit_entry(UUID), public.ims_decide_entry(UUID, INTEGER, BOOLEAN, TEXT),
  public.ims_withdraw_entry(UUID), public.ims_cancel_entry(UUID),
  public.ims_start_correction(UUID, BOOLEAN, TEXT), public.ims_submit_adjustment(UUID, UUID, NUMERIC, TEXT),
  public.ims_entry_state(UUID), public.ims_waiting_for_me(), public.ims_purchase_options(),
  public.ims_can_upload_to(TEXT)
TO authenticated, service_role;

-- ------------------------------------------------------------
-- Accepting an invitation deletes the caller's previous, empty company.
-- Same as 071, with entries added to the "is it empty" check.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ims_entries WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ims_locations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ims_grades WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ims_clients WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ims_suppliers WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ims_staff WHERE account_id = v_old_account_id AND user_id IS DISTINCT FROM v_caller_id
    UNION ALL SELECT 1 FROM ims_entry_fields WHERE account_id = v_old_account_id AND NOT is_system
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

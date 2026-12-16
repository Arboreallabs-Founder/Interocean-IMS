-- ============================================================
-- 071 — Coal IMS foundation (PRD phase 1)
--
--   1. Staff, permission switches and location limits
--   2. Locations, coal grades, clients, suppliers
--   3. Entry fields, approval counts and limits
--   4. Audit history
--   5. Invite-only sign-up
--   6. Chats limited to people with `chats.view_all`, and the old CRM
--      tables limited to admins
--
-- Admins are the existing account owner/admin roles and hold every
-- permission. Everybody else has only what is switched on for them.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Staff and permissions
-- ------------------------------------------------------------

-- Keep in step with src/lib/ims/permissions.ts (a test compares them).
CREATE OR REPLACE FUNCTION public.ims_permission_keys()
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT ARRAY[
    'purchases.view', 'purchases.log', 'purchases.approve', 'purchases.correct',
    'orders.view', 'orders.log', 'orders.approve', 'orders.correct',
    'dispatch.view', 'dispatch.log', 'dispatch.approve', 'dispatch.correct',
    'receipts.view', 'receipts.log', 'receipts.approve', 'receipts.correct',
    'deliveries.view', 'deliveries.log', 'deliveries.approve', 'deliveries.correct',
    'stock.view', 'stock.adjust', 'stock.oversell',
    'prices.purchase', 'prices.sale',
    'money.view', 'money.record_payment', 'money.override_credit',
    'parties.view', 'parties.edit',
    'reports.view', 'reports.export',
    'chats.view_all'
  ]::TEXT[];
$$;

CREATE TABLE IF NOT EXISTS ims_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  kind TEXT NOT NULL CHECK (kind IN ('port', 'warehouse')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, account_id)
);

-- A person who logs or approves entries. `user_id` is null for staff who
-- only use WhatsApp; `phone` is null for staff who only use the platform.
CREATE TABLE IF NOT EXISTS ims_staff (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 200),
  -- Digits only with country code, the form WhatsApp sends ("919812345678").
  phone TEXT CHECK (phone ~ '^[1-9][0-9]{7,14}$'),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  all_locations BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, account_id),
  UNIQUE (account_id, user_id),
  CONSTRAINT ims_staff_reachable
    CHECK (NOT is_active OR user_id IS NOT NULL OR phone IS NOT NULL)
);
-- One active person per number: the number is how a WhatsApp sender is
-- identified. A former employee's number can be reassigned.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ims_staff_active_phone
  ON ims_staff (account_id, phone) WHERE is_active AND phone IS NOT NULL;

CREATE TABLE IF NOT EXISTS ims_staff_permissions (
  staff_id UUID NOT NULL,
  account_id UUID NOT NULL,
  permission TEXT NOT NULL CHECK (permission = ANY (public.ims_permission_keys())),
  PRIMARY KEY (staff_id, permission),
  FOREIGN KEY (staff_id, account_id) REFERENCES ims_staff (id, account_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ims_staff_locations (
  staff_id UUID NOT NULL,
  location_id UUID NOT NULL,
  account_id UUID NOT NULL,
  PRIMARY KEY (staff_id, location_id),
  FOREIGN KEY (staff_id, account_id) REFERENCES ims_staff (id, account_id) ON DELETE CASCADE,
  FOREIGN KEY (location_id, account_id) REFERENCES ims_locations (id, account_id) ON DELETE CASCADE
);

-- ------------------------------------------------------------
-- Permission checks. SECURITY DEFINER so policies on ims_staff can use
-- them without recursing into their own RLS.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ims_account_id()
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT account_id FROM profiles WHERE user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.ims_is_admin()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE user_id = auth.uid() AND account_role IN ('owner', 'admin')
  );
$$;

-- True for a signed-in person who has not been deactivated.
CREATE OR REPLACE FUNCTION public.ims_is_active_staff()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM profiles p
    JOIN ims_staff s ON s.user_id = p.user_id AND s.account_id = p.account_id
    WHERE p.user_id = auth.uid() AND s.is_active
  );
$$;

CREATE OR REPLACE FUNCTION public.ims_can(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.ims_is_admin() OR EXISTS (
    SELECT 1
    FROM profiles p
    JOIN ims_staff s ON s.user_id = p.user_id AND s.account_id = p.account_id
    JOIN ims_staff_permissions sp ON sp.staff_id = s.id
    WHERE p.user_id = auth.uid()
      AND s.is_active
      AND sp.permission = p_permission
  );
$$;

-- ------------------------------------------------------------
-- 2. Clients, suppliers and grades
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ims_grades (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  notes TEXT CHECK (length(notes) <= 1000),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, account_id)
);

CREATE TABLE IF NOT EXISTS ims_clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  phone TEXT CHECK (length(phone) <= 30),
  address TEXT CHECK (length(address) <= 1000),
  gstin TEXT CHECK (gstin ~ '^[0-9A-Z]{15}$'),
  notes TEXT CHECK (length(notes) <= 1000),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, account_id)
);

CREATE TABLE IF NOT EXISTS ims_suppliers (LIKE ims_clients INCLUDING DEFAULTS INCLUDING CONSTRAINTS);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'public.ims_suppliers'::regclass AND contype = 'p'
  ) THEN
    ALTER TABLE ims_suppliers
      ADD PRIMARY KEY (id),
      ADD UNIQUE (id, account_id),
      ADD FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ims_locations_name ON ims_locations (account_id, lower(btrim(name)));
CREATE UNIQUE INDEX IF NOT EXISTS idx_ims_grades_name ON ims_grades (account_id, lower(btrim(name)));
CREATE UNIQUE INDEX IF NOT EXISTS idx_ims_clients_name ON ims_clients (account_id, lower(btrim(name)));
CREATE UNIQUE INDEX IF NOT EXISTS idx_ims_suppliers_name ON ims_suppliers (account_id, lower(btrim(name)));

-- ------------------------------------------------------------
-- 3. Fields, approvals and limits
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ims_entry_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  process TEXT NOT NULL CHECK (process IN ('purchase', 'order', 'dispatch', 'receipt', 'delivery')),
  key TEXT NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,60}$'),
  label TEXT NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 100),
  field_type TEXT NOT NULL
    CHECK (field_type IN ('text', 'number', 'weight', 'money', 'date', 'choice', 'photo', 'reference')),
  requirement TEXT NOT NULL DEFAULT 'optional' CHECK (requirement IN ('required', 'optional', 'off')),
  -- Helps the AI find the value, e.g. "printed top right, starts with KPT".
  ai_hint TEXT CHECK (length(ai_hint) <= 500),
  choices TEXT[] NOT NULL DEFAULT '{}',
  -- Dispatch needs a warehouse or a client depending on where the truck goes.
  applies_when TEXT NOT NULL DEFAULT 'always'
    CHECK (applies_when IN ('always', 'to_warehouse', 'to_client')),
  -- Which price permission is needed to see this value.
  price_kind TEXT CHECK (price_kind IN ('purchase', 'sale')),
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  -- Locked fields drive stock and are always required.
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  position INTEGER NOT NULL DEFAULT 1000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, process, key),
  CHECK (field_type <> 'money' OR price_kind IS NOT NULL),
  CHECK (field_type <> 'choice' OR cardinality(choices) >= 1),
  CHECK (NOT is_locked OR requirement = 'required')
);

CREATE TABLE IF NOT EXISTS ims_process_settings (
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  process TEXT NOT NULL CHECK (process IN ('purchase', 'order', 'dispatch', 'receipt', 'delivery')),
  required_approvals INTEGER NOT NULL CHECK (required_approvals BETWEEN 0 AND 10),
  PRIMARY KEY (account_id, process)
);

CREATE TABLE IF NOT EXISTS ims_settings (
  account_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  weight_tolerance_pct NUMERIC(5, 2) NOT NULL DEFAULT 1 CHECK (weight_tolerance_pct BETWEEN 0 AND 100),
  approval_reminder_hours INTEGER NOT NULL DEFAULT 4 CHECK (approval_reminder_hours BETWEEN 1 AND 168),
  draft_days INTEGER NOT NULL DEFAULT 7 CHECK (draft_days BETWEEN 1 AND 90)
);

-- The permission that lets someone approve a process.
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
  END;
$$;

CREATE OR REPLACE FUNCTION public.ims_count_approvers(p_account_id UUID, p_process TEXT)
RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT count(*)::INTEGER
  FROM ims_staff s
  LEFT JOIN profiles p ON p.user_id = s.user_id AND p.account_id = s.account_id
  WHERE s.account_id = p_account_id
    AND s.is_active
    AND (
      p.account_role IN ('owner', 'admin')
      OR EXISTS (
        SELECT 1 FROM ims_staff_permissions sp
        WHERE sp.staff_id = s.id
          AND sp.permission = ims_approve_permission(p_process)
      )
    );
$$;

-- Approver counts for the caller's own company, for the settings screen.
CREATE OR REPLACE FUNCTION public.ims_approver_counts()
RETURNS TABLE (process TEXT, approvers INTEGER)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ps.process, ims_count_approvers(ps.account_id, ps.process)
  FROM ims_process_settings ps
  WHERE ps.account_id = ims_account_id() AND ims_is_admin();
$$;

CREATE OR REPLACE FUNCTION public.ims_check_required_approvals()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.required_approvals > OLD.required_approvals
     AND NEW.required_approvals > ims_count_approvers(NEW.account_id, NEW.process) THEN
    RAISE EXCEPTION 'ims_not_enough_approvers:%', NEW.process USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS ims_check_required_approvals ON ims_process_settings;
CREATE TRIGGER ims_check_required_approvals
  BEFORE UPDATE ON ims_process_settings
  FOR EACH ROW EXECUTE FUNCTION public.ims_check_required_approvals();

-- What makes a field what it is cannot change once it exists, whoever asks.
CREATE OR REPLACE FUNCTION public.ims_guard_entry_field()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF current_user = 'authenticated'
       AND (NEW.is_system OR NEW.is_locked OR NEW.field_type = 'reference') THEN
      RAISE EXCEPTION 'only custom fields can be added' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.account_id, NEW.process, NEW.key, NEW.field_type, NEW.applies_when, NEW.is_system, NEW.is_locked)
     IS DISTINCT FROM
     (OLD.account_id, OLD.process, OLD.key, OLD.field_type, OLD.applies_when, OLD.is_system, OLD.is_locked)
     OR NEW.price_kind IS DISTINCT FROM OLD.price_kind THEN
    RAISE EXCEPTION 'this part of a field cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS ims_guard_entry_field ON ims_entry_fields;
CREATE TRIGGER ims_guard_entry_field
  BEFORE INSERT OR UPDATE ON ims_entry_fields
  FOR EACH ROW EXECUTE FUNCTION public.ims_guard_entry_field();

-- ------------------------------------------------------------
-- 4. Audit history
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ims_audit_log (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  -- Null when the system made the change. No FK: history outlives logins.
  actor_user_id UUID,
  action TEXT NOT NULL CHECK (action IN ('insert', 'update', 'delete')),
  entity TEXT NOT NULL,
  before JSONB,
  after JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ims_audit_account ON ims_audit_log (account_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.ims_audit()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before JSONB := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_after JSONB := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  v_account UUID := (COALESCE(v_after, v_before)->>'account_id')::UUID;
BEGIN
  IF v_before IS NOT DISTINCT FROM v_after
     OR current_setting('ims.seeding', TRUE) = 'on'
     -- The whole company is being deleted; there is nothing to attach to.
     OR NOT EXISTS (SELECT 1 FROM accounts WHERE id = v_account) THEN
    RETURN NULL;
  END IF;
  INSERT INTO ims_audit_log (account_id, actor_user_id, action, entity, before, after)
  VALUES (v_account, auth.uid(), lower(TG_OP), TG_TABLE_NAME, v_before, v_after);
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ims_locations', 'ims_staff', 'ims_staff_permissions', 'ims_staff_locations', 'ims_grades',
    'ims_clients', 'ims_suppliers', 'ims_entry_fields', 'ims_process_settings', 'ims_settings'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS ims_audit ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER ims_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I
       FOR EACH ROW EXECUTE FUNCTION public.ims_audit()', t);
  END LOOP;
END;
$$;

-- ------------------------------------------------------------
-- Defaults for a company (PRD section 10)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ims_seed_account(p_account_id UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM set_config('ims.seeding', 'on', TRUE);

  INSERT INTO ims_settings (account_id) VALUES (p_account_id) ON CONFLICT DO NOTHING;

  INSERT INTO ims_process_settings (account_id, process, required_approvals)
  VALUES (p_account_id, 'purchase', 1), (p_account_id, 'order', 1), (p_account_id, 'dispatch', 0),
         (p_account_id, 'receipt', 0), (p_account_id, 'delivery', 1)
  ON CONFLICT DO NOTHING;

  -- requirement: 'locked' means always required because stock depends on it.
  INSERT INTO ims_entry_fields
    (account_id, process, key, label, field_type, requirement, is_locked, is_system,
     applies_when, price_kind, choices, position)
  SELECT p_account_id, f.process, f.key, f.label, f.field_type,
         CASE f.req WHEN 'locked' THEN 'required' ELSE f.req END,
         f.req = 'locked', TRUE, f.applies_when, f.price_kind, f.choices,
         (row_number() OVER (PARTITION BY f.process ORDER BY f.ord))::INTEGER * 10
  FROM (VALUES
    (1,  'purchase', 'to_location', 'Location', 'reference', 'locked', 'always', NULL, '{}'::TEXT[]),
    (2,  'purchase', 'grade', 'Coal grade', 'reference', 'locked', 'always', NULL, '{}'),
    (3,  'purchase', 'weight', 'Weight', 'weight', 'locked', 'always', NULL, '{}'),
    (4,  'purchase', 'boat_name', 'Boat name or number', 'text', 'required', 'always', NULL, '{}'),
    (5,  'purchase', 'boat_owner', 'Boat company or owner', 'text', 'required', 'always', NULL, '{}'),
    (6,  'purchase', 'supplier', 'Supplier', 'reference', 'optional', 'always', NULL, '{}'),
    (7,  'purchase', 'challan_no', 'Challan number', 'text', 'required', 'always', NULL, '{}'),
    (8,  'purchase', 'purchase_price', 'Purchase price', 'money', 'required', 'always', 'purchase', '{}'),
    (9,  'purchase', 'gross_weight', 'Gross weight', 'weight', 'optional', 'always', NULL, '{}'),
    (10, 'purchase', 'tare_weight', 'Tare weight', 'weight', 'optional', 'always', NULL, '{}'),
    (11, 'purchase', 'weighbridge_slip', 'Weighbridge slip photo', 'photo', 'optional', 'always', NULL, '{}'),
    (12, 'purchase', 'origin', 'Origin', 'text', 'optional', 'always', NULL, '{}'),
    (13, 'purchase', 'gcv', 'GCV', 'number', 'optional', 'always', NULL, '{}'),
    (14, 'purchase', 'moisture', 'Moisture %', 'number', 'optional', 'always', NULL, '{}'),
    (15, 'purchase', 'entry_date', 'Date and time', 'date', 'required', 'always', NULL, '{}'),
    (16, 'purchase', 'notes', 'Notes', 'text', 'optional', 'always', NULL, '{}'),

    (1,  'order', 'client', 'Client', 'reference', 'locked', 'always', NULL, '{}'),
    (2,  'order', 'from_location', 'Supply from', 'reference', 'locked', 'always', NULL, '{}'),
    (3,  'order', 'grade', 'Coal grade', 'reference', 'locked', 'always', NULL, '{}'),
    (4,  'order', 'weight', 'Weight', 'weight', 'locked', 'always', NULL, '{}'),
    (5,  'order', 'route', 'Route', 'choice', 'required', 'always', NULL,
         ARRAY['Port to client', 'Port to warehouse to client']),
    (6,  'order', 'sale_price', 'Sale price', 'money', 'required', 'always', 'sale', '{}'),
    (7,  'order', 'challan_no', 'Challan number', 'text', 'optional', 'always', NULL, '{}'),
    (8,  'order', 'truck_no', 'Truck number', 'text', 'optional', 'always', NULL, '{}'),
    (9,  'order', 'origin', 'Origin', 'text', 'optional', 'always', NULL, '{}'),
    (10, 'order', 'gcv', 'GCV', 'number', 'optional', 'always', NULL, '{}'),
    (11, 'order', 'moisture', 'Moisture %', 'number', 'optional', 'always', NULL, '{}'),
    (12, 'order', 'expected_date', 'Expected delivery date', 'date', 'optional', 'always', NULL, '{}'),
    (13, 'order', 'entry_date', 'Date and time', 'date', 'required', 'always', NULL, '{}'),
    (14, 'order', 'notes', 'Notes', 'text', 'optional', 'always', NULL, '{}'),

    (1,  'dispatch', 'from_location', 'From', 'reference', 'locked', 'always', NULL, '{}'),
    (2,  'dispatch', 'to_location', 'To warehouse', 'reference', 'locked', 'to_warehouse', NULL, '{}'),
    (3,  'dispatch', 'client', 'Client', 'reference', 'locked', 'to_client', NULL, '{}'),
    (4,  'dispatch', 'order', 'Order', 'reference', 'optional', 'always', NULL, '{}'),
    (5,  'dispatch', 'grade', 'Coal grade', 'reference', 'locked', 'always', NULL, '{}'),
    (6,  'dispatch', 'weight', 'Weight', 'weight', 'locked', 'always', NULL, '{}'),
    (7,  'dispatch', 'truck_no', 'Truck number', 'text', 'required', 'always', NULL, '{}'),
    (8,  'dispatch', 'challan_no', 'Challan number', 'text', 'required', 'always', NULL, '{}'),
    (9,  'dispatch', 'driver', 'Driver name and phone', 'text', 'optional', 'always', NULL, '{}'),
    (10, 'dispatch', 'gross_weight', 'Gross weight', 'weight', 'optional', 'always', NULL, '{}'),
    (11, 'dispatch', 'tare_weight', 'Tare weight', 'weight', 'optional', 'always', NULL, '{}'),
    (12, 'dispatch', 'weighbridge_slip', 'Weighbridge slip photo', 'photo', 'required', 'always', NULL, '{}'),
    (13, 'dispatch', 'entry_date', 'Date and time', 'date', 'required', 'always', NULL, '{}'),
    (14, 'dispatch', 'notes', 'Notes', 'text', 'optional', 'always', NULL, '{}'),

    (1,  'receipt', 'trip', 'Truck trip', 'reference', 'locked', 'always', NULL, '{}'),
    (2,  'receipt', 'to_location', 'Warehouse', 'reference', 'locked', 'always', NULL, '{}'),
    (3,  'receipt', 'grade', 'Coal grade', 'reference', 'locked', 'always', NULL, '{}'),
    (4,  'receipt', 'weight', 'Weight received', 'weight', 'locked', 'always', NULL, '{}'),
    (5,  'receipt', 'truck_no', 'Truck number', 'text', 'required', 'always', NULL, '{}'),
    (6,  'receipt', 'challan_no', 'Challan number', 'text', 'required', 'always', NULL, '{}'),
    (7,  'receipt', 'driver', 'Driver name and phone', 'text', 'optional', 'always', NULL, '{}'),
    (8,  'receipt', 'gross_weight', 'Gross weight', 'weight', 'optional', 'always', NULL, '{}'),
    (9,  'receipt', 'tare_weight', 'Tare weight', 'weight', 'optional', 'always', NULL, '{}'),
    (10, 'receipt', 'weighbridge_slip', 'Weighbridge slip photo', 'photo', 'required', 'always', NULL, '{}'),
    (11, 'receipt', 'entry_date', 'Date and time', 'date', 'required', 'always', NULL, '{}'),
    (12, 'receipt', 'notes', 'Notes', 'text', 'optional', 'always', NULL, '{}'),

    (1,  'delivery', 'trip', 'Truck trip', 'reference', 'locked', 'always', NULL, '{}'),
    (2,  'delivery', 'client', 'Client', 'reference', 'locked', 'always', NULL, '{}'),
    (3,  'delivery', 'grade', 'Coal grade', 'reference', 'locked', 'always', NULL, '{}'),
    (4,  'delivery', 'weight', 'Weight received', 'weight', 'locked', 'always', NULL, '{}'),
    (5,  'delivery', 'truck_no', 'Truck number', 'text', 'required', 'always', NULL, '{}'),
    (6,  'delivery', 'challan_no', 'Challan number', 'text', 'required', 'always', NULL, '{}'),
    (7,  'delivery', 'driver', 'Driver name and phone', 'text', 'optional', 'always', NULL, '{}'),
    (8,  'delivery', 'gross_weight', 'Gross weight', 'weight', 'optional', 'always', NULL, '{}'),
    (9,  'delivery', 'tare_weight', 'Tare weight', 'weight', 'optional', 'always', NULL, '{}'),
    (10, 'delivery', 'weighbridge_slip', 'Weighbridge slip photo', 'photo', 'required', 'always', NULL, '{}'),
    (11, 'delivery', 'delivery_proof', 'Delivery confirmation photo', 'photo', 'required', 'always', NULL, '{}'),
    (12, 'delivery', 'entry_date', 'Date and time', 'date', 'required', 'always', NULL, '{}'),
    (13, 'delivery', 'notes', 'Notes', 'text', 'optional', 'always', NULL, '{}')
  ) AS f(ord, process, key, label, field_type, req, applies_when, price_kind, choices)
  ON CONFLICT (account_id, process, key) DO NOTHING;

  PERFORM set_config('ims.seeding', 'off', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.ims_on_account_created()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM ims_seed_account(NEW.id);
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS ims_on_account_created ON accounts;
CREATE TRIGGER ims_on_account_created
  AFTER INSERT ON accounts
  FOR EACH ROW EXECUTE FUNCTION public.ims_on_account_created();

-- ------------------------------------------------------------
-- Keeping staff in step with logins
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ims_sync_staff_from_profile()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.account_id IS DISTINCT FROM NEW.account_id THEN
    UPDATE ims_staff SET user_id = NULL
    WHERE user_id = NEW.user_id AND account_id = OLD.account_id;
  END IF;

  IF NEW.account_id IS NOT NULL THEN
    INSERT INTO ims_staff (account_id, user_id, full_name)
    VALUES (NEW.account_id, NEW.user_id,
            COALESCE(NULLIF(btrim(NEW.full_name), ''), NULLIF(btrim(NEW.email), ''), 'User'))
    ON CONFLICT (account_id, user_id) DO NOTHING;

    -- An admin holds every permission, so cannot also be deactivated.
    IF NEW.account_role IN ('owner', 'admin') THEN
      UPDATE ims_staff SET is_active = TRUE
      WHERE user_id = NEW.user_id AND account_id = NEW.account_id AND NOT is_active;
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS ims_sync_staff_from_profile ON profiles;
CREATE TRIGGER ims_sync_staff_from_profile
  AFTER INSERT OR UPDATE OF account_id, account_role ON profiles
  FOR EACH ROW EXECUTE FUNCTION public.ims_sync_staff_from_profile();

CREATE OR REPLACE FUNCTION public.ims_guard_staff()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF current_user = 'authenticated' AND NEW.user_id IS NOT NULL THEN
      RAISE EXCEPTION 'logins are linked by invitation' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF current_user = 'authenticated'
     AND (NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.account_id <> OLD.account_id) THEN
    RAISE EXCEPTION 'logins are linked by invitation' USING ERRCODE = '42501';
  END IF;

  -- Losing the login (removed from the team, or deleted) ends access on
  -- WhatsApp too. An admin can reactivate someone who keeps their number.
  IF OLD.user_id IS NOT NULL AND NEW.user_id IS NULL THEN
    NEW.is_active := FALSE;
  END IF;

  IF OLD.is_active AND NOT NEW.is_active AND NEW.user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM profiles
    WHERE user_id = NEW.user_id AND account_id = NEW.account_id
      AND account_role IN ('owner', 'admin')
  ) THEN
    RAISE EXCEPTION 'ims_admin_cannot_be_deactivated' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS ims_guard_staff ON ims_staff;
CREATE TRIGGER ims_guard_staff
  BEFORE INSERT OR UPDATE ON ims_staff
  FOR EACH ROW EXECUTE FUNCTION public.ims_guard_staff();

-- Create or update a person with their switches and locations in one go.
-- SECURITY INVOKER: the admin-only policies below do the access check.
CREATE OR REPLACE FUNCTION public.ims_save_staff(
  p_staff_id UUID,
  p_full_name TEXT,
  p_phone TEXT,
  p_is_active BOOLEAN,
  p_is_admin BOOLEAN,
  p_all_locations BOOLEAN,
  p_location_ids UUID[],
  p_permissions TEXT[]
) RETURNS UUID
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_account UUID := ims_account_id();
  v_id UUID := p_staff_id;
  v_user UUID;
  v_role account_role_enum;
BEGIN
  IF NOT ims_is_admin() THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = '42501';
  END IF;

  IF v_id IS NULL THEN
    IF p_is_admin THEN
      RAISE EXCEPTION 'ims_admin_needs_login' USING ERRCODE = '23514';
    END IF;
    INSERT INTO ims_staff (account_id, full_name, phone, is_active, all_locations)
    VALUES (v_account, btrim(p_full_name), p_phone, p_is_active, p_all_locations)
    RETURNING id INTO v_id;
  ELSE
    SELECT s.user_id, p.account_role INTO v_user, v_role
    FROM ims_staff s LEFT JOIN profiles p ON p.user_id = s.user_id AND p.account_id = s.account_id
    WHERE s.id = v_id AND s.account_id = v_account
    FOR UPDATE OF s;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'staff not found' USING ERRCODE = 'P0002';
    END IF;

    IF p_is_admin AND v_user IS NULL THEN
      RAISE EXCEPTION 'ims_admin_needs_login' USING ERRCODE = '23514';
    END IF;
    -- The owner's role only changes by transferring ownership.
    IF v_role = 'owner' AND NOT p_is_admin THEN
      RAISE EXCEPTION 'ims_owner_stays_admin' USING ERRCODE = '23514';
    ELSIF v_role <> 'owner' AND p_is_admin <> (v_role = 'admin') THEN
      PERFORM set_member_role(
        v_user, (CASE WHEN p_is_admin THEN 'admin' ELSE 'viewer' END)::account_role_enum);
    END IF;

    UPDATE ims_staff
    SET full_name = btrim(p_full_name), phone = p_phone,
        is_active = p_is_active, all_locations = p_all_locations
    WHERE id = v_id;
  END IF;

  DELETE FROM ims_staff_permissions
  WHERE staff_id = v_id AND NOT (permission = ANY (p_permissions));
  INSERT INTO ims_staff_permissions (staff_id, account_id, permission)
  SELECT v_id, v_account, x FROM unnest(p_permissions) AS x
  ON CONFLICT DO NOTHING;

  DELETE FROM ims_staff_locations
  WHERE staff_id = v_id AND (p_all_locations OR NOT (location_id = ANY (p_location_ids)));
  IF NOT p_all_locations THEN
    INSERT INTO ims_staff_locations (staff_id, location_id, account_id)
    SELECT v_id, x, v_account FROM unnest(p_location_ids) AS x
    ON CONFLICT DO NOTHING;
  END IF;

  RETURN v_id;
END;
$$;

-- All settings on the screen are saved together or not at all.
CREATE OR REPLACE FUNCTION public.ims_save_settings(p_limits JSONB, p_approvals JSONB)
RETURNS VOID
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NOT ims_is_admin() THEN
    RAISE EXCEPTION 'admin only' USING ERRCODE = '42501';
  END IF;
  UPDATE ims_settings SET
    weight_tolerance_pct = COALESCE((p_limits->>'weight_tolerance_pct')::NUMERIC, weight_tolerance_pct),
    approval_reminder_hours = COALESCE((p_limits->>'approval_reminder_hours')::INTEGER, approval_reminder_hours),
    draft_days = COALESCE((p_limits->>'draft_days')::INTEGER, draft_days)
  WHERE account_id = ims_account_id();
  UPDATE ims_process_settings ps SET required_approvals = a.value::INTEGER
  FROM jsonb_each_text(p_approvals) AS a
  WHERE ps.account_id = ims_account_id() AND ps.process = a.key;
END;
$$;

-- Everything the app needs to know about the caller, in one call.
CREATE OR REPLACE FUNCTION public.ims_my_access()
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'staff_id', s.id,
    'full_name', s.full_name,
    'is_active', s.is_active,
    'is_admin', p.account_role IN ('owner', 'admin'),
    'permissions', CASE
      WHEN p.account_role IN ('owner', 'admin') THEN to_jsonb(ims_permission_keys())
      WHEN NOT s.is_active THEN '[]'::JSONB
      ELSE COALESCE((SELECT jsonb_agg(sp.permission ORDER BY sp.permission)
                     FROM ims_staff_permissions sp WHERE sp.staff_id = s.id), '[]'::JSONB)
    END,
    'all_locations', s.all_locations OR p.account_role IN ('owner', 'admin'),
    'location_ids', COALESCE((SELECT jsonb_agg(sl.location_id)
                              FROM ims_staff_locations sl WHERE sl.staff_id = s.id), '[]'::JSONB)
  )
  FROM profiles p
  JOIN ims_staff s ON s.user_id = p.user_id AND s.account_id = p.account_id
  WHERE p.user_id = auth.uid();
$$;

-- ------------------------------------------------------------
-- 5. Invite-only sign-up
-- ------------------------------------------------------------

-- Server-only. `open_signup` exists for tests that need two companies.
CREATE TABLE IF NOT EXISTS ims_installation (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  open_signup BOOLEAN NOT NULL DEFAULT FALSE
);
INSERT INTO ims_installation (id) VALUES (TRUE) ON CONFLICT DO NOTHING;
ALTER TABLE ims_installation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ims_installation FROM anon, authenticated;

-- An invitation can be for someone already on the staff list.
ALTER TABLE account_invitations
  ADD COLUMN IF NOT EXISTS staff_id UUID REFERENCES ims_staff(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.ims_signup_is_open()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM accounts)
      OR EXISTS (SELECT 1 FROM ims_installation WHERE open_signup);
$$;

-- Unlike the version in 017 this does not swallow errors: a login without
-- a company is useless, so a failure must stop the sign-up.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name TEXT := COALESCE(NEW.raw_user_meta_data->>'full_name', '');
  v_token TEXT := NULLIF(NEW.raw_user_meta_data->>'invite_token', '');
  v_invite account_invitations%ROWTYPE;
  v_account_id UUID;
BEGIN
  IF v_token IS NOT NULL THEN
    SELECT * INTO v_invite
    FROM account_invitations
    WHERE token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex')
      AND accepted_at IS NULL AND expires_at > NOW()
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ims_invitation_invalid' USING ERRCODE = '42501';
    END IF;

    INSERT INTO profiles (user_id, full_name, email, account_id, account_role)
    VALUES (NEW.id, v_full_name, NEW.email, v_invite.account_id, v_invite.role);
    UPDATE account_invitations
    SET accepted_at = NOW(), accepted_by_user_id = NEW.id
    WHERE id = v_invite.id;
    RETURN NEW;
  END IF;

  -- Two first sign-ups at the same moment must not both become owners.
  PERFORM pg_advisory_xact_lock(hashtext('ims_first_signup'));
  IF NOT ims_signup_is_open() THEN
    RAISE EXCEPTION 'ims_signup_closed' USING ERRCODE = '42501';
  END IF;

  INSERT INTO accounts (name, owner_user_id, default_currency)
  VALUES (COALESCE(NULLIF(v_full_name, ''), NEW.email, 'My company'), NEW.id, 'INR')
  RETURNING id INTO v_account_id;
  INSERT INTO profiles (user_id, full_name, email, account_id, account_role)
  VALUES (NEW.id, v_full_name, NEW.email, v_account_id, 'owner');
  RETURN NEW;
END;
$$;

-- Attach the new login to the staff record the invitation was made for,
-- replacing the blank one created a moment earlier for the profile.
CREATE OR REPLACE FUNCTION public.ims_link_invited_staff()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.staff_id IS NOT NULL AND NEW.accepted_by_user_id IS NOT NULL
     AND OLD.accepted_by_user_id IS NULL
     AND EXISTS (
       SELECT 1 FROM ims_staff
       WHERE id = NEW.staff_id AND account_id = NEW.account_id AND user_id IS NULL AND is_active
     ) THEN
    DELETE FROM ims_staff
    WHERE account_id = NEW.account_id AND user_id = NEW.accepted_by_user_id;
    UPDATE ims_staff SET user_id = NEW.accepted_by_user_id WHERE id = NEW.staff_id;
  END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS ims_link_invited_staff ON account_invitations;
CREATE TRIGGER ims_link_invited_staff
  AFTER UPDATE ON account_invitations
  FOR EACH ROW EXECUTE FUNCTION public.ims_link_invited_staff();

-- Accepting an invitation deletes the caller's previous, empty company.
-- Same as 047, with the new tables added to the "is it empty" check.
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

-- ------------------------------------------------------------
-- Existing companies and logins
-- ------------------------------------------------------------
SELECT public.ims_seed_account(id) FROM accounts;

INSERT INTO ims_staff (account_id, user_id, full_name)
SELECT account_id, user_id,
       COALESCE(NULLIF(btrim(full_name), ''), NULLIF(btrim(email), ''), 'User')
FROM profiles WHERE account_id IS NOT NULL
ON CONFLICT (account_id, user_id) DO NOTHING;

-- ------------------------------------------------------------
-- Access rules for the new tables
-- ------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'ims_locations', 'ims_staff', 'ims_staff_permissions', 'ims_staff_locations', 'ims_grades',
    'ims_clients', 'ims_suppliers', 'ims_entry_fields', 'ims_process_settings', 'ims_settings',
    'ims_audit_log'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_write', t);
  END LOOP;

  -- Everyone active may read these to fill in an entry; admins change them.
  FOREACH t IN ARRAY ARRAY[
    'ims_locations', 'ims_grades', 'ims_entry_fields', 'ims_process_settings', 'ims_settings'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
       USING (account_id = (SELECT ims_account_id()) AND (SELECT ims_is_active_staff()))',
      t || '_read', t);
  END LOOP;

  -- Admin only.
  FOREACH t IN ARRAY ARRAY['ims_staff', 'ims_staff_permissions', 'ims_staff_locations', 'ims_audit_log'] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
       USING (account_id = (SELECT ims_account_id()) AND (SELECT ims_is_admin()))',
      t || '_read', t);
  END LOOP;

  FOREACH t IN ARRAY ARRAY['ims_clients', 'ims_suppliers'] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
       USING (account_id = (SELECT ims_account_id())
              AND ((SELECT ims_can(''parties.view'')) OR (SELECT ims_can(''parties.edit''))))',
      t || '_read', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated
       USING (account_id = (SELECT ims_account_id()) AND (SELECT ims_can(''parties.edit'')))
       WITH CHECK (account_id = (SELECT ims_account_id()) AND (SELECT ims_can(''parties.edit'')))',
      t || '_write', t);
  END LOOP;

  FOREACH t IN ARRAY ARRAY[
    'ims_locations', 'ims_grades', 'ims_staff', 'ims_staff_permissions', 'ims_staff_locations',
    'ims_process_settings', 'ims_settings', 'ims_entry_fields'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated
       USING (account_id = (SELECT ims_account_id()) AND (SELECT ims_is_admin()))
       WITH CHECK (account_id = (SELECT ims_account_id()) AND (SELECT ims_is_admin()))',
      t || '_write', t);
  END LOOP;
END;
$$;

-- Built-in fields can be turned off, never deleted.
DROP POLICY IF EXISTS ims_entry_fields_keep_system ON ims_entry_fields;
CREATE POLICY ims_entry_fields_keep_system ON ims_entry_fields
  AS RESTRICTIVE FOR DELETE TO authenticated USING (NOT is_system);

-- Records are deactivated rather than deleted, so history keeps its names.
GRANT SELECT, INSERT, UPDATE ON ims_locations, ims_grades, ims_clients, ims_suppliers, ims_staff TO authenticated;
GRANT SELECT, INSERT, DELETE ON ims_staff_permissions, ims_staff_locations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ims_entry_fields TO authenticated;
GRANT SELECT, UPDATE ON ims_process_settings, ims_settings TO authenticated;
GRANT SELECT ON ims_audit_log TO authenticated;

-- ------------------------------------------------------------
-- 6. Chats and the old CRM tables
--
-- The 017 policies let every member read every chat, and prices appear in
-- chats and photos. RESTRICTIVE policies are ANDed with those, so the
-- original rules stay untouched underneath.
-- ------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'contacts', 'contact_tags', 'contact_notes', 'contact_custom_values', 'custom_fields', 'tags',
    'conversations', 'messages', 'message_reactions', 'message_templates', 'quick_replies'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS ims_chat_permission ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY ims_chat_permission ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
       USING ((SELECT public.ims_can(''chats.view_all'')))
       WITH CHECK ((SELECT public.ims_can(''chats.view_all'')))', t);
  END LOOP;

  FOREACH t IN ARRAY ARRAY[
    'ai_configs', 'ai_knowledge_chunks', 'ai_knowledge_documents', 'ai_usage_log', 'api_keys',
    'automation_logs', 'automation_steps', 'automations', 'broadcast_recipients', 'broadcasts',
    'deals', 'flow_nodes', 'flow_run_events', 'flow_runs', 'flows', 'pipeline_stages', 'pipelines',
    'webhook_endpoints', 'whatsapp_config'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS ims_admin_only ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY ims_admin_only ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
       USING ((SELECT public.ims_is_admin())) WITH CHECK ((SELECT public.ims_is_admin()))', t);
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS ims_chat_media_permission ON storage.objects;
CREATE POLICY ims_chat_media_permission ON storage.objects
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (bucket_id <> 'chat-media' OR (SELECT public.ims_can('chats.view_all')))
  WITH CHECK (bucket_id <> 'chat-media' OR (SELECT public.ims_can('chats.view_all')));

-- Reads chats and deals with elevated rights, and its screen is gone.
REVOKE EXECUTE ON FUNCTION public.dashboard_overview(INTEGER, TEXT) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- Function access: nothing is callable unless listed here.
-- ------------------------------------------------------------
REVOKE ALL ON FUNCTION
  public.ims_account_id(), public.ims_is_admin(), public.ims_is_active_staff(), public.ims_can(TEXT),
  public.ims_count_approvers(UUID, TEXT), public.ims_approver_counts(), public.ims_seed_account(UUID),
  public.ims_my_access(), public.ims_signup_is_open(),
  public.ims_save_staff(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, UUID[], TEXT[]),
  public.ims_save_settings(JSONB, JSONB),
  public.ims_audit(), public.ims_on_account_created(), public.ims_sync_staff_from_profile(),
  public.ims_link_invited_staff(), public.ims_check_required_approvals(), public.handle_new_user()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.ims_account_id(), public.ims_is_admin(), public.ims_is_active_staff(), public.ims_can(TEXT),
  public.ims_approver_counts(), public.ims_my_access(),
  public.ims_save_staff(UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, UUID[], TEXT[]),
  public.ims_save_settings(JSONB, JSONB)
TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ims_signup_is_open() TO anon, authenticated, service_role;

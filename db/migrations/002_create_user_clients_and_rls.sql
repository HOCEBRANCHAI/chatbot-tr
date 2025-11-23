-- Migration 002: Create user_clients mapping table and RLS policies
-- Run this in Supabase SQL Editor after migration 001

-- ============================================================================
-- 1. Create user_clients table for explicit user-to-client mapping
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_clients (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,  -- Maps to auth.users.id (as text) or vat_trigger.user_id
    client_id TEXT NOT NULL,
    role TEXT DEFAULT 'user',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, client_id)
);

CREATE INDEX IF NOT EXISTS idx_user_clients_user_id ON public.user_clients(user_id);
CREATE INDEX IF NOT EXISTS idx_user_clients_client_id ON public.user_clients(client_id);

-- ============================================================================
-- 2. Helper function to check if user has access to a client
-- ============================================================================

CREATE OR REPLACE FUNCTION public.user_has_client_access(cid TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
    -- Check explicit mapping in user_clients
    SELECT EXISTS (
        SELECT 1
        FROM public.user_clients
        WHERE user_id = auth.uid()::TEXT
          AND client_id = cid
    )
    OR
    -- Check if user has vat_trigger entries with matching company_name (slugified)
    EXISTS (
        SELECT 1
        FROM public.vat_trigger
        WHERE user_id = auth.uid()::TEXT
          AND LOWER(REGEXP_REPLACE(company_name, '[^a-zA-Z0-9]', '', 'g')) = cid
    );
$$;

-- ============================================================================
-- 3. Enable Row Level Security on all tables
-- ============================================================================

ALTER TABLE public.vat_trigger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.register ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vat_failures ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 4. RLS Policies for vat_trigger
-- ============================================================================

-- Policy: Users can read their own vat_trigger rows
DROP POLICY IF EXISTS "Users can read own vat_trigger" ON public.vat_trigger;
CREATE POLICY "Users can read own vat_trigger"
    ON public.vat_trigger
    FOR SELECT
    USING (
        user_id = auth.uid()::TEXT
        OR EXISTS (
            SELECT 1 FROM public.user_clients
            WHERE user_id = auth.uid()::TEXT
              AND role = 'admin'
        )
    );

-- Policy: Users can insert their own vat_trigger rows
DROP POLICY IF EXISTS "Users can insert own vat_trigger" ON public.vat_trigger;
CREATE POLICY "Users can insert own vat_trigger"
    ON public.vat_trigger
    FOR INSERT
    WITH CHECK (user_id = auth.uid()::TEXT);

-- Policy: Users can update their own vat_trigger rows
DROP POLICY IF EXISTS "Users can update own vat_trigger" ON public.vat_trigger;
CREATE POLICY "Users can update own vat_trigger"
    ON public.vat_trigger
    FOR UPDATE
    USING (user_id = auth.uid()::TEXT)
    WITH CHECK (user_id = auth.uid()::TEXT);

-- ============================================================================
-- 5. RLS Policies for register
-- ============================================================================

-- Policy: Users can read register rows for their clients OR by user_id
DROP POLICY IF EXISTS "Users can read own client register" ON public.register;
CREATE POLICY "Users can read own client register"
    ON public.register
    FOR SELECT
    USING (
        -- Primary: Match by user_id if available
        (user_id IS NOT NULL AND user_id = auth.uid()::TEXT)
        OR
        -- Fallback: Match by client_id access
        (user_id IS NULL AND public.user_has_client_access(client_id))
    );

-- Policy: Users can insert register rows for their clients (via trigger)
DROP POLICY IF EXISTS "Users can insert own client register" ON public.register;
CREATE POLICY "Users can insert own client register"
    ON public.register
    FOR INSERT
    WITH CHECK (public.user_has_client_access(client_id));

-- Policy: Users can update register rows for their clients
DROP POLICY IF EXISTS "Users can update own client register" ON public.register;
CREATE POLICY "Users can update own client register"
    ON public.register
    FOR UPDATE
    USING (public.user_has_client_access(client_id))
    WITH CHECK (public.user_has_client_access(client_id));

-- ============================================================================
-- 6. RLS Policies for user_clients
-- ============================================================================

-- Policy: Users can read their own client mappings
DROP POLICY IF EXISTS "Users can read own user_clients" ON public.user_clients;
CREATE POLICY "Users can read own user_clients"
    ON public.user_clients
    FOR SELECT
    USING (user_id = auth.uid()::TEXT);

-- Policy: Admins can manage all user_clients (optional - comment out if not needed)
-- DROP POLICY IF EXISTS "Admins can manage all user_clients" ON public.user_clients;
-- CREATE POLICY "Admins can manage all user_clients"
--     ON public.user_clients
--     FOR ALL
--     USING (
--         EXISTS (
--             SELECT 1 FROM public.user_clients
--             WHERE user_id = auth.uid()::TEXT
--               AND role = 'admin'
--         )
--     );

-- ============================================================================
-- 7. RLS Policies for vat_failures
-- ============================================================================

-- Policy: Users can read their own vat_failures
DROP POLICY IF EXISTS "Users can read own vat_failures" ON public.vat_failures;
CREATE POLICY "Users can read own vat_failures"
    ON public.vat_failures
    FOR SELECT
    USING (user_id = auth.uid()::TEXT);

-- ============================================================================
-- 8. Grant necessary permissions
-- ============================================================================

-- Grant usage on schema
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO anon;

-- Grant table permissions
GRANT SELECT, INSERT, UPDATE ON public.vat_trigger TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.register TO authenticated;
GRANT SELECT ON public.user_clients TO authenticated;
GRANT SELECT ON public.vat_failures TO authenticated;

-- Grant sequence permissions
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;


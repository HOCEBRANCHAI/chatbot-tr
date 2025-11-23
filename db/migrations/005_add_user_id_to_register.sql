-- Migration 005: Add user_id to register table and fix client_id matching
-- This allows tracking which user owns which invoices

-- ============================================================================
-- 1. Add user_id column to register table
-- ============================================================================

-- Add user_id column if it doesn't exist
DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'register' 
        AND column_name = 'user_id'
    ) THEN
        ALTER TABLE public.register ADD COLUMN user_id TEXT;
        RAISE NOTICE 'Added user_id column to register';
    ELSE
        RAISE NOTICE 'user_id column already exists';
    END IF;
END $$;

-- ============================================================================
-- 2. Create index on user_id for performance
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_register_user_id ON public.register(user_id);

-- ============================================================================
-- 3. Update existing register rows with user_id from vat_trigger
-- ============================================================================

-- Backfill user_id for existing rows based on client_id matching
-- This matches register.client_id with vat_trigger company_name (slugified)

UPDATE public.register r
SET user_id = (
    SELECT DISTINCT vt.user_id
    FROM public.vat_trigger vt
    WHERE LOWER(REGEXP_REPLACE(vt.company_name, '[^a-zA-Z0-9]', '', 'g')) = r.client_id
    LIMIT 1
)
WHERE r.user_id IS NULL;

-- Also try matching via user_clients table
UPDATE public.register r
SET user_id = (
    SELECT uc.user_id
    FROM public.user_clients uc
    WHERE uc.client_id = r.client_id
    LIMIT 1
)
WHERE r.user_id IS NULL;

-- Show summary
SELECT 
    COUNT(*) as total_rows,
    COUNT(user_id) as rows_with_user_id,
    COUNT(*) FILTER (WHERE user_id IS NULL) as rows_without_user_id
FROM public.register;

-- ============================================================================
-- 4. Update trigger function to also store user_id
-- ============================================================================

-- The trigger function will be updated to include user_id when inserting
-- This is handled in the INSERT statement below


-- ============================================================================
-- BACKFILL user_id in register table
-- This will assign user_id to the 10 rows that currently have NULL user_id
-- ============================================================================

-- STEP 1: Check which client_ids need backfilling
-- Run this first to see what needs to be fixed
SELECT 
    client_id,
    COUNT(*) as rows_needing_backfill,
    MIN(invoice_number) as sample_invoice
FROM public.register
WHERE user_id IS NULL
GROUP BY client_id
ORDER BY rows_needing_backfill DESC;

-- ============================================================================
-- STEP 2: Backfill user_id from user_profiles table
-- This matches register.client_id with user_profiles.client_id
-- ============================================================================

UPDATE public.register r
SET user_id = (
    SELECT up.user_id
    FROM public.user_profiles up
    WHERE up.client_id = r.client_id
    LIMIT 1  -- If multiple users share same client_id, pick first one
)
WHERE r.user_id IS NULL
AND EXISTS (
    SELECT 1 
    FROM public.user_profiles up 
    WHERE up.client_id = r.client_id
);

-- ============================================================================
-- STEP 3: Verify the backfill worked
-- ============================================================================

SELECT 
    COUNT(*) as total_rows,
    COUNT(user_id) as rows_with_user_id,
    COUNT(*) FILTER (WHERE user_id IS NULL) as rows_without_user_id
FROM public.register;

-- If rows_without_user_id is still > 0, those client_ids don't have a mapping in user_profiles
-- You'll need to manually assign them or create user_profiles entries first


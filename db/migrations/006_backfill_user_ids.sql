-- Migration 006: Backfill missing user_ids in register table
-- Run this AFTER migration 005

-- ============================================================================
-- 1. See which client_ids need user_id mapping
-- ============================================================================

-- Check what client_ids exist without user_id
SELECT DISTINCT client_id, COUNT(*) as count
FROM public.register
WHERE user_id IS NULL
GROUP BY client_id;

-- ============================================================================
-- 2. Backfill user_id from vat_trigger (improved matching)
-- ============================================================================

-- Match by client_id (slugified company_name)
UPDATE public.register r
SET user_id = (
    SELECT DISTINCT vt.user_id
    FROM public.vat_trigger vt
    WHERE LOWER(REGEXP_REPLACE(vt.company_name, '[^a-zA-Z0-9]', '', 'g')) = r.client_id
    ORDER BY vt.created_at DESC  -- Get most recent user
    LIMIT 1
)
WHERE r.user_id IS NULL;

-- ============================================================================
-- 3. Also try matching via user_clients table
-- ============================================================================

UPDATE public.register r
SET user_id = (
    SELECT uc.user_id
    FROM public.user_clients uc
    WHERE uc.client_id = r.client_id
    LIMIT 1
)
WHERE r.user_id IS NULL;

-- ============================================================================
-- 4. For rows that still don't have user_id, you need to manually map them
-- ============================================================================

-- See which rows still need manual mapping
SELECT 
    client_id,
    COUNT(*) as count,
    MIN(invoice_number) as sample_invoice,
    MIN(created_at) as oldest_date
FROM public.register
WHERE user_id IS NULL
GROUP BY client_id;

-- Example manual update (replace with your actual values):
-- UPDATE public.register 
-- SET user_id = 'YOUR_USER_UUID_HERE'
-- WHERE client_id = 'dutchfoodsolutions' AND user_id IS NULL;

-- ============================================================================
-- 5. Final check
-- ============================================================================

SELECT 
    COUNT(*) as total_rows,
    COUNT(user_id) as rows_with_user_id,
    COUNT(*) FILTER (WHERE user_id IS NULL) as rows_without_user_id
FROM public.register;


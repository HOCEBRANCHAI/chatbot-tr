-- ============================================================================
-- DIAGNOSTIC: Check user isolation and data access
-- Run this in Supabase SQL Editor
-- ============================================================================

-- 1. Check which users have client_id set (CRITICAL for data access)
SELECT 
  u.email,
  up.user_id,
  up.client_id,
  CASE 
    WHEN up.client_id IS NULL THEN '❌ NO CLIENT_ID - User cannot access data!'
    ELSE '✅ Has client_id'
  END as status,
  COUNT(r.id) as invoice_count
FROM public.user_profiles up
JOIN auth.users u ON u.id = up.user_id
LEFT JOIN public.register r ON r.client_id = up.client_id
GROUP BY u.email, up.user_id, up.client_id
ORDER BY up.client_id NULLS LAST, u.email;

-- 2. ⚠️ ISOLATION ISSUE: Multiple users sharing same client_id
-- This means all these users see the SAME data!
SELECT 
  up.client_id,
  COUNT(*) as user_count,
  STRING_AGG(u.email, ', ') as shared_by_users,
  COUNT(r.id) as total_invoices_shared
FROM public.user_profiles up
JOIN auth.users u ON u.id = up.user_id
LEFT JOIN public.register r ON r.client_id = up.client_id
WHERE up.client_id IS NOT NULL
GROUP BY up.client_id
HAVING COUNT(*) > 1
ORDER BY user_count DESC;

-- 3. Check what data each client_id has (sample vendors/customers)
SELECT 
  r.client_id,
  COUNT(*) as total_invoices,
  COUNT(DISTINCT r.vendor_name) as unique_vendors,
  COUNT(DISTINCT r.customer_name) as unique_customers,
  STRING_AGG(DISTINCT r.vendor_name, ', ') FILTER (WHERE r.vendor_name IS NOT NULL) as sample_vendors,
  STRING_AGG(DISTINCT r.customer_name, ', ') FILTER (WHERE r.customer_name IS NOT NULL) as sample_customers
FROM public.register r
WHERE r.client_id IS NOT NULL
GROUP BY r.client_id
ORDER BY total_invoices DESC
LIMIT 20;
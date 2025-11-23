-- Check user_id distribution in register table
-- Run this to see what's actually in your database

-- 1. Count rows per user_id
SELECT 
  user_id,
  COUNT(*) as invoice_count,
  MIN(invoice_date) as oldest_date,
  MAX(invoice_date) as newest_date
FROM register
WHERE user_id IS NOT NULL
GROUP BY user_id
ORDER BY invoice_count DESC;

-- 2. Check test1@gmail.com's user_id
SELECT 
  id as user_id,
  email
FROM auth.users
WHERE email = 'test1@gmail.com';

-- 3. Check how many rows test1@gmail.com should see
SELECT 
  'test1@gmail.com should see' as info,
  COUNT(*) as invoice_count
FROM register
WHERE user_id = (SELECT id::TEXT FROM auth.users WHERE email = 'test1@gmail.com');


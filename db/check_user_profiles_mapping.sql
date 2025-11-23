-- Check if test1@gmail.com has client_id mapped in user_profiles
-- Run this in Supabase SQL Editor

SELECT 
  u.email,
  u.id as auth_user_id,
  up.user_id as profile_user_id,
  up.client_id
FROM auth.users u
LEFT JOIN user_profiles up ON up.user_id = u.id
WHERE u.email = 'test1@gmail.com';

-- If client_id is NULL or wrong, fix it:
UPDATE user_profiles
SET client_id = 'dutchfoodsolutions'
WHERE user_id = (SELECT id FROM auth.users WHERE email = 'test1@gmail.com');



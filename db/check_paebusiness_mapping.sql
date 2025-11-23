-- Check if 'paebusiness' client_id has a mapping in user_profiles
SELECT 
    up.client_id,
    up.user_id,
    u.email
FROM user_profiles up
LEFT JOIN auth.users u ON u.id = up.user_id
WHERE up.client_id = 'paebusiness';

-- If no results, this client_id doesn't have a user mapping yet
-- You'll need to either:
-- 1. Create a user_profiles entry for it, OR
-- 2. Manually assign user_id to that specific row


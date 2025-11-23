-- Migration 007: Create user_profiles table for user_id -> client_id mapping
-- This is the PRIMARY way to map users to their client access

CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL,
  client_id TEXT NOT NULL,
  role TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index for fast lookups
CREATE INDEX IF NOT EXISTS idx_user_profiles_user_id ON public.user_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_profiles_client_id ON public.user_profiles(client_id);

-- RLS policies (optional, but recommended)
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

-- Policy: Users can read their own profile
CREATE POLICY "users_can_read_own_profile" ON public.user_profiles
  FOR SELECT
  USING (user_id = auth.uid()::TEXT);

-- Policy: Service role can do everything (for server operations)
CREATE POLICY "service_role_full_access" ON public.user_profiles
  FOR ALL
  USING (auth.role() = 'service_role');

-- Example: Map a user to a client_id
-- Replace 'USER_UUID_HERE' with actual auth.users.id and 'client_id_here' with actual client_id
-- INSERT INTO public.user_profiles (user_id, client_id)
-- VALUES ('USER_UUID_HERE', 'client_id_here');


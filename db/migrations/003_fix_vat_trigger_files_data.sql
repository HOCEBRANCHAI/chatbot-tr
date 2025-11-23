-- Migration 003: Fix files_data column to allow NULL
-- Run this if you get "null value in column files_data violates not-null constraint"

-- Make files_data nullable (if it's currently NOT NULL)
ALTER TABLE public.vat_trigger 
ALTER COLUMN files_data DROP NOT NULL;

-- Verify the change
SELECT 
    column_name, 
    data_type, 
    is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' 
  AND table_name = 'vat_trigger'
  AND column_name = 'files_data';


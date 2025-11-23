-- Migration 001: Create register table, vat_trigger table, and upsert function with trigger
-- Run this in Supabase SQL Editor: https://supabase.com/dashboard/project/YOUR_PROJECT/sql

-- ============================================================================
-- 1. Ensure public.register table exists with all required columns
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.register (
    id BIGSERIAL PRIMARY KEY,
    client_id TEXT NOT NULL,
    invoice_number TEXT,  -- Also stores ce_number values
    ce_number TEXT,  -- Alternative field name (if your system uses this)
    invoice_date DATE,
    vendor_name TEXT,
    customer_name TEXT,
    type TEXT,
    nett NUMERIC(18,2),  -- Net amount
    vat NUMERIC(18,2),  -- VAT amount
    gross NUMERIC(18,2),
    currency TEXT,
    vat_pct NUMERIC(6,2),
    vat_category TEXT,
    full_extraction_json JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create unique index on (client_id, invoice_number) for conflict resolution
CREATE UNIQUE INDEX IF NOT EXISTS idx_register_client_invoice 
ON public.register(client_id, invoice_number) 
WHERE invoice_number IS NOT NULL;

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_register_client_id ON public.register(client_id);
CREATE INDEX IF NOT EXISTS idx_register_invoice_date ON public.register(invoice_date);
CREATE INDEX IF NOT EXISTS idx_register_created_at ON public.register(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_register_full_extraction_json ON public.register USING GIN(full_extraction_json);

-- ============================================================================
-- 2. Ensure public.vat_trigger table exists with all required columns
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.vat_trigger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    company_name TEXT,
    files_data JSONB,
    api_response JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    created_by TEXT,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes for vat_trigger
CREATE INDEX IF NOT EXISTS idx_vat_trigger_user_id ON public.vat_trigger(user_id);
CREATE INDEX IF NOT EXISTS idx_vat_trigger_company_name ON public.vat_trigger(company_name);
CREATE INDEX IF NOT EXISTS idx_vat_trigger_api_response ON public.vat_trigger USING GIN(api_response);

-- ============================================================================
-- 3. Create vat_failures table to track parsing errors
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.vat_failures (
    id BIGSERIAL PRIMARY KEY,
    vat_trigger_id UUID REFERENCES public.vat_trigger(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    company_name TEXT,
    error_message TEXT,
    failed_data JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vat_failures_user_id ON public.vat_failures(user_id);
CREATE INDEX IF NOT EXISTS idx_vat_failures_vat_trigger_id ON public.vat_failures(vat_trigger_id);

-- ============================================================================
-- 4. PL/pgSQL function to safely parse and upsert register rows from vat_trigger
-- ============================================================================

CREATE OR REPLACE FUNCTION public.upsert_register_from_vat_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    result_item JSONB;
    register_entry JSONB;
    client_id_val TEXT;
    invoice_number_val TEXT;
    invoice_date_val DATE;
    vendor_name_val TEXT;
    customer_name_val TEXT;
    type_val TEXT;
    currency_val TEXT;
    nett_val NUMERIC;
    vat_val NUMERIC;
    gross_val NUMERIC;
    vat_pct_val NUMERIC;
    vat_category_val TEXT;
    cleaned_gross TEXT;
    cleaned_nett TEXT;
    cleaned_vat TEXT;
    cleaned_vat_pct TEXT;
    date_str TEXT;
    parse_error TEXT;
    rows_inserted INTEGER := 0;
    rows_updated INTEGER := 0;
BEGIN
    -- Only process if api_response exists and has results array
    IF NEW.api_response IS NULL OR NEW.api_response->'results' IS NULL THEN
        RETURN NEW;
    END IF;

    -- Use company_name as client_id, or generate from user_id if company_name is null
    client_id_val := COALESCE(
        LOWER(REGEXP_REPLACE(NEW.company_name, '[^a-zA-Z0-9]', '', 'g')),
        'user_' || NEW.user_id
    );

    -- Iterate through each result in api_response->results
    FOR result_item IN SELECT * FROM jsonb_array_elements(NEW.api_response->'results')
    LOOP
        BEGIN
            -- Extract register_entry (adjust path based on your api_response structure)
            -- Assumes structure: { "results": [ { "register_entry": {...} } ] }
            -- Or: { "results": [ {...direct register data...} ] }
            register_entry := COALESCE(
                result_item->'register_entry',
                result_item
            );

            -- Extract and clean invoice_number (try multiple field names)
            invoice_number_val := NULLIF(TRIM(REGEXP_REPLACE(
                COALESCE(
                    register_entry->>'invoice_number',
                    register_entry->>'invoiceNumber',
                    register_entry->>'ce_number',
                    register_entry->>'ceNumber',
                    register_entry->>'invoice_no',
                    register_entry->>'document_number',
                    ''
                ),
                '[,\s]+', '', 'g'
            )), '');

            -- Skip if no invoice_number (but allow if other fields exist)
            IF invoice_number_val IS NULL OR invoice_number_val = '' THEN
                -- Try to use a combination of other fields as fallback identifier
                invoice_number_val := COALESCE(
                    register_entry->>'file_name',
                    register_entry->>'id',
                    'UNKNOWN-' || NEW.id::text || '-' || (row_number() OVER ())::text
                );
                RAISE NOTICE 'No invoice_number found, using fallback: % for vat_trigger_id %', invoice_number_val, NEW.id;
            END IF;

            -- Extract and parse invoice_date
            date_str := COALESCE(
                register_entry->>'invoice_date',
                register_entry->>'invoiceDate',
                register_entry->>'date'
            );
            
            IF date_str IS NOT NULL AND date_str != '' THEN
                BEGIN
                    -- Try various date formats
                    invoice_date_val := CASE
                        WHEN date_str ~ '^\d{4}-\d{2}-\d{2}' THEN date_str::DATE
                        WHEN date_str ~ '^\d{2}/\d{2}/\d{4}' THEN TO_DATE(date_str, 'DD/MM/YYYY')
                        WHEN date_str ~ '^\d{2}-\d{2}-\d{4}' THEN TO_DATE(date_str, 'DD-MM-YYYY')
                        ELSE NULL
                    END;
                EXCEPTION WHEN OTHERS THEN
                    invoice_date_val := NULL;
                    RAISE NOTICE 'Failed to parse date: % for invoice_number %', date_str, invoice_number_val;
                END;
            ELSE
                invoice_date_val := NULL;
            END IF;

            -- Extract text fields (with cleaning)
            vendor_name_val := NULLIF(TRIM(COALESCE(
                register_entry->>'vendor_name',
                register_entry->>'vendorName',
                register_entry->>'vendor',
                ''
            )), '');
            
            customer_name_val := NULLIF(TRIM(COALESCE(
                register_entry->>'customer_name',
                register_entry->>'customerName',
                register_entry->>'customer',
                ''
            )), '');
            
            type_val := NULLIF(TRIM(COALESCE(
                register_entry->>'type',
                register_entry->>'transaction_type',
                ''
            )), '');
            
            currency_val := NULLIF(TRIM(UPPER(COALESCE(
                register_entry->>'currency',
                register_entry->>'curr',
                'EUR'
            ))), '');

            -- Extract and clean nett
            cleaned_nett := REGEXP_REPLACE(
                COALESCE(
                    register_entry->>'nett',
                    register_entry->>'net',
                    register_entry->>'net_amount',
                    '0'
                ),
                '[,\s]', '', 'g'
            );
            
            BEGIN
                nett_val := NULLIF(cleaned_nett::NUMERIC, 0);
            EXCEPTION WHEN OTHERS THEN
                nett_val := NULL;
            END;

            -- Extract and clean vat
            cleaned_vat := REGEXP_REPLACE(
                COALESCE(
                    register_entry->>'vat',
                    register_entry->>'vat_amount',
                    '0'
                ),
                '[,\s]', '', 'g'
            );
            
            BEGIN
                vat_val := NULLIF(cleaned_vat::NUMERIC, 0);
            EXCEPTION WHEN OTHERS THEN
                vat_val := NULL;
            END;

            -- Extract and clean gross (remove commas, handle numeric)
            cleaned_gross := REGEXP_REPLACE(
                COALESCE(
                    register_entry->>'gross',
                    register_entry->>'gross_amount',
                    register_entry->>'total',
                    '0'
                ),
                '[,\s]', '', 'g'
            );
            
            BEGIN
                gross_val := NULLIF(cleaned_gross::NUMERIC, 0);
            EXCEPTION WHEN OTHERS THEN
                gross_val := NULL;
                RAISE NOTICE 'Failed to parse gross: % for invoice_number %', cleaned_gross, invoice_number_val;
            END;

            -- Extract and clean vat_pct
            cleaned_vat_pct := REGEXP_REPLACE(
                COALESCE(
                    register_entry->>'vat_pct',
                    register_entry->>'vat_percent',
                    register_entry->>'vat_rate',
                    '0'
                ),
                '[,\s%]', '', 'g'
            );
            
            BEGIN
                vat_pct_val := NULLIF(cleaned_vat_pct::NUMERIC, 0);
            EXCEPTION WHEN OTHERS THEN
                vat_pct_val := NULL;
            END;

            -- Extract vat_category
            vat_category_val := NULLIF(TRIM(COALESCE(
                register_entry->>'vat_category',
                register_entry->>'vatCategory',
                ''
            )), '');

            -- Upsert into register (include user_id for proper user isolation)
            INSERT INTO public.register (
                client_id,
                user_id,  -- Store user_id for direct user mapping
                invoice_number,
                ce_number,  -- Store ce_number separately if it exists
                invoice_date,
                vendor_name,
                customer_name,
                type,
                nett,
                vat,
                currency,
                gross,
                vat_pct,
                vat_category,
                full_extraction_json,
                updated_at
            )
            VALUES (
                client_id_val,
                NEW.user_id,  -- Store the user_id from vat_trigger
                invoice_number_val,
                COALESCE(register_entry->>'ce_number', register_entry->>'ceNumber', invoice_number_val),  -- Store ce_number
                invoice_date_val,
                vendor_name_val,
                customer_name_val,
                type_val,
                nett_val,
                vat_val,
                currency_val,
                gross_val,
                vat_pct_val,
                vat_category_val,
                register_entry,
                NOW()
            )
            ON CONFLICT (client_id, invoice_number)
            DO UPDATE SET
                user_id = COALESCE(EXCLUDED.user_id, register.user_id),  -- Preserve user_id if exists
                ce_number = EXCLUDED.ce_number,
                invoice_date = EXCLUDED.invoice_date,
                vendor_name = EXCLUDED.vendor_name,
                customer_name = EXCLUDED.customer_name,
                type = EXCLUDED.type,
                nett = EXCLUDED.nett,
                vat = EXCLUDED.vat,
                currency = EXCLUDED.currency,
                gross = EXCLUDED.gross,
                vat_pct = EXCLUDED.vat_pct,
                vat_category = EXCLUDED.vat_category,
                full_extraction_json = EXCLUDED.full_extraction_json,
                updated_at = NOW();

            IF FOUND THEN
                rows_inserted := rows_inserted + 1;
            END IF;

        EXCEPTION WHEN OTHERS THEN
            -- Log error but continue processing other items
            parse_error := SQLERRM;
            RAISE NOTICE 'Error parsing register entry in vat_trigger_id %: %', NEW.id, parse_error;
            
            INSERT INTO public.vat_failures (vat_trigger_id, user_id, company_name, error_message, failed_data)
            VALUES (NEW.id, NEW.user_id, NEW.company_name, parse_error, register_entry);
        END;
    END LOOP;

    RAISE NOTICE 'Processed vat_trigger_id %: % rows inserted/updated', NEW.id, rows_inserted;
    RETURN NEW;
END;
$$;

-- ============================================================================
-- 5. Create trigger to automatically upsert register rows when vat_trigger is inserted/updated
-- ============================================================================

DROP TRIGGER IF EXISTS trg_upsert_register_from_vt ON public.vat_trigger;

CREATE TRIGGER trg_upsert_register_from_vt
    AFTER INSERT OR UPDATE OF api_response ON public.vat_trigger
    FOR EACH ROW
    WHEN (NEW.api_response IS NOT NULL)
    EXECUTE FUNCTION public.upsert_register_from_vat_trigger();

-- ============================================================================
-- 6. Add updated_at trigger function (if not exists)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- Apply updated_at trigger to register
DROP TRIGGER IF EXISTS trg_register_updated_at ON public.register;
CREATE TRIGGER trg_register_updated_at
    BEFORE UPDATE ON public.register
    FOR EACH ROW
    EXECUTE FUNCTION public.update_updated_at_column();

-- Apply updated_at trigger to vat_trigger
DROP TRIGGER IF EXISTS trg_vat_trigger_updated_at ON public.vat_trigger;
CREATE TRIGGER trg_vat_trigger_updated_at
    BEFORE UPDATE ON public.vat_trigger
    FOR EACH ROW
    EXECUTE FUNCTION public.update_updated_at_column();


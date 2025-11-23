-- Migration 004: Update existing register table and trigger function
-- SAFE TO RUN - Won't break existing data, only adds columns and updates function

-- ============================================================================
-- 1. Add missing columns to register table (if they don't exist)
-- ============================================================================

-- Add ce_number column if it doesn't exist
DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'register' 
        AND column_name = 'ce_number'
    ) THEN
        ALTER TABLE public.register ADD COLUMN ce_number TEXT;
        RAISE NOTICE 'Added ce_number column';
    ELSE
        RAISE NOTICE 'ce_number column already exists';
    END IF;
END $$;

-- Add nett column if it doesn't exist
DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'register' 
        AND column_name = 'nett'
    ) THEN
        ALTER TABLE public.register ADD COLUMN nett NUMERIC(18,2);
        RAISE NOTICE 'Added nett column';
    ELSE
        RAISE NOTICE 'nett column already exists';
    END IF;
END $$;

-- Add vat column if it doesn't exist
DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'register' 
        AND column_name = 'vat'
    ) THEN
        ALTER TABLE public.register ADD COLUMN vat NUMERIC(18,2);
        RAISE NOTICE 'Added vat column';
    ELSE
        RAISE NOTICE 'vat column already exists';
    END IF;
END $$;

-- ============================================================================
-- 2. Update the trigger function (copy from 001_create_register_and_trigger.sql)
-- ============================================================================

-- The full function is in 001_create_register_and_trigger.sql (lines 80-352)
-- Just run the CREATE OR REPLACE FUNCTION part from that file
-- OR copy the entire function definition below:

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
    IF NEW.api_response IS NULL OR NEW.api_response->'results' IS NULL THEN
        RETURN NEW;
    END IF;

    client_id_val := COALESCE(
        LOWER(REGEXP_REPLACE(NEW.company_name, '[^a-zA-Z0-9]', '', 'g')),
        'user_' || NEW.user_id
    );

    FOR result_item IN SELECT * FROM jsonb_array_elements(NEW.api_response->'results')
    LOOP
        BEGIN
            register_entry := COALESCE(
                result_item->'register_entry',
                result_item
            );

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

            IF invoice_number_val IS NULL OR invoice_number_val = '' THEN
                invoice_number_val := COALESCE(
                    register_entry->>'file_name',
                    register_entry->>'id',
                    'UNKNOWN-' || NEW.id::text
                );
                RAISE NOTICE 'No invoice_number found, using fallback: %', invoice_number_val;
            END IF;

            date_str := COALESCE(
                register_entry->>'invoice_date',
                register_entry->>'invoiceDate',
                register_entry->>'date'
            );
            
            IF date_str IS NOT NULL AND date_str != '' THEN
                BEGIN
                    invoice_date_val := CASE
                        WHEN date_str ~ '^\d{4}-\d{2}-\d{2}' THEN date_str::DATE
                        WHEN date_str ~ '^\d{2}/\d{2}/\d{4}' THEN TO_DATE(date_str, 'DD/MM/YYYY')
                        WHEN date_str ~ '^\d{2}-\d{2}-\d{4}' THEN TO_DATE(date_str, 'DD-MM-YYYY')
                        ELSE NULL
                    END;
                EXCEPTION WHEN OTHERS THEN
                    invoice_date_val := NULL;
                END;
            ELSE
                invoice_date_val := NULL;
            END IF;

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
            END;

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

            vat_category_val := NULLIF(TRIM(COALESCE(
                register_entry->>'vat_category',
                register_entry->>'vatCategory',
                ''
            )), '');

            INSERT INTO public.register (
                client_id,
                invoice_number,
                ce_number,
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
                invoice_number_val,
                COALESCE(register_entry->>'ce_number', register_entry->>'ceNumber', invoice_number_val),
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

            rows_inserted := rows_inserted + 1;

        EXCEPTION WHEN OTHERS THEN
            parse_error := SQLERRM;
            RAISE NOTICE 'Error parsing register entry: %', parse_error;
            
            INSERT INTO public.vat_failures (vat_trigger_id, user_id, company_name, error_message, failed_data)
            VALUES (NEW.id, NEW.user_id, NEW.company_name, parse_error, register_entry);
        END;
    END LOOP;

    RAISE NOTICE 'Processed vat_trigger_id %: % rows inserted/updated', NEW.id, rows_inserted;
    RETURN NEW;
END;
$$;

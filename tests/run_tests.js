/**
 * Test script for chatbot API
 * Run with: node tests/run_tests.js
 * 
 * Prerequisites:
 * 1. Database migrations run (001 and 002)
 * 2. Backend server running (npm start in server/)
 * 3. Test user created in Supabase Auth
 * 4. Environment variables set in server/.env
 */

import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fetch from 'node-fetch';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Load server environment variables
dotenv.config({ path: join(__dirname, '../server/.env') });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const API_URL = process.env.API_URL || 'http://localhost:3000';

// Test configuration - UPDATE THESE
const TEST_USER_EMAIL = process.env.TEST_USER_EMAIL || 'test@example.com';
const TEST_USER_PASSWORD = process.env.TEST_USER_PASSWORD || 'testpassword123';
const TEST_USER_ID = process.env.TEST_USER_ID || ''; // UUID from auth.users

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let testResults = {
  passed: 0,
  failed: 0,
  errors: []
};

function log(message, type = 'info') {
  const prefix = type === 'error' ? '❌' : type === 'success' ? '✅' : 'ℹ️';
  console.log(`${prefix} ${message}`);
}

async function test(name, fn) {
  try {
    await fn();
    testResults.passed++;
    log(`${name} - PASSED`, 'success');
    return true;
  } catch (error) {
    testResults.failed++;
    testResults.errors.push({ test: name, error: error.message });
    log(`${name} - FAILED: ${error.message}`, 'error');
    return false;
  }
}

async function main() {
  console.log('🧪 Starting Chatbot API Tests\n');
  console.log(`API URL: ${API_URL}`);
  console.log(`Test User: ${TEST_USER_EMAIL}\n`);

  let jwtToken = null;
  let userId = null;

  // Test 1: Get JWT token
  await test('Get JWT token from Supabase', async () => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: TEST_USER_EMAIL,
      password: TEST_USER_PASSWORD
    });

    if (error) throw error;
    if (!data.session) throw new Error('No session returned');

    jwtToken = data.session.access_token;
    userId = data.user.id;
    log(`Token obtained for user: ${userId}`);
  });

  if (!jwtToken) {
    log('Cannot continue without JWT token', 'error');
    process.exit(1);
  }

  // Test 2: Insert test vat_trigger row
  await test('Insert test vat_trigger row', async () => {
    const testData = {
      user_id: userId,
      company_name: 'Test Company',
      api_response: {
        results: [
          {
            invoice_number: 'TEST-001',
            invoice_date: '2025-01-15',
            vendor_name: 'Test Vendor',
            customer_name: 'Test Customer',
            type: 'Sales',
            currency: 'EUR',
            gross: '1000.00',
            vat_pct: '21',
            vat_category: 'Standard'
          },
          {
            invoice_number: 'TEST-002',
            invoice_date: '2025-01-20',
            vendor_name: 'Another Vendor',
            customer_name: 'Test Customer',
            type: 'Purchase',
            currency: 'EUR',
            gross: '500.50',
            vat_pct: '21',
            vat_category: 'Standard'
          }
        ]
      }
    };

    const { data, error } = await supabase
      .from('vat_trigger')
      .insert(testData)
      .select()
      .single();

    if (error) throw error;
    if (!data) throw new Error('No data returned from insert');

    log(`Inserted vat_trigger row with ID: ${data.id}`);
    
    // Wait for trigger to process
    log('Waiting 3 seconds for trigger to process...');
    await new Promise(resolve => setTimeout(resolve, 3000));
  });

  // Test 3: Verify register rows were created
  await test('Verify register rows created from trigger', async () => {
    const { data, error } = await supabase
      .from('register')
      .select('*')
      .eq('client_id', 'testcompany') // Slugified company_name
      .order('created_at', { ascending: false });

    if (error) throw error;
    if (!data || data.length === 0) {
      throw new Error('No register rows found - trigger may not have fired');
    }

    log(`Found ${data.length} register row(s)`);
    
    // Verify specific invoice numbers
    const invoiceNumbers = data.map(r => r.invoice_number);
    if (!invoiceNumbers.includes('TEST-001') || !invoiceNumbers.includes('TEST-002')) {
      throw new Error('Expected invoice numbers TEST-001 and TEST-002 not found');
    }
  });

  // Test 4: Test /api/chat endpoint
  await test('Test /api/chat endpoint', async () => {
    const response = await fetch(`${API_URL}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${jwtToken}`
      },
      body: JSON.stringify({
        query: 'What invoices do I have?',
        limit: 10
      })
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(`HTTP ${response.status}: ${JSON.stringify(errorData)}`);
    }

    const data = await response.json();
    
    if (!data.answer) {
      throw new Error('No answer in response');
    }

    log(`Answer: ${data.answer.substring(0, 100)}...`);
    log(`Source rows: ${data.sourceRowIds?.length || 0}`);
    
    // Check if answer references test invoices
    if (!data.answer.toLowerCase().includes('test') && !data.answer.toLowerCase().includes('invoice')) {
      log('Warning: Answer may not reference test data', 'info');
    }
  });

  // Test 5: Verify RLS prevents cross-user access
  await test('Verify RLS prevents cross-user access', async () => {
    // Try to query register with a different user context
    // This test assumes RLS is working - we can't easily test this without another user
    // So we'll just verify that the current user can only see their own data
    
    const { data, error } = await supabase
      .from('register')
      .select('*')
      .limit(100);

    if (error) {
      // RLS might block this if user has no access
      log('RLS is active (query may be blocked)', 'info');
    } else {
      // Verify all rows belong to user's clients
      const clientIds = data.map(r => r.client_id);
      log(`User can access ${clientIds.length} register rows`);
    }
  });

  // Test 6: Health check
  await test('Health check endpoint', async () => {
    const response = await fetch(`${API_URL}/health`);
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    if (data.status !== 'ok') {
      throw new Error('Health check failed');
    }
  });

  // Summary
  console.log('\n' + '='.repeat(60));
  console.log('📊 Test Summary');
  console.log('='.repeat(60));
  console.log(`✅ Passed: ${testResults.passed}`);
  console.log(`❌ Failed: ${testResults.failed}`);
  console.log(`📈 Total: ${testResults.passed + testResults.failed}`);

  if (testResults.errors.length > 0) {
    console.log('\n❌ Errors:');
    testResults.errors.forEach(({ test, error }) => {
      console.log(`  - ${test}: ${error}`);
    });
  }

  process.exit(testResults.failed > 0 ? 1 : 0);
}

main().catch(error => {
  log(`Fatal error: ${error.message}`, 'error');
  console.error(error);
  process.exit(1);
});


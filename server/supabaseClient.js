/**
 * Supabase client configuration
 * Uses service role key for server-side operations
 */

import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment variables');
}

// Service client (bypasses RLS for server operations)
export const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
});

// Anon client for JWT verification
const supabaseAnon = supabaseAnonKey 
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

/**
 * Verify Supabase JWT token and extract user_id
 * @param {string} token - JWT token from Authorization header
 * @returns {Promise<{userId: string, email?: string}>}
 */
export async function verifyToken(token) {
  try {
    if (supabaseAnon) {
      const { data: { user }, error } = await supabaseAnon.auth.getUser(token);
      if (error || !user) {
        throw new Error('Invalid or expired token');
      }
      return {
        userId: user.id,
        email: user.email
      };
    }
    
    // Fallback: decode JWT (less secure, but works)
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new Error('Invalid token format');
    }
    
    const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString());
    const userId = payload.sub || payload.user_id;
    
    if (!userId) {
      throw new Error('Token missing user_id');
    }
    
    return {
      userId,
      email: payload.email
    };
  } catch (error) {
    throw new Error(`Token verification failed: ${error.message}`);
  }
}

// In-memory cache for user_id -> client_id mapping (TTL 60s)
const clientIdCache = new Map();
const CACHE_TTL = 60000; // 60 seconds

/**
 * Get client_id for a user from user_profiles table
 * @param {string} userId - User ID (UUID as string)
 * @returns {Promise<string|null>} client_id or null if not found
 */
export async function getClientIdForUser(userId) {
  // Check cache first
  const cached = clientIdCache.get(userId);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    return cached.client_id;
  }
  
  try {
    const { data, error } = await supabase
      .from('user_profiles')
      .select('client_id, user_id')
      .eq('user_id', userId)
      .limit(1)
      .single();
    
    if (error) {
      if (error.code === 'PGRST116') {
        return null; // No rows found
      }
      console.error(`[getClientIdForUser] Database error:`, error);
      throw error;
    }
    
    const clientId = data?.client_id || null;
    
    // Cache the result
    if (clientId) {
      clientIdCache.set(userId, {
        client_id: clientId,
        timestamp: Date.now()
      });
    }
    
    return clientId;
  } catch (error) {
    console.error(`[getClientIdForUser] Error:`, error);
    return null;
  }
}

/**
 * Fetch register rows for a specific client_id
 * ALWAYS filters by client_id - never queries without it
 * @param {string} clientId - Client ID (required)
 * @param {Object} options - Query options
 * @param {number} options.limit - Maximum rows (default 10, max 100)
 * @param {string} options.filterText - Optional text search
 * @param {string} options.dateFrom - Optional start date
 * @param {string} options.dateTo - Optional end date
 * @param {string} options.invoiceNumber - Optional invoice number filter
 * @param {string} options.type - Optional invoice type filter ('Sales' or 'Purchase')
 * @param {string} options.vendor - Optional vendor name filter (partial match)
 * @param {string} options.customer - Optional customer name filter (partial match)
 * @param {string} options.currency - Optional currency filter
 * @returns {Promise<Array>} Array of register rows
 */
/**
 * Fetch register rows for a specific user_id (DIRECT - no client_id mapping needed)
 * This is simpler and more secure than using client_id
 * @param {string} userId - User ID (UUID as string)
 * @param {Object} options - Query options
 * @returns {Promise<Array>} Array of register rows
 */
export async function fetchRegisterRowsByUserId(userId, options = {}) {
  if (!userId) {
    throw new Error('user_id is required');
  }
  
  const {
    limit = 10,
    filterText = null,
    dateFrom = null,
    dateTo = null,
    invoiceNumber = null,
    type = null,
    vendor = null,
    customer = null,
    currency = null
  } = options;
  
  // Enforce max limit
  const safeLimit = Math.min(Math.max(1, limit), 500);
  
  try {
    // ALWAYS filter by user_id - direct and secure
    let query = supabase
      .from('register')
      .select('id, invoice_number, invoice_date, vendor_name, customer_name, type, gross, vat_pct, nett, vat, currency, vat_category, full_extraction_json, client_id, user_id')
      .eq('user_id', userId)
      .order('invoice_date', { ascending: false })
      .limit(safeLimit);
    
    // Apply optional filters
    if (filterText) {
      query = query.or(`invoice_number.ilike.%${filterText}%,vendor_name.ilike.%${filterText}%,customer_name.ilike.%${filterText}%`);
    }
    if (dateFrom) query = query.gte('invoice_date', dateFrom);
    if (dateTo) query = query.lte('invoice_date', dateTo);
    if (invoiceNumber) query = query.eq('invoice_number', invoiceNumber);
    if (vendor) query = query.ilike('vendor_name', `%${vendor}%`);
    if (customer) query = query.ilike('customer_name', `%${customer}%`);
    if (currency) query = query.eq('currency', currency);
    
    const { data, error } = await query;
    
    if (error) {
      console.error(`[fetchRegisterRowsByUserId] Database error:`, error);
      throw error;
    }
    
    // Security check: verify all rows belong to correct user_id
    if (data && data.length > 0) {
      const wrongUserRows = data.filter(r => r.user_id !== userId);
      if (wrongUserRows.length > 0) {
        console.error(`[fetchRegisterRowsByUserId] SECURITY WARNING: ${wrongUserRows.length} rows with wrong user_id!`);
      }
    }
    
    // Apply filters after fetching (for case-insensitive type matching and amount filtering)
    let filteredData = data || [];
    
    // Filter by type (case-insensitive with better matching)
    if (type) {
      const filterType = type.toLowerCase().trim();
      console.log(`[fetchRegisterRowsByUserId] Filtering by type: "${type}" (normalized: "${filterType}")`);
      console.log(`[fetchRegisterRowsByUserId] Before filtering: ${filteredData.length} rows`);
      
      // Get all unique types in data for debugging
      const uniqueTypes = [...new Set(filteredData.map(r => r.type).filter(Boolean))];
      console.log(`[fetchRegisterRowsByUserId] Unique types in data:`, uniqueTypes);
      
      filteredData = filteredData.filter(row => {
        const rowType = String(row.type || '').toLowerCase().trim();
        // Exact match
        if (rowType === filterType) return true;
        // Partial match (e.g., "sales" matches "Sales Invoice")
        if (rowType.includes(filterType) || filterType.includes(rowType)) return true;
        return false;
      });
      
      console.log(`[fetchRegisterRowsByUserId] After filtering: ${filteredData.length} rows`);
      
      // If still no matches, log what we have
      if (filteredData.length === 0 && data.length > 0) {
        console.warn(`[fetchRegisterRowsByUserId] Type filter "${type}" removed all rows!`);
        console.warn(`[fetchRegisterRowsByUserId] Available types in data:`, uniqueTypes);
      }
    }
    
    // Filter by amount
    if (options.minAmount !== null || options.maxAmount !== null) {
      filteredData = filteredData.filter(row => {
        const amount = row.gross || row.nett || 0;
        if (options.minAmount !== null && amount < options.minAmount) return false;
        if (options.maxAmount !== null && amount > options.maxAmount) return false;
        return true;
      });
    }
    
    return filteredData;
  } catch (error) {
    console.error('[fetchRegisterRowsByUserId] Error:', error);
    throw error;
  }
}

/**
 * Fetch register rows for a specific client_id (LEGACY - kept for backward compatibility)
 * @deprecated Use fetchRegisterRowsByUserId instead for better security
 */
export async function fetchRegisterRows(clientId, options = {}) {
  if (!clientId) {
    throw new Error('client_id is required');
  }
  
  const {
    userId = null, // Extract userId from options
    limit = 10,
    filterText = null,
    dateFrom = null,
    dateTo = null,
    invoiceNumber = null,
    type = null,
    vendor = null,
    customer = null,
    currency = null
  } = options;
  
  const safeLimit = Math.min(Math.max(1, limit), 500);
  
  try {
    let query = supabase
      .from('register')
      .select('id, invoice_number, invoice_date, vendor_name, customer_name, type, gross, vat_pct, nett, vat, currency, vat_category, full_extraction_json, client_id, user_id')
      .eq('client_id', clientId); // Primary filter by client_id
    
    // DUAL FILTERING: Also filter by user_id if provided
    if (userId) {
      query = query.eq('user_id', userId);
    }
    
    query = query.order('invoice_date', { ascending: false })
      .limit(safeLimit);
    
    if (filterText) {
      query = query.or(`invoice_number.ilike.%${filterText}%,vendor_name.ilike.%${filterText}%,customer_name.ilike.%${filterText}%`);
    }
    if (dateFrom) query = query.gte('invoice_date', dateFrom);
    if (dateTo) query = query.lte('invoice_date', dateTo);
    if (invoiceNumber) query = query.eq('invoice_number', invoiceNumber);
    if (vendor) query = query.ilike('vendor_name', `%${vendor}%`);
    if (customer) query = query.ilike('customer_name', `%${customer}%`);
    if (currency) query = query.eq('currency', currency);
    
    let { data, error } = await query;
    
    if (error) {
      console.error(`[fetchRegisterRows] Database error:`, error);
      throw error;
    }
    
    // SECURITY CHECK: Verify all rows belong to correct client_id AND user_id
    if (data && data.length > 0) {
      const wrongClientRows = data.filter(r => r.client_id !== clientId);
      if (wrongClientRows.length > 0) {
        console.error(`[fetchRegisterRows] SECURITY WARNING: ${wrongClientRows.length} rows with wrong client_id! Expected: ${clientId}, Found:`, wrongClientRows.map(r => r.client_id));
        data = data.filter(r => r.client_id === clientId); // Filter out for security
      }
      
      // Also check user_id if provided
      if (userId) {
        const wrongUserRows = data.filter(r => r.user_id !== userId);
        if (wrongUserRows.length > 0) {
          console.error(`[fetchRegisterRows] SECURITY WARNING: ${wrongUserRows.length} rows with wrong user_id! Expected: ${userId}, Found:`, wrongUserRows.map(r => r.user_id));
          data = data.filter(r => r.user_id === userId); // Filter out for security
        }
      }
    }
    
    let filteredData = data || [];
    
    if (type) {
      const filterType = type.toLowerCase().trim();
      filteredData = filteredData.filter(row => {
        const rowType = String(row.type || '').toLowerCase().trim();
        return rowType === filterType;
      });
      
      if (filteredData.length === 0 && data.length > 0) {
        filteredData = data.filter(row => {
          const rowType = String(row.type || '').toLowerCase();
          return rowType.includes(filterType) || filterType.includes(rowType);
        });
      }
    }
    
    if (options.minAmount !== null || options.maxAmount !== null) {
      filteredData = filteredData.filter(row => {
        const amount = row.gross || row.nett || 0;
        if (options.minAmount !== null && amount < options.minAmount) return false;
        if (options.maxAmount !== null && amount > options.maxAmount) return false;
        return true;
      });
    }
    
    return filteredData;
  } catch (error) {
    console.error('[fetchRegisterRows] Error:', error);
    throw error;
  }
}

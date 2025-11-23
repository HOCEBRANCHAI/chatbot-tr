/**
 * Chat route handler
 * POST /api/chat - Handles chatbot queries with strict user isolation
 */

import express from 'express';
import { verifyToken, getClientIdForUser, fetchRegisterRows } from '../supabaseClient.js';
import { queryLLM, generateRegisterTableHTML } from '../llmClient.js';
import { parseQuery } from '../queryParser.js';

const router = express.Router();

/**
 * Middleware to verify JWT and attach user_id to request
 * Note: This runs AFTER express.json() middleware in index.js
 */
router.use(async (req, res, next) => {
  const authHeader = req.headers.authorization;
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }
  
  const token = authHeader.substring(7);
  
  try {
    const userInfo = await verifyToken(token);
    req.user_id = userInfo.userId;
    req.user_email = userInfo.email;
    next();
  } catch (error) {
    return res.status(401).json({ 
      error: 'Invalid or expired token',
      details: error.message 
    });
  }
});

/**
 * POST /api/chat
 * Body: { query: string, limit?: number, filter?: string }
 *       OR { message: string, limit?: number, filter?: string }
 * Returns: { reply: string, source_rows: number[], used_client_id: string }
 */
router.post('/chat', async (req, res) => {
  try {
    const user_id = req.user_id;
    const { query, message, limit = 5, filter } = req.body || {};
    const userMessage = query || message;
    
    if (!userMessage || typeof userMessage !== 'string' || userMessage.trim().length === 0) {
      return res.status(400).json({ 
        error: 'query or message is required',
        message: 'Please provide a non-empty query or message in the request body'
      });
    }
    
    // Get client_id for user from user_profiles table
    const client_id = await getClientIdForUser(user_id);
    
    if (!client_id) {
      console.error(`[chat] No client_id found for user: ${req.user_email}`);
      return res.status(403).json({ 
        error: 'client_id not found for user',
        message: `User ${req.user_email} is not mapped to any client_id in user_profiles table.`
      });
    }
    
    // Parse query and fetch data by BOTH user_id AND client_id (DUAL FILTERING)
    // This ensures each user only sees their own invoices, even if they share client_id
    const queryFilters = parseQuery(userMessage);
    const rows = await fetchRegisterRows(client_id, {
      userId: user_id,  // NEW: Pass user_id for dual filtering
      limit: queryFilters.wantsToSeeRegister ? 500 : Math.min(limit, 200),
      filterText: filter || null,
      invoiceNumber: queryFilters.invoiceNumber,
      type: queryFilters.type,
      vendor: queryFilters.vendor,
      customer: queryFilters.customer,
      currency: queryFilters.currency,
      dateFrom: queryFilters.dateFrom,
      dateTo: queryFilters.dateTo,
      minAmount: queryFilters.minAmount,
      maxAmount: queryFilters.maxAmount
    });
    
    console.log(`[chat] User: ${req.user_email} (${user_id}) → client_id: ${client_id} → ${rows?.length || 0} rows`);
    
    // If no rows after filtering, but user asked for specific type, fetch all rows to check
    if (!rows || rows.length === 0) {
      if (queryFilters.type) {
        // Fetch all rows to see what types are actually available
        const allRows = await fetchRegisterRows(client_id, {
          userId: user_id,  // NEW: Pass user_id for dual filtering
          limit: 500,
          filterText: filter || null,
          invoiceNumber: queryFilters.invoiceNumber,
          type: null, // No type filter
          vendor: queryFilters.vendor,
          customer: queryFilters.customer,
          currency: queryFilters.currency,
          dateFrom: queryFilters.dateFrom,
          dateTo: queryFilters.dateTo,
          minAmount: queryFilters.minAmount,
          maxAmount: queryFilters.maxAmount
        });
        
        const availableTypes = [...new Set(allRows.map(r => r.type).filter(Boolean))];
        console.log(`[chat] User asked for ${queryFilters.type} but found types:`, availableTypes);
        
        if (allRows.length > 0) {
          // User has data, but not of the requested type
          return res.json({
            reply: `I couldn't find any ${queryFilters.type.toLowerCase()} invoices. Your register has ${allRows.length} invoices with types: ${availableTypes.join(', ')}. Would you like to see all invoices instead?`,
            source_rows: [],
            used_client_id: client_id
          });
        }
      }
      
      let errorMessage = "I don't have any register data available for your account.";
      if (queryFilters.vendor || queryFilters.customer || queryFilters.dateFrom) {
        errorMessage = "I couldn't find any invoices matching your filters. Try removing some filters or checking your criteria.";
      } else {
        errorMessage = "I don't have any register data available for your account. Please ensure invoices have been processed and inserted into the register table with your client_id.";
      }
      
      return res.json({
        reply: errorMessage,
        source_rows: [],
        used_client_id: client_id
      });
    }
    
    // If user explicitly wants to see table (e.g., "show me", "display", "list all")
    // BUT if they ask a question (e.g., "what's the total", "how many"), use LLM for intelligent answer
    let llmReply;
    let isHtmlTable = false;
    const userMessageLower = userMessage.toLowerCase();
    const isQuestion = userMessageLower.includes('what') || userMessageLower.includes('how many') || 
                       userMessageLower.includes('total') || userMessageLower.includes('calculate') ||
                       userMessageLower.includes('sum') || userMessageLower.includes('average') ||
                       userMessageLower.includes('which') || userMessageLower.includes('compare');
    
    if (queryFilters.wantsToSeeRegister && !isQuestion) {
      const tableHtml = generateRegisterTableHTML(rows);
      // Customize message based on filters
      let messagePrefix = `Here is your transaction register (${rows.length} records)`;
      const filterParts = [];
      if (queryFilters.type) filterParts.push(queryFilters.type.toLowerCase());
      if (queryFilters.vendor) filterParts.push(`from ${queryFilters.vendor}`);
      if (queryFilters.customer) filterParts.push(`to ${queryFilters.customer}`);
      if (queryFilters.dateFrom) {
        const dateStr = queryFilters.dateTo ? 
          `${queryFilters.dateFrom} to ${queryFilters.dateTo}` : 
          `from ${queryFilters.dateFrom}`;
        filterParts.push(dateStr);
      }
      if (filterParts.length > 0) {
        messagePrefix = `Here are your ${filterParts.join(' ')} invoices (${rows.length} records)`;
      } else if (queryFilters.type) {
        messagePrefix = `Here are your ${queryFilters.type.toLowerCase()} invoices (${rows.length} records)`;
      }
      llmReply = `${messagePrefix}:\n\n${tableHtml}`;
      isHtmlTable = true;
    } else {
      llmReply = await queryLLM(userMessage, rows, client_id, queryFilters);
    }
    
    // Return response
    res.json({
      answer: llmReply,
      reply: llmReply,
      sourceRowIds: rows.map(r => r.id),
      source_rows: rows.map(r => r.id),
      used_client_id: client_id,
      rowsUsed: rows.length,
      isHtmlTable: isHtmlTable
    });
    
  } catch (error) {
    console.error('[chat] Error:', error);
    res.status(500).json({ 
      error: 'Internal server error',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

export default router;

/**
 * LLM client for OpenAI-compatible APIs
 */

import dotenv from 'dotenv';
import fetch from 'node-fetch';

dotenv.config();

const LLM_API_KEY = process.env.LLM_API_KEY;
const LLM_API_URL = process.env.LLM_API_URL || 'https://api.openai.com/v1/chat/completions';
const LLM_MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';

/**
 * Generate a properly formatted HTML table from register rows
 * This ensures perfect formatting without relying on markdown parsing
 */
export function generateRegisterTableHTML(rows) {
  if (!rows || rows.length === 0) {
    return '<p>No register data available.</p>';
  }
  
  // Helper function to escape HTML (Node.js environment)
  const escapeHtml = (text) => {
    if (text === null || text === undefined) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  };
  
  const formatCell = (value) => {
    if (value === null || value === undefined || value === '') {
      return 'N/A';
    }
    // Format numeric values nicely
    if (typeof value === 'number') {
      if (value % 1 !== 0) {
        return value.toFixed(2);
      }
      return String(value);
    }
    return String(value);
  };
  
  // Build HTML table
  let html = '<div class="table-wrapper"><table><thead><tr>';
  html += '<th>Date</th>';
  html += '<th>Invoice #</th>';
  html += '<th>Vendor</th>';
  html += '<th>Customer</th>';
  html += '<th>Type</th>';
  html += '<th>Nett</th>';
  html += '<th>VAT</th>';
  html += '<th>Gross</th>';
  html += '<th>Currency</th>';
  html += '<th>VAT %</th>';
  html += '</tr></thead><tbody>';
  
  rows.forEach((row) => {
    const date = formatCell(row.invoice_date);
    const invoiceNum = formatCell(row.invoice_number || row.ce_number);
    const vendor = formatCell(row.vendor_name);
    const customer = formatCell(row.customer_name);
    const type = formatCell(row.type);
    const nett = formatCell(row.nett);
    const vat = formatCell(row.vat);
    const gross = formatCell(row.gross);
    const currency = formatCell(row.currency || 'EUR');
    const vatPct = row.vat_pct != null ? `${row.vat_pct}%` : 'N/A';
    
    html += '<tr>';
    html += `<td>${escapeHtml(date)}</td>`;
    html += `<td>${escapeHtml(invoiceNum)}</td>`;
    html += `<td>${escapeHtml(vendor)}</td>`;
    html += `<td>${escapeHtml(customer)}</td>`;
    html += `<td>${escapeHtml(type)}</td>`;
    html += `<td class="text-right">${escapeHtml(nett)}</td>`;
    html += `<td class="text-right">${escapeHtml(vat)}</td>`;
    html += `<td class="text-right">${escapeHtml(gross)}</td>`;
    html += `<td>${escapeHtml(currency)}</td>`;
    html += `<td class="text-center">${escapeHtml(vatPct)}</td>`;
    html += '</tr>';
  });
  
  html += '</tbody></table></div>';
  return html;
}

/**
 * Generate a properly formatted markdown table from register rows
 * This ensures perfect formatting without relying on LLM
 * @deprecated Use generateRegisterTableHTML instead for better rendering
 */
export function generateRegisterTable(rows) {
  if (!rows || rows.length === 0) {
    return 'No register data available.';
  }
  
  // Helper function to escape pipe characters and format values
  const formatCell = (value) => {
    if (value === null || value === undefined || value === '') {
      return 'N/A';
    }
    // Format numeric values nicely
    if (typeof value === 'number') {
      // Format to 2 decimal places if it's a decimal
      if (value % 1 !== 0) {
        return value.toFixed(2);
      }
      return String(value);
    }
    // Escape pipes in the value
    return String(value).replace(/\|/g, '\\|');
  };
  
  // Build header row with consistent spacing
  const header = '| Date | Invoice # | Vendor | Customer | Type | Nett | VAT | Gross | Currency | VAT % |';
  const separator = '|------|-----------|--------|----------|------|------|-----|-------|----------|-------|';
  
  // Build data rows with consistent spacing
  const dataRows = rows.map((row) => {
    const date = formatCell(row.invoice_date);
    const invoiceNum = formatCell(row.invoice_number || row.ce_number);
    const vendor = formatCell(row.vendor_name);
    const customer = formatCell(row.customer_name);
    const type = formatCell(row.type);
    const nett = formatCell(row.nett);
    const vat = formatCell(row.vat);
    const gross = formatCell(row.gross);
    const currency = formatCell(row.currency || 'EUR');
    const vatPct = row.vat_pct != null ? `${row.vat_pct}%` : 'N/A';
    
    // Ensure consistent spacing - trim each value and pad if needed
    return `| ${String(date).trim()} | ${String(invoiceNum).trim()} | ${String(vendor).trim()} | ${String(customer).trim()} | ${String(type).trim()} | ${String(nett).trim()} | ${String(vat).trim()} | ${String(gross).trim()} | ${String(currency).trim()} | ${String(vatPct).trim()} |`;
  });
  
  // Combine all parts
  return [header, separator, ...dataRows].join('\n');
}

/**
 * Build context string from register rows
 * Format: structured data for easier LLM parsing
 */
function buildContextString(rows) {
  if (!rows || rows.length === 0) {
    return 'No register data available.';
  }
  
  return rows.map((row, index) => {
    const date = row.invoice_date || 'N/A';
    const invoiceNum = row.invoice_number || row.ce_number || 'N/A';
    const vendor = row.vendor_name || 'N/A';
    const customer = row.customer_name || 'N/A';
    const type = row.type || 'N/A';
    const nett = row.nett != null ? row.nett : 'N/A';
    const vat = row.vat != null ? row.vat : 'N/A';
    const gross = row.gross != null ? row.gross : 'N/A';
    const vatPct = row.vat_pct != null ? `${row.vat_pct}%` : 'N/A';
    const currency = row.currency || 'EUR';
    
    // Format as structured data for better LLM parsing
    return `Row ${index + 1}: Date="${date}", Invoice#="${invoiceNum}", Vendor="${vendor}", Customer="${customer}", Type="${type}", Nett="${nett}", VAT="${vat}", Gross="${gross}", Currency="${currency}", VAT%="${vatPct}"`;
  }).join('\n');
}

/**
 * Build LLM prompt with client isolation
 */
function buildPrompt(clientId, userMessage, rows, queryFilters = {}) {
  const context = buildContextString(rows);
  const rowCount = rows.length;
  
  // Build filter description for context
  let filterDescription = '';
  if (queryFilters.type) filterDescription += `Filtered by type: ${queryFilters.type}. `;
  if (queryFilters.vendor) filterDescription += `Filtered by vendor: ${queryFilters.vendor}. `;
  if (queryFilters.customer) filterDescription += `Filtered by customer: ${queryFilters.customer}. `;
  if (queryFilters.dateFrom) {
    filterDescription += `Filtered by date: ${queryFilters.dateFrom}${queryFilters.dateTo ? ` to ${queryFilters.dateTo}` : ''}. `;
  }
  if (queryFilters.currency) filterDescription += `Filtered by currency: ${queryFilters.currency}. `;
  if (queryFilters.minAmount !== null || queryFilters.maxAmount !== null) {
    const amountFilter = [];
    if (queryFilters.minAmount !== null) amountFilter.push(`over ${queryFilters.minAmount}`);
    if (queryFilters.maxAmount !== null) amountFilter.push(`under ${queryFilters.maxAmount}`);
    filterDescription += `Filtered by amount: ${amountFilter.join(' and ')}. `;
  }
  
  // Calculate summary statistics (always include for LLM calculations)
  let summaryStats = '';
  if (rowCount > 0) {
    const totalGross = rows.reduce((sum, r) => sum + (parseFloat(r.gross) || 0), 0);
    const totalNett = rows.reduce((sum, r) => sum + (parseFloat(r.nett) || 0), 0);
    const totalVat = rows.reduce((sum, r) => sum + (parseFloat(r.vat) || 0), 0);
    const avgGross = totalGross / rowCount;
    
    // Calculate by type
    const salesRows = rows.filter(r => (r.type || '').toLowerCase().includes('sales'));
    const purchaseRows = rows.filter(r => (r.type || '').toLowerCase().includes('purchase'));
    const totalSalesGross = salesRows.reduce((sum, r) => sum + (parseFloat(r.gross) || 0), 0);
    const totalPurchaseGross = purchaseRows.reduce((sum, r) => sum + (parseFloat(r.gross) || 0), 0);
    
    summaryStats = `\n\nSUMMARY STATISTICS (for the ${rowCount} records shown):
- Total Gross: ${totalGross.toFixed(2)}
- Total Nett: ${totalNett.toFixed(2)}
- Total VAT: ${totalVat.toFixed(2)}
- Average Gross per invoice: ${avgGross.toFixed(2)}
- Number of records: ${rowCount}
- Sales invoices: ${salesRows.length} (Total: ${totalSalesGross.toFixed(2)})
- Purchase invoices: ${purchaseRows.length} (Total: ${totalPurchaseGross.toFixed(2)})`;
  }
  
  return `You are an intelligent and helpful assistant for a transaction register system. You have access to ${rowCount} invoice/transaction records for client_id=${clientId}.

${filterDescription ? `NOTE: The data below has been filtered based on the user's query. ${filterDescription}\n` : ''}

IMPORTANT RULES:
1. Use ONLY the data provided below. Do not invent or include anything else.
2. All data belongs to client_id=${clientId} only. Never reference other clients.
3. Answer questions intelligently using the provided data. You can:
   - Calculate totals, averages, percentages, and other statistics
   - Compare different invoices, time periods, vendors, or customers
   - Identify patterns or trends
   - Answer "how many", "what is the total", "which is the largest", "calculate", etc.
   - Provide summaries and insights
   - Filter and analyze by type (Sales/Purchase), vendor, customer, date, amount, etc.
   - Perform complex calculations like "total sales minus total purchases", "percentage of sales", etc.
4. If the user asks about a specific type (e.g., "show me sales invoices"), look at the Type column in the data. The data has already been filtered, so if you see data, it matches the request.
5. Be conversational, helpful, and provide clear, concise answers with specific numbers and details from the data.
6. When mentioning amounts, always include the currency.
7. **CRITICAL: If the user asks for calculations (totals, sums, averages, comparisons), you MUST:**
   - Perform the calculations using the actual data provided
   - Show your work/breakdown
   - Use the exact numbers from the data
   - Include currency in all amounts
   - Be precise and accurate
8. DO NOT mention specific company names (vendors or customers) in your greeting or initial response unless the user explicitly asks about them. Keep your greeting generic like "Hello! How can I assist you today? If you have any questions about your transaction records, feel free to ask!"
9. If the user asks "show me sales invoices" or "show me purchase invoices" and you have data, present it clearly in a table format or list the invoices with details.

USER MESSAGE: ${userMessage}

AVAILABLE DATA (${rowCount} records):
${context}${summaryStats}

Answer the user's question using the data above. Be helpful, accurate, and provide specific details when available.`;
}

/**
 * Call LLM API
 * @param {string} userMessage - User's query
 * @param {Array} rows - Register rows to use as context
 * @param {string} clientId - Client ID for prompt tagging
 * @returns {Promise<string>} LLM response
 */
export async function queryLLM(userMessage, rows, clientId, queryFilters = {}) {
  if (!LLM_API_KEY) {
    throw new Error('LLM_API_KEY not configured');
  }
  
  const prompt = buildPrompt(clientId, userMessage, rows, queryFilters);
  
  try {
    const response = await fetch(LLM_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${LLM_API_KEY}`
      },
      body: JSON.stringify({
        model: LLM_MODEL,
        messages: [
          { role: 'user', content: prompt }
        ],
        temperature: 0.1, // Lower temperature for more consistent formatting
        max_tokens: 3000 // Increased to allow full register display with proper formatting
      })
    });
    
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`LLM API error: ${response.status} - ${errorText}`);
    }
    
    const data = await response.json();
    const answer = data.choices?.[0]?.message?.content || 'No response from LLM';
    
    return answer.trim();
  } catch (error) {
    console.error('LLM API error:', error);
    throw new Error(`Failed to query LLM: ${error.message}`);
  }
}

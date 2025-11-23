/**
 * Intelligent query parser for extracting filters from user queries
 */

/**
 * Parse date filters from user query
 * Supports: "in 2024", "from 2024-01 to 2024-12", "last month", "this year", etc.
 */
export function parseDateFilters(userMessage) {
  const message = userMessage.toLowerCase();
  let dateFrom = null;
  let dateTo = null;
  
  // Year patterns: "in 2024", "2024 invoices", "from 2024"
  const yearMatch = message.match(/(?:in|from|year|during)\s+(\d{4})/i);
  if (yearMatch) {
    const year = yearMatch[1];
    dateFrom = `${year}-01-01`;
    dateTo = `${year}-12-31`;
  }
  
  // Month patterns: "in January", "January 2024", "Jan 2024"
  const monthNames = ['january', 'february', 'march', 'april', 'may', 'june',
    'july', 'august', 'september', 'october', 'november', 'december'];
  const monthAbbr = ['jan', 'feb', 'mar', 'apr', 'may', 'jun',
    'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  
  for (let i = 0; i < monthNames.length; i++) {
    const monthPattern = new RegExp(`(?:in|during|from)\\s+(${monthNames[i]}|${monthAbbr[i]})\\s*(\\d{4})?`, 'i');
    const monthMatch = message.match(monthPattern);
    if (monthMatch) {
      const monthNum = String(i + 1).padStart(2, '0');
      const year = monthMatch[2] || new Date().getFullYear();
      dateFrom = `${year}-${monthNum}-01`;
      // Get last day of month
      const lastDay = new Date(year, i + 1, 0).getDate();
      dateTo = `${year}-${monthNum}-${lastDay}`;
      break;
    }
  }
  
  // Date range: "from 2024-01-01 to 2024-12-31"
  const rangeMatch = message.match(/from\s+(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})/i);
  if (rangeMatch) {
    dateFrom = rangeMatch[1];
    dateTo = rangeMatch[2];
  }
  
  // Relative dates: "last month", "this year", "last year"
  if (message.includes('last month')) {
    const now = new Date();
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastDay = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    dateFrom = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, '0')}-01`;
    dateTo = `${lastMonth.getFullYear()}-${String(lastMonth.getMonth() + 1).padStart(2, '0')}-${lastDay}`;
  } else if (message.includes('this year')) {
    const year = new Date().getFullYear();
    dateFrom = `${year}-01-01`;
    dateTo = `${year}-12-31`;
  } else if (message.includes('last year')) {
    const year = new Date().getFullYear() - 1;
    dateFrom = `${year}-01-01`;
    dateTo = `${year}-12-31`;
  }
  
  return { dateFrom, dateTo };
}

/**
 * Extract vendor name from query
 * Looks for patterns like "from Google", "Google invoices", "vendor: Google"
 */
export function parseVendorFilter(userMessage) {
  const message = userMessage.toLowerCase();
  
  // Common patterns
  const patterns = [
    /(?:from|vendor|supplier)\s+([A-Z][A-Za-z\s&.]+?)(?:\s+invoice|\s+invoices|$|,)/i,
    /invoices?\s+(?:from|by)\s+([A-Z][A-Za-z\s&.]+?)(?:\s+invoice|\s+invoices|$|,)/i,
    /([A-Z][A-Za-z\s&.]+?)\s+invoices?/i
  ];
  
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match && match[1]) {
      const vendor = match[1].trim();
      // Filter out common words that aren't vendor names
      if (!['sales', 'purchase', 'all', 'the', 'my', 'our'].includes(vendor.toLowerCase())) {
        return vendor;
      }
    }
  }
  
  return null;
}

/**
 * Extract customer name from query
 */
export function parseCustomerFilter(userMessage) {
  const message = userMessage.toLowerCase();
  
  const patterns = [
    /(?:to|customer|client)\s+([A-Z][A-Za-z\s&.]+?)(?:\s+invoice|\s+invoices|$|,)/i,
    /invoices?\s+(?:to|for)\s+([A-Z][A-Za-z\s&.]+?)(?:\s+invoice|\s+invoices|$|,)/i
  ];
  
  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match && match[1]) {
      const customer = match[1].trim();
      if (!['sales', 'purchase', 'all', 'the', 'my', 'our'].includes(customer.toLowerCase())) {
        return customer;
      }
    }
  }
  
  return null;
}

/**
 * Extract amount filters: "over 1000", "under 500", "between 100 and 500"
 */
export function parseAmountFilters(userMessage) {
  const message = userMessage.toLowerCase();
  let minAmount = null;
  let maxAmount = null;
  
  // "over 1000", "more than 1000", "above 1000"
  const overMatch = message.match(/(?:over|more than|above|greater than)\s+(\d+(?:\.\d+)?)/i);
  if (overMatch) {
    minAmount = parseFloat(overMatch[1]);
  }
  
  // "under 500", "less than 500", "below 500"
  const underMatch = message.match(/(?:under|less than|below|smaller than)\s+(\d+(?:\.\d+)?)/i);
  if (underMatch) {
    maxAmount = parseFloat(underMatch[1]);
  }
  
  // "between 100 and 500"
  const betweenMatch = message.match(/between\s+(\d+(?:\.\d+)?)\s+and\s+(\d+(?:\.\d+)?)/i);
  if (betweenMatch) {
    minAmount = parseFloat(betweenMatch[1]);
    maxAmount = parseFloat(betweenMatch[2]);
  }
  
  return { minAmount, maxAmount };
}

/**
 * Extract currency filter
 */
export function parseCurrencyFilter(userMessage) {
  const message = userMessage.toLowerCase();
  const currencies = ['usd', 'eur', 'gbp', 'inr', 'cad', 'aud'];
  
  for (const currency of currencies) {
    if (message.includes(currency)) {
      return currency.toUpperCase();
    }
  }
  
  return null;
}

/**
 * Main query parser - extracts all filters from user message
 */
export function parseQuery(userMessage) {
  const dateFilters = parseDateFilters(userMessage);
  const vendor = parseVendorFilter(userMessage);
  const customer = parseCustomerFilter(userMessage);
  const amountFilters = parseAmountFilters(userMessage);
  const currency = parseCurrencyFilter(userMessage);
  
  // Detect invoice type
  const messageLower = userMessage.toLowerCase();
  let type = null;
  if (messageLower.includes('sales') || messageLower.includes('sale')) {
    type = 'Sales';
  } else if (messageLower.includes('purchase') || messageLower.includes('purchases') || messageLower.includes('buy')) {
    type = 'Purchase';
  }
  
  // Detect if user wants to see table
  // If they say "show me X invoices" or "display X", they want to see the data
  const showRegisterKeywords = ['show', 'display', 'list', 'all', 'register', 'transaction'];
  const wantsToSeeRegister = showRegisterKeywords.some(keyword => 
    messageLower.includes(keyword)
  ) || messageLower.includes('invoice'); // "show me invoices" or "sales invoices" should show table
  
  // Extract invoice number
  const invoiceMatch = userMessage.match(/invoice\s+(?:number|#)?\s*([A-Z0-9\-]+)/i);
  const invoiceNumber = invoiceMatch ? invoiceMatch[1] : null;
  
  return {
    ...dateFilters,
    vendor,
    customer,
    ...amountFilters,
    currency,
    type,
    wantsToSeeRegister,
    invoiceNumber
  };
}
# Register Chatbot - Supabase + Node.js + React

A secure, production-ready chatbot that answers questions about invoice register data using Supabase Auth, Row Level Security (RLS), and LLM integration.

## 🏗️ Architecture

```
┌─────────────┐      ┌──────────────┐      ┌─────────────┐
│   React     │─────▶│  Node.js     │─────▶│  Supabase   │
│  Frontend   │ JWT  │   Express    │      │  Postgres   │
│             │◀─────│   Backend    │◀─────│  + RLS      │
└─────────────┘      └──────────────┘      └─────────────┘
                            │
                            ▼
                     ┌──────────────┐
                     │  LLM API     │
                     │  (OpenAI)    │
                     └──────────────┘
```

## 📁 Project Structure

```
chatbot-1/
├── db/
│   └── migrations/
│       ├── 001_create_register_and_trigger.sql
│       └── 002_create_user_clients_and_rls.sql
├── server/
│   ├── index.js              # Express server
│   ├── supabaseClient.js     # Supabase client & auth
│   ├── llmClient.js          # LLM integration
│   ├── routes/
│   │   └── chat.js           # Chat API routes
│   ├── package.json
│   └── .env.example
├── web/
│   ├── src/
│   │   ├── App.jsx            # Main React component
│   │   ├── App.css
│   │   ├── main.jsx
│   │   └── index.css
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
├── tests/
│   └── run_tests.js           # Test script
└── README.md
```

## 🚀 Quick Start

### Prerequisites

- Node.js 18+ and npm
- Supabase project with Auth enabled
- OpenAI API key (or compatible LLM API)
- PostgreSQL access (via Supabase)

### Step 1: Database Setup

1. **Open Supabase SQL Editor:**
   - Go to: https://supabase.com/dashboard/project/YOUR_PROJECT/sql

2. **Run Migration 001:**
   - Copy contents of `db/migrations/001_create_register_and_trigger.sql`
   - Paste and run in SQL Editor
   - This creates: `register`, `vat_trigger`, `vat_failures` tables, trigger function, and trigger

3. **Run Migration 002:**
   - Copy contents of `db/migrations/002_create_user_clients_and_rls.sql`
   - Paste and run in SQL Editor
   - This creates: RLS policies

4. **Run Migration 007:**
   - Copy contents of `db/migrations/007_create_user_profiles.sql`
   - Paste and run in SQL Editor
   - This creates: `user_profiles` table for user_id -> client_id mapping

5. **Verify tables created:**
   ```sql
   SELECT table_name FROM information_schema.tables 
   WHERE table_schema = 'public' 
   AND table_name IN ('register', 'vat_trigger', 'user_profiles', 'vat_failures');
   ```

### Step 2: Backend Setup

1. **Navigate to server directory:**
   ```bash
   cd server
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Create `.env` file:**
   ```bash
   cp .env.example .env
   ```

4. **Fill in `.env` with your credentials:**
   ```env
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
   SUPABASE_ANON_KEY=your-anon-key
   LLM_API_KEY=your-openai-api-key
   LLM_API_URL=https://api.openai.com/v1/chat/completions
   LLM_MODEL=gpt-4o-mini
   PORT=3000
   NODE_ENV=development
   ```

   **Where to find these:**
   - `SUPABASE_URL`: Project Settings → API → Project URL
   - `SUPABASE_SERVICE_ROLE_KEY`: Project Settings → API → Service Role Key (keep secret!)
   - `SUPABASE_ANON_KEY`: Project Settings → API → anon public key
   - `LLM_API_KEY`: OpenAI Dashboard → API Keys

5. **Start the server:**
   ```bash
   npm start
   # Or for development with auto-reload:
   npm run dev
   ```

   Server runs on `http://localhost:3000`

### Step 3: Frontend Setup

1. **Navigate to web directory:**
   ```bash
   cd web
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Create `.env` file (optional, for custom URLs):**
   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   VITE_API_URL=http://localhost:3000
   ```

4. **Start development server:**
   ```bash
   npm run dev
   ```

   Frontend runs on `http://localhost:5173`

### Step 4: Create Test User

1. **In Supabase Dashboard:**
   - Go to Authentication → Users
   - Click "Add user" or use your existing user
   - Note the user's UUID (you'll need it)

2. **Map user to client_id in user_profiles:**
   ```sql
   -- Get your user UUID from auth.users table
   SELECT id, email FROM auth.users WHERE email = 'your-email@example.com';
   
   -- Insert mapping (replace with actual UUID and client_id)
   INSERT INTO public.user_profiles (user_id, client_id)
   VALUES ('YOUR_USER_UUID', 'dutchfoodsolutions');
   
   -- Verify mapping
   SELECT * FROM public.user_profiles WHERE user_id = 'YOUR_USER_UUID';
   ```
   
   **Important:** The `client_id` must match the `client_id` in your `register` table. 
   The trigger creates `client_id` by slugifying `company_name` from `vat_trigger`.

3. **Insert test data (optional):**
   ```sql
   -- Insert a vat_trigger row (trigger will populate register)
   INSERT INTO public.vat_trigger (user_id, company_name, api_response)
   VALUES (
     'YOUR_USER_UUID',
     'Test Company',
     '{
       "results": [
         {
           "invoice_number": "INV-001",
           "invoice_date": "2025-01-15",
           "vendor_name": "Test Vendor",
           "customer_name": "Test Customer",
           "type": "Sales",
           "currency": "EUR",
           "gross": "1000.00",
           "vat_pct": "21",
           "vat_category": "Standard"
         }
       ]
     }'::jsonb
   );
   ```

## 🧪 Testing

### Run Automated Tests

1. **Set test user credentials in `server/.env`:**
   ```env
   TEST_USER_EMAIL=test@example.com
   TEST_USER_PASSWORD=your-password
   TEST_USER_ID=user-uuid-here
   ```

2. **Ensure backend is running:**
   ```bash
   cd server
   npm start
   ```

3. **Run tests:**
   ```bash
   node tests/run_tests.js
   ```

### Manual Testing

1. **Test health endpoint:**
   ```bash
   curl http://localhost:3000/health
   ```

2. **Get JWT token:**
   ```javascript
   // In browser console or Node.js
   const { createClient } = require('@supabase/supabase-js');
   const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
   const { data } = await supabase.auth.signInWithPassword({
     email: 'your-email@example.com',
     password: 'your-password'
   });
   console.log(data.session.access_token);
   ```

3. **Test chat endpoint:**
   ```bash
   curl -X POST http://localhost:3000/api/chat \
     -H "Authorization: Bearer YOUR_JWT_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"query": "What invoices do I have?", "limit": 10}'
   ```

## 📊 Database Queries for Verification

```sql
-- Check register rows
SELECT COUNT(*) FROM public.register;

-- Check for missing data
SELECT COUNT(*) FILTER (WHERE invoice_number IS NULL OR invoice_date IS NULL) 
FROM public.register;

-- View recent register entries
SELECT id, client_id, invoice_number, invoice_date, vendor_name, gross, currency
FROM public.register
ORDER BY created_at DESC
LIMIT 10;

-- Check vat_failures (parsing errors)
SELECT * FROM public.vat_failures
ORDER BY created_at DESC
LIMIT 10;

-- Verify user-client mappings
SELECT * FROM public.user_profiles;

-- Check which client_ids exist in register
SELECT DISTINCT client_id FROM public.register;
```

## 🔐 Security Features

- ✅ **JWT Authentication**: All API endpoints require valid Supabase JWT
- ✅ **Row Level Security (RLS)**: Database-level access control
- ✅ **Service Key Protection**: Service key only on server, never in frontend
- ✅ **Input Validation**: All user inputs validated and sanitized
- ✅ **RLS Policies**: Users can only access their own client data

## 🎯 API Endpoints

### `POST /api/chat`

Query the register using natural language.

**Headers:**
- `Authorization: Bearer <jwt-token>`
- `Content-Type: application/json`

**Body:**
```json
{
  "query": "What invoices were issued in May 2025?",
  "limit": 50,
  "filters": {
    "type": "Sales",
    "fromDate": "2025-05-01",
    "toDate": "2025-05-31"
  }
}
```

**Response:**
```json
{
  "answer": "In May 2025, you had 2 invoices...",
  "sourceRowIds": [1, 2, 3],
  "clientIds": ["testcompany"],
  "rowsUsed": 2,
  "timestamp": "2025-01-20T10:00:00.000Z"
}
```

### `GET /health`

Health check endpoint (no auth required).

## 🔧 Configuration

### Environment Variables

**Server (`server/.env`):**
- `SUPABASE_URL`: Supabase project URL
- `SUPABASE_SERVICE_ROLE_KEY`: Service role key (server only!)
- `SUPABASE_ANON_KEY`: Anon key (for token verification)
- `LLM_API_KEY`: OpenAI API key
- `LLM_API_URL`: LLM API endpoint
- `LLM_MODEL`: Model name (e.g., `gpt-4o-mini`)
- `PORT`: Server port (default: 3000)

**Frontend (`web/.env`):**
- `VITE_SUPABASE_URL`: Supabase project URL
- `VITE_SUPABASE_ANON_KEY`: Anon key
- `VITE_API_URL`: Backend API URL

## 📝 How It Works

1. **Data Ingestion:**
   - `vat_trigger` table receives API responses with invoice data
   - Trigger `trg_upsert_register_from_vt` fires on insert/update
   - Function `upsert_register_from_vat_trigger()` parses and upserts to `register`

2. **User Authentication:**
   - Frontend authenticates with Supabase Auth
   - JWT token sent to backend with each request
   - Backend verifies token and extracts user ID

3. **Client Mapping:**
   - User → client_id via `user_profiles` table (user_id -> client_id)
   - Server always filters register queries by `client_id` for strict isolation
   - RLS policies enforce access control at database level

4. **Query Processing:**
   - User sends natural language query
   - Backend fetches relevant register rows for user's clients
   - Context sent to LLM with system prompt
   - LLM returns answer with source row IDs

## 🚨 Troubleshooting

**"Missing Authorization header"**
→ Ensure JWT token is sent in `Authorization: Bearer <token>` header

**"User has no client access" or "client_id not found for user"**
→ Add user to `user_profiles` table:
   ```sql
   INSERT INTO public.user_profiles (user_id, client_id)
   VALUES ('USER_UUID', 'client_id_from_register_table');
   ```

**"No register data available"**
→ Insert test data into `vat_trigger` table (trigger will populate `register`)

**"LLM API error"**
→ Check `LLM_API_KEY` is set correctly and API is accessible

**RLS blocking queries**
→ Verify RLS policies are created and user has proper access

## 🔮 Future Enhancements

- [ ] Semantic search with embeddings (pgvector)
- [ ] Chat history storage
- [ ] Rate limiting
- [ ] Caching for frequent queries
- [ ] Support for multiple LLM providers
- [ ] Admin dashboard
- [ ] Export functionality

## 📄 License

MIT

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

---

**Built with:** Supabase, Node.js, Express, React, OpenAI


/**
 * Main React component for Register Chatbot
 * Handles authentication and chat interface
 */

import { useState, useEffect } from 'react';
import { createClient } from '@supabase/supabase-js';
import ReactMarkdown from 'react-markdown';
import './App.css';

// Initialize Supabase client
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://jdftjmzcvdnxfgxcgthg.supabase.co';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpkZnRqbXpjdmRueGZneGNndGhnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDI1MzM2NDgsImV4cCI6MjA1ODEwOTY0OH0.RMmM4DInCRNH4eQ4iEMM90z57ncKo9ZXo6HStzfn8pM';
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [query, setQuery] = useState('');
  const [messages, setMessages] = useState([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  // Check for existing session on mount
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setLoading(false);
    });

    // Listen for auth changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Handle login
  const handleLogin = async (e) => {
    e.preventDefault();
    setError(null);
    
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) throw error;
      setSession(data.session);
    } catch (error) {
      setError(error.message);
    }
  };

  // Handle logout
  const handleLogout = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setMessages([]);
  };

  // Handle chat query
  const handleSendQuery = async (e) => {
    e.preventDefault();
    if (!query.trim() || sending) return;

    const userMessage = query.trim();
    setQuery('');
    setSending(true);
    setError(null);

    // Add user message to chat
    const newMessages = [...messages, { role: 'user', content: userMessage }];
    setMessages(newMessages);

    try {
      // Get JWT token from session
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        throw new Error('Not authenticated');
      }

      // Debug: Log user info
      console.log('[Frontend] 🔍 User session info:', {
        user_id: session.user?.id,
        email: session.user?.email,
        token_preview: session.access_token?.substring(0, 20) + '...'
      });

      // Prepare request body
      const requestBody = {
        query: userMessage,
        limit: 500
      };

      console.log('[Frontend] Sending request:', { 
        url: `${API_URL}/api/chat`,
        body: requestBody,
        user_id: session.user?.id,
        email: session.user?.email
      });

      // Call API
      const response = await fetch(`${API_URL}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        let errorData;
        try {
          errorData = await response.json();
        } catch (e) {
          errorData = { error: `HTTP ${response.status}: ${response.statusText}` };
        }
        throw new Error(errorData.error || errorData.message || `HTTP ${response.status}`);
      }

      const data = await response.json();

      // Add assistant response to chat
      setMessages([
        ...newMessages,
        {
          role: 'assistant',
          content: data.answer || data.reply,
          sourceRowIds: data.sourceRowIds || data.source_rows,
          rowsUsed: data.rowsUsed,
          isHtmlTable: data.isHtmlTable || false,
        },
      ]);
    } catch (error) {
      const errorMessage = error.message || 'An unknown error occurred';
      setError(errorMessage);
      setMessages([
        ...newMessages,
        {
          role: 'error',
          content: `Error: ${errorMessage}`,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <div className="app">
        <div className="container">Loading...</div>
      </div>
    );
  }

  // Login screen
  if (!session) {
    return (
      <div className="app">
        <div className="container">
          <div className="login-card">
            <h1>Register Chatbot</h1>
            <p>Sign in to query your invoice register</p>
            
            {error && <div className="error-message">{error}</div>}
            
            <form onSubmit={handleLogin}>
              <input
                type="email"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button type="submit">Sign In</button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // Chat interface
  return (
    <div className="app">
      <div className="header">
        <h1>Register Chatbot</h1>
        <div className="user-info">
          <span>{session.user.email}</span>
          <button onClick={handleLogout} className="logout-btn">Logout</button>
        </div>
      </div>

      <div className="chat-container">
        <div className="messages">
          {messages.length === 0 && (
            <div className="welcome-message">
              <p>👋 Welcome! Ask me questions about your invoice register.</p>
              <p className="examples">
                Try: "What invoices were issued in May 2025?" or "Show me all sales invoices"
              </p>
            </div>
          )}

          {messages.map((msg, idx) => (
            <div key={idx} className={`message ${msg.role}`}>
              <div className="message-content">
                {msg.role === 'user' && <strong>You:</strong>}
                {msg.role === 'assistant' && <strong>Assistant:</strong>}
                {msg.role === 'error' && <strong>Error:</strong>}
                <div className="message-text">
                  {msg.role === 'assistant' ? (
                    msg.isHtmlTable ? (
                      <>
                        <p>{msg.content.split('\n\n')[0]}</p>
                        <div dangerouslySetInnerHTML={{ __html: msg.content.split('\n\n').slice(1).join('\n\n') }} />
                      </>
                    ) : (
                      <ReactMarkdown 
                        components={{
                          table: ({node, ...props}) => (
                            <div className="table-wrapper">
                              <table {...props} />
                            </div>
                          )
                        }}
                      >
                        {msg.content}
                      </ReactMarkdown>
                    )
                  ) : (
                    msg.content
                  )}
                </div>
                
                {msg.role === 'assistant' && msg.sourceRowIds && msg.sourceRowIds.length > 0 && (
                  <details className="source-details">
                    <summary>Source Rows ({msg.rowsUsed || msg.sourceRowIds.length})</summary>
                    <div className="source-ids">
                      Row IDs: {msg.sourceRowIds.join(', ')}
                    </div>
                  </details>
                )}
              </div>
            </div>
          ))}

          {sending && (
            <div className="message assistant">
              <div className="message-content">
                <strong>Assistant:</strong>
                <div className="message-text">Thinking...</div>
              </div>
            </div>
          )}
        </div>

        <form onSubmit={handleSendQuery} className="chat-input-form">
          {error && <div className="error-message">{error}</div>}
          <div className="input-group">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask a question about your register..."
              disabled={sending}
            />
            <button type="submit" disabled={sending || !query.trim()}>
              Send
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default App;


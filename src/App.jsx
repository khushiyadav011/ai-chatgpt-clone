import { useState, useEffect, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import './App.css'
import AuthScreen from './AuthScreen'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism'

// Backend ka address
const API_URL = 'http://localhost:5000'

// Welcome screen par dikhne wale suggestions
const SUGGESTIONS = [
  'Explain React hooks in simple words',
  'Write a JavaScript function to reverse a string',
  'Give me tips to crack a coding interview',
  'Explain the difference between SQL and NoSQL',
]

// Message ko backend ke format mein badalne ka helper
const toHistory = (m) => ({ role: m.role, text: m.text })

// ---------- Copy button (used for code and message copy) ----------
function CopyButton({ text, label = 'Copy' }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // clipboard not allowed, do nothing
    }
  }

  return (
    <button className="copy-btn" onClick={handleCopy}>
      {copied ? '✓ Copied' : label}
    </button>
  )
}

// ---------- Code block (language name + copy button + colors) ----------
function CodeBlock({ lang, code }) {
  return (
    <div className="code-block">
      <div className="code-header">
        <span>{lang || 'code'}</span>
        <CopyButton text={code} />
      </div>
      <SyntaxHighlighter
        language={lang || 'text'}
        style={oneDark}
        codeTagProps={{ style: { background: 'transparent', textShadow: 'none' } }}
        customStyle={{
          margin: 0,
          padding: '14px',
          background: '#0d0d0d',
          fontSize: '13px',
          lineHeight: 1.6,
        }}
      >
        {code}
      </SyntaxHighlighter>
    </div>
  )
}

// ---------- Markdown renderer (AI ka answer yahan sundar dikhta hai) ----------
function Markdown({ text }) {
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children }) {
            const code = String(children).replace(/\n$/, '')
            const lang = /language-(\w+)/.exec(className || '')?.[1]
            // Agar language nahi hai aur single line hai to inline code
            if (!lang && !code.includes('\n')) {
              return <code className="inline-code">{children}</code>
            }
            return <CodeBlock lang={lang} code={code} />
          },
          pre({ children }) {
            return <>{children}</>
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}

function App() {
  // ---------- States ----------
  // Saari chats localStorage se load hoti hain, taaki refresh par na jaye
  // Chats are loaded from MongoDB (see the useEffect below)
  const [chats, setChats] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [showSearch, setShowSearch] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [editIndex, setEditIndex] = useState(null)
  const [editText, setEditText] = useState('')
    const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark') 
    
  // Login info is remembered in the browser, so refresh does not log out
  const [token, setToken] = useState(() => localStorage.getItem('token') || '')
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('user'))
    } catch {
      return null
    }
  })

  // Headers for every request that needs login
  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }

  // Called by AuthScreen after a successful login or signup
  const handleAuth = (newToken, newUser) => {
    localStorage.setItem('token', newToken)
    localStorage.setItem('user', JSON.stringify(newUser))
    setToken(newToken)
    setUser(newUser)
  }

  const logout = () => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    setToken('')
    setUser(null)
    setChats([])
    setActiveId(null)
  }

  const abortRef = useRef(null) // Stop button ke liye
  const bottomRef = useRef(null) // auto scroll ke liye
  const textareaRef = useRef(null)
    const fileRef = useRef(null) // hidden file input
  const [image, setImage] = useState(null) // selected image as a data URL
    
  

    const recorderRef = useRef(null) // audio recorder
  const chunksRef = useRef([]) // recorded audio pieces
  const cancelRef = useRef(false) // true if the recording should be thrown away
  const [listening, setListening] = useState(false) // true while recording
  const [transcribing, setTranscribing] = useState(false) // true while converting to text

  // Active chat aur uske messages
  const activeChat = chats.find((c) => c.id === activeId)
  const messages = activeChat ? activeChat.messages : []

  // ---------- Effects ----------
  // Load the logged-in user's chats from MongoDB
  useEffect(() => {
    if (!token) return

    fetch(`${API_URL}/chats`, { headers: authHeaders })
      .then(async (res) => {
        if (res.status === 401) {
          logout() // token expired or invalid
          return []
        }
        return res.json()
      })
      .then((data) =>
        setChats(
          Array.isArray(data)
            ? data.map((c) => ({ id: c._id, title: c.title, messages: c.messages }))
            : []
        )
      )
      .catch(() => {})
  }, [token])
    // Theme badalte hi page par lagao aur save karo
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('theme', theme)
  }, [theme])

  // Naya message aate hi neeche scroll karo
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // Message send hone ke baad textarea ki height wapas chhoti karo
  useEffect(() => {
    if (question === '' && textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
  }, [question])

  // ---------- Helpers ----------
  // Kisi ek chat ko update karne ka helper
  const updateChat = (id, updater) => {
    setChats((prev) => prev.map((c) => (c.id === id ? updater(c) : c)))
  }

  // Last (assistant) message ka text update karo (streaming ke time)
  const setLastText = (chatId, text) => {
    updateChat(chatId, (c) => {
      const msgs = [...c.messages]
      msgs[msgs.length - 1] = { ...msgs[msgs.length - 1], text }
      return { ...c, messages: msgs }
    })
  }

    // Save the full message list of a chat to MongoDB
  const saveMessages = (chatId, msgs) => {
    fetch(`${API_URL}/chats/${chatId}`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ messages: msgs }),
    }).catch(() => {})
  }

    // Ask the AI for a short title, then show it in the sidebar and save it to MongoDB
  const generateTitle = async (chatId, questionText, answerText) => {
    try {
      const res = await fetch(`${API_URL}/generate-title`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ question: questionText, answer: answerText }),
      })
      const data = await res.json()
      if (!res.ok || !data.title) return

      updateChat(chatId, (c) => ({ ...c, title: data.title }))

      fetch(`${API_URL}/chats/${chatId}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ title: data.title }),
      }).catch(() => {})
    } catch {
      // if title generation fails, the old title (first message) stays
    }
  }

    const streamReply = async (chatId, history, questionText, baseMessages, imageUrl = '') => {
    setLoading(true)
    const controller = new AbortController()
    abortRef.current = controller
    let full = ''

    // Add an empty assistant message first, text is filled while streaming
    updateChat(chatId, (c) => ({
      ...c,
      messages: [...c.messages, { role: 'assistant', text: '' }],
    }))

    try {
      const response = await fetch(`${API_URL}/ask-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: questionText,
          history,
          // data URL looks like: data:image/png;base64,XXXX
          image: imageUrl
            ? {
                mimeType: imageUrl.slice(5, imageUrl.indexOf(';')),
                data: imageUrl.split(',')[1],
              }
            : null,
        }),
        signal: controller.signal,
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.error || 'Something went wrong')
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        full += decoder.decode(value, { stream: true })
        setLastText(chatId, full)
      }
    } catch (error) {
      // AbortError comes from the Stop button, no need to show it
      if (error.name !== 'AbortError') {
        setLastText(chatId, `⚠️ ${error.message}`)
      }
    } finally {
      setLoading(false)
      abortRef.current = null

      // Save the conversation to MongoDB (partial answer is saved if stopped)
      const finalMessages = full
        ? [...baseMessages, { role: 'assistant', text: full }]
        : baseMessages
      saveMessages(chatId, finalMessages)

      // First answer of a chat: ask the AI for a short smart title
      if (full && baseMessages.length === 1) {
        generateTitle(chatId, questionText, full)
      }
    }
  }

  // ---------- Message bhejna ----------
    const askQuestion = async (customText) => {
    const typed = (customText ?? question).trim()
    if ((!typed && !image) || loading) return

    // If only an image is sent, use a default question
    const text = typed || 'What is in this image?'
    const sentImage = image || ''
    const history = messages.map(toHistory)
    const userMsg = { role: 'user', text, image: sentImage }
    const baseMessages = [...messages, userMsg]
    let chatId = activeId

    setQuestion('')
    setImage(null)

    // If the mic is still recording, throw that recording away
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      cancelRef.current = true
      recorderRef.current.stop()
    }

    if (!chatId) {
      // New chat: create it in MongoDB first, title = first message
      try {
        const res = await fetch(`${API_URL}/chats`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ title: text.slice(0, 40), messages: [userMsg] }),
        })
        const saved = await res.json()
        chatId = saved._id
        setChats((prev) => [
          { id: chatId, title: saved.title, messages: [userMsg] },
          ...prev,
        ])
        setActiveId(chatId)
      } catch {
        alert('Could not reach the backend or database')
        return
      }
    } else {
      updateChat(chatId, (c) => ({ ...c, messages: [...c.messages, userMsg] }))
    }

    streamReply(chatId, history, text, baseMessages, sentImage)
  }

  // ---------- Stop generating ----------
  const stopGenerating = () => {
    abortRef.current?.abort()
  }

  // ---------- Regenerate (last answer dobara banao) ----------
  const regenerate = () => {
    if (loading || !activeChat) return
    const last = messages[messages.length - 1]
    const userMsg = messages[messages.length - 2]
    if (last?.role !== 'assistant' || !userMsg) return

    const history = messages.slice(0, -2).map(toHistory)
    updateChat(activeId, (c) => ({ ...c, messages: c.messages.slice(0, -1) }))
    streamReply(activeId, history, userMsg.text, messages.slice(0, -1), userMsg.image || '')
  }

  // ---------- Edit user message ----------
  const startEdit = (index) => {
    setEditIndex(index)
    setEditText(messages[index].text)
  }

  const saveEdit = () => {
    const text = editText.trim()
    if (!text || loading) return

    const oldImage = messages[editIndex].image || '' // keep the original image
    const history = messages.slice(0, editIndex).map(toHistory)
    const baseMessages = [
      ...messages.slice(0, editIndex),
      { role: 'user', text, image: oldImage },
    ]

    updateChat(activeId, (c) => ({ ...c, messages: baseMessages }))
    setEditIndex(null)
    streamReply(activeId, history, text, baseMessages, oldImage)
  }

  // ---------- Chat management ----------
  const newChat = () => {
    if (loading) return
    setActiveId(null)
    setQuestion('')
    setEditIndex(null)
  }

  const openChat = (id) => {
    if (loading) return
    setActiveId(id)
    setEditIndex(null)
  }

  const deleteChat = (e, id) => {
    e.stopPropagation()
    if (loading) return
    setChats((prev) => prev.filter((c) => c.id !== id))
    if (id === activeId) setActiveId(null)

    // Delete from MongoDB too
    fetch(`${API_URL}/chats/${id}`, {
      method: 'DELETE',
      headers: authHeaders,
    }).catch(() => {})
  }

  const renameChat = (e, id) => {
    e.stopPropagation()
    const current = chats.find((c) => c.id === id)
    const title = prompt('New chat name:', current.title)
    if (title && title.trim()) {
      updateChat(id, (c) => ({ ...c, title: title.trim() }))

      // Save the new title to MongoDB
      fetch(`${API_URL}/chats/${id}`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ title: title.trim() }),
      }).catch(() => {})
    }
  }

  const clearAll = () => {
    if (loading) return
    if (confirm('Delete all chats?')) {
      setChats([])
      setActiveId(null)

      // Delete everything from MongoDB too
      fetch(`${API_URL}/chats`, {
        method: 'DELETE',
        headers: authHeaders,
      }).catch(() => {})
    }
  }
    // Read the selected image file and keep it as a data URL
  const handleImage = (e) => {
    const file = e.target.files[0]
    e.target.value = '' // lets the user pick the same file again
    if (!file) return

    if (!file.type.startsWith('image/')) {
      alert('Please select an image file')
      return
    }
    if (file.size > 4 * 1024 * 1024) {
      alert('Image is too large (max 4 MB)')
      return
    }

    const reader = new FileReader()
    reader.onload = () => setImage(reader.result)
    reader.readAsDataURL(file)
  }

      // Start or stop recording. It keeps recording until the user taps the mic again.
  // The audio is sent to the backend and comes back as text (Hindi + English mix works).
  const toggleVoice = async () => {
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      alert('Voice input is not supported in this browser. Please use Chrome or Edge.')
      return
    }

    // Already recording: stop (recorder.onstop below does the rest)
    if (listening) {
      recorderRef.current?.stop()
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      chunksRef.current = []
      cancelRef.current = false

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop()) // turn the mic off
        setListening(false)
        if (cancelRef.current) return

        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        })
        if (blob.size < 1000) return // nothing was recorded

        setTranscribing(true)
        try {
          // Convert the audio to base64
          const dataUrl = await new Promise((resolve) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result)
            reader.readAsDataURL(blob)
          })

          const res = await fetch(`${API_URL}/transcribe`, {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              audio: {
                mimeType: (blob.type || 'audio/webm').split(';')[0],
                data: dataUrl.split(',')[1],
              },
            }),
          })
          const data = await res.json()
          if (!res.ok) throw new Error(data.error || 'Voice to text failed')

          // Add the spoken words after any text that is already typed
          if (data.text) {
            setQuestion((prev) => (prev.trim() ? prev.trim() + ' ' : '') + data.text)
          }
        } catch (err) {
          alert(err.message === 'Failed to fetch' ? 'Cannot reach the backend' : err.message)
        } finally {
          setTranscribing(false)
        }
      }

      recorderRef.current = recorder
      recorder.start()
      setListening(true)
    } catch {
      alert('Microphone permission is blocked. Allow it from the lock icon in the address bar.')
    }
  }

    // ---------- Like / Dislike / Share ----------
  // Like or dislike an AI answer. Tapping the same button again removes it.
  const setFeedback = (index, value) => {
    if (loading || !activeId) return

    const current = messages[index].feedback || ''
    const next = current === value ? '' : value
    const newMessages = messages.map((m, i) =>
      i === index ? { ...m, feedback: next } : m
    )

    updateChat(activeId, (c) => ({ ...c, messages: newMessages }))
    saveMessages(activeId, newMessages) // save to MongoDB
  }

  // Share an answer: share menu on phones, copy to clipboard on computers
  const shareMessage = async (text) => {
    try {
      if (navigator.share) {
        await navigator.share({ text })
      } else {
        await navigator.clipboard.writeText(text)
        alert('Answer copied. You can paste it anywhere to share.')
      }
    } catch {
      // the user closed the share menu, do nothing
    }
  }
  // ---------- Input handling ----------
  const handleKeyDown = (e) => {
    // Enter = send, Shift+Enter = nayi line
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      askQuestion()
    }
  }

  const handleInput = (e) => {
    setQuestion(e.target.value)
    e.target.style.height = 'auto'
    e.target.style.height = Math.min(e.target.scrollHeight, 200) + 'px'
  }

  // Search ke hisab se chats filter karo
  const filteredChats = chats.filter((c) =>
    c.title.toLowerCase().includes(searchText.toLowerCase())
  )

    // Not logged in: show the login / signup screen
  if (!token) {
    return <AuthScreen onAuth={handleAuth} />
  }
  // ---------- UI ----------
  return (
    <div className="app">
      {/* ===== Sidebar ===== */}
      <aside className={`sidebar ${sidebarOpen ? '' : 'closed'}`}>
        <h2 className="logo">AI ChatGPT</h2>

        <button className="new-chat" onClick={newChat}>
          + New Chat
        </button>

        <button
          className="search-btn"
          onClick={() => {
            setShowSearch(!showSearch)
            setSearchText('')
          }}
        >
          Search
        </button>

        {showSearch && (
          <input
            className="search-input"
            placeholder="Search chats..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            autoFocus
          />
        )}

        <h3 className="recent-title">Recent Chats</h3>

        <div className="recent-list">
          {filteredChats.length === 0 && (
            <p className="no-chats">No chats found</p>
          )}

          {filteredChats.map((chat) => (
            <div
              key={chat.id}
              className={`recent-item ${chat.id === activeId ? 'active' : ''}`}
              onClick={() => openChat(chat.id)}
            >
              <span className="recent-text">{chat.title}</span>
              <span className="recent-actions">
                <button title="Rename" onClick={(e) => renameChat(e, chat.id)}>
                  ✎
                </button>
                <button title="Delete" onClick={(e) => deleteChat(e, chat.id)}>
                  🗑
                </button>
              </span>
            </div>
          ))}
        </div>

        {chats.length > 0 && (
          <button className="clear-all" onClick={clearAll}>
            Clear all chats
          </button>
        )}

        
        <button className="clear-all" onClick={logout}>
          Logout ({user?.name})
        </button>
      </aside>

      {/* ===== Main area ===== */}
      <main className="main-area">
        <header className="top-bar">
          <button
            className="toggle-btn"
            onClick={() => setSidebarOpen(!sidebarOpen)}
          >
            ☰
          </button>
          <h3>AI Assistant</h3>

                    <button
            className="theme-btn"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? '☀️ Light' : '🌙 Dark'}
          </button>
        </header>

        <section className="chat-area">
          <div className="chat-inner">
            {messages.length === 0 ? (
              <div className="welcome">
                <h1>How can I help you today?</h1>
                <p>Ask anything and get instant answers.</p>

                <div className="suggestions">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} onClick={() => askQuestion(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, index) => {
                const isLast = index === messages.length - 1

                // ----- User message -----
                if (msg.role === 'user') {
                  // Edit mode
                  if (editIndex === index) {
                    return (
                      <div key={index} className="edit-box">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          autoFocus
                        />
                        <div className="edit-actions">
                          <button onClick={() => setEditIndex(null)}>
                            Cancel
                          </button>
                          <button className="primary" onClick={saveEdit}>
                            Send
                          </button>
                        </div>
                      </div>
                    )
                  }

                  return (
                    <div key={index} className="message user">
                      {msg.image && (
                        <img className="msg-image" src={msg.image} alt="uploaded" />
                      )}
                      <div>{msg.text}</div>
                      {!loading && (
                        <button
                          className="edit-btn"
                          onClick={() => startEdit(index)}
                        >
                          ✎ Edit
                        </button>
                      )}
                    </div>
                  )
                }

                // ----- Assistant message -----
                return (
                  <div key={index} className="message assistant">
                    <div className="message-label">AI</div>

                    {msg.text === '' && loading ? (
                      <div className="typing">
                        <span></span>
                        <span></span>
                        <span></span>
                      </div>
                    ) : (
                      <Markdown text={msg.text} />
                    )}

                    {/* Streaming khatam hone par actions dikhao */}
                    {msg.text !== '' && !(loading && isLast) && (
                      <div className="msg-actions">
                        <CopyButton text={msg.text} />

                        <button
                          className={`copy-btn ${msg.feedback === 'like' ? 'active-fb' : ''}`}
                          onClick={() => setFeedback(index, 'like')}
                          title="Good answer"
                        >
                          👍
                        </button>

                        <button
                          className={`copy-btn ${msg.feedback === 'dislike' ? 'active-fb' : ''}`}
                          onClick={() => setFeedback(index, 'dislike')}
                          title="Bad answer"
                        >
                          👎
                        </button>

                        <button
                          className="copy-btn"
                          onClick={() => shareMessage(msg.text)}
                          title="Share"
                        >
                          Share
                        </button>

                        {isLast && (
                          <button className="copy-btn" onClick={regenerate}>
                            ↻ Regenerate
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })
            )}

            <div ref={bottomRef} />
          </div>
        </section>

        {/* ===== Input box ===== */}
        {/* Preview of the selected image */}
        {image && (
          <div className="image-preview">
            <img src={image} alt="preview" />
            <button onClick={() => setImage(null)} title="Remove">
              ×
            </button>
          </div>
        )}

        <div className="input-area">
          {/* Hidden file input, opened by the + button */}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={handleImage}
            style={{ display: 'none' }}
          />

          <button
            className="attach-btn"
            onClick={() => fileRef.current?.click()}
            disabled={loading}
            title="Attach image"
          >
            +
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={question}
            onChange={handleInput}
            onKeyDown={handleKeyDown}
            placeholder={
              listening
                ? 'Listening... tap the mic again to finish'
                : transcribing
                ? 'Converting voice to text...'
                : 'Message AI...'
            }
          />

          <button
            className={`mic-btn ${listening ? 'listening' : ''}`}
            onClick={toggleVoice}
            disabled={loading || transcribing}
            title={listening ? 'Stop and convert to text' : 'Voice input (Hindi / English)'}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0" />
              <line x1="12" y1="18" x2="12" y2="21" />
              <line x1="9" y1="21" x2="15" y2="21" />
            </svg>
          </button>

          {loading ? (
            <button className="stop-btn" onClick={stopGenerating} title="Stop">
              ■
            </button>
          ) : (
            <button
              onClick={() => askQuestion()}
              disabled={!question.trim() && !image}
              title="Send"
            >
              ↑
            </button>
          )}
        </div>

        <p className="footer-text">
          AI can make mistakes. Check important information.
        </p>
      </main>
    </div>
  )
}

export default App
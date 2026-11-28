import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Import base styles first (minimal, no layout conflicts)
import './index.css'
import './App.css'
// Import design system (overrides and provides all component styles)
import './styles/theme.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

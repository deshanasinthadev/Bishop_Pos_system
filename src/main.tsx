import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import './Workspace.css'
import App from './App.tsx'
import { CustomerDisplay } from './CustomerDisplay.tsx'

const isCustomerDisplay = window.location.hash.includes('customer-display')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isCustomerDisplay ? <CustomerDisplay /> : <App />}
  </StrictMode>,
)

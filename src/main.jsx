import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

const preloadRecoveryKey = `vite:preload-error:${import.meta.url}`

window.addEventListener('vite:preloadError', (event) => {
  if (window.sessionStorage.getItem(preloadRecoveryKey)) return

  event.preventDefault()
  window.sessionStorage.setItem(preloadRecoveryKey, '1')
  window.location.reload()
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

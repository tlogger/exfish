import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { prewarmGoogleMapsApi } from './utils/googleMapsLoader'
import { loadAppConfig } from './core/config/appConfigStore'

const initialConfig = loadAppConfig()
if (initialConfig.mapProvider === 'google') {
  prewarmGoogleMapsApi(initialConfig.uiLocale)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'
import { installGlobalDebugListeners } from './utils/remoteDebugLog'
import { prewarmGoogleMapsApi } from './utils/googleMapsLoader'
import { loadAppConfig } from './core/config/appConfigStore'

installGlobalDebugListeners()
const initialConfig = loadAppConfig()
document.documentElement.lang = initialConfig.uiLocale
if (initialConfig.mapProvider === 'google') {
  prewarmGoogleMapsApi(initialConfig.uiLocale)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary scope="root">
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

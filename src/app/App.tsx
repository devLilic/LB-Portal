import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import MosMappingsSettings from '../features/mos-mappings/MosMappingsSettings'
import DevGraphicPreview from '../features/ingress/DevGraphicPreview'
import OnAirPage from '../features/onair/OnAirPage'
import './App.css'
import '../features/ingress/portal-shell.css'
import '../features/mos-mappings/mos-mappings.css'
import '../features/mos-mappings/settings-compact.css'
import '../features/mos-mappings/settings-shell.css'
import '../features/mos-mappings/interactions-compact.css'
import '../features/mos-mappings/receiver-settings.css'

function App() {
  return import.meta.env.DEV && window.location.hash === '#dev-preview' ? <DevGraphicPreview /> : <PortalApp />
}

function PortalApp() {
  const [page, setPage] = useState<'settings' | 'onair'>('onair')
  const [selectedOnAirProjectId, setSelectedOnAirProjectId] = useState<string | null>(null)
  const [onAirNavHost, setOnAirNavHost] = useState<HTMLDivElement | null>(null)
  const [requestSettingsClose, setRequestSettingsClose] = useState<null | (() => void)>(null)
  const { t } = useTranslation('settings')
  const registerSettingsClose = useCallback((close: null | (() => void)) => setRequestSettingsClose(() => close), [])

  return <main className={`portal portal-${page}`}>
    <nav className="portal-nav" aria-label={t('mos.nav')}>
      <div className="portal-nav-tabs">
        <button type="button" aria-current={page === 'onair' ? 'page' : undefined} onClick={() => page === 'settings' ? requestSettingsClose?.() : setPage('onair')}>{t('onair:nav')}</button>
        <button type="button" aria-current={page === 'settings' ? 'page' : undefined} onClick={() => setPage('settings')}>{t('mos.settings')}</button>
      </div>
      <div className="portal-nav-actions" ref={setOnAirNavHost} />
    </nav>

    {page === 'settings'
      ? <MosMappingsSettings onClose={() => setPage('onair')} onRegisterClose={registerSettingsClose} />
      : <OnAirPage selectedProjectId={selectedOnAirProjectId} onSelectedProjectIdChange={setSelectedOnAirProjectId} controlsHost={onAirNavHost} />}
  </main>
}

export default App


import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import './styles/play4perks-theme.css'
import App from './App.jsx'
import './touch.css'
import { initAnalytics } from './analytics'
import config from './config'
import { watchInstall } from './installApp'
import { watchPush } from './pushApp'
import { watchLive } from './live'
import { stopBoxZoom } from './boxZoom'
import { watchPlaces } from './scrollPlace'
import { isDue as gorillaIsDue } from './gorilla/seen'
import { watchSound } from './gorilla/sound'
import { gorillaGate } from './setupRules'

stopBoxZoom()
watchPlaces()
watchSound(() => !gorillaGate.isClear() && gorillaIsDue())
initAnalytics()
watchLive()
watchInstall(config.REST_API.Customer.HomeScreen)
watchPush({ customer: config.REST_API.Customer.Push, supervisor: config.REST_API.Supervisor.Push, basic: config.REST_API.Basic.Push })

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)

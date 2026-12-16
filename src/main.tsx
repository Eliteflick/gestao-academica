import '@fontsource-variable/source-sans-3'
import '@fontsource-variable/fraunces'
import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from './contexts/Auth'
import App from './App'

const client = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } })
createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={client}><HashRouter><AuthProvider><App /></AuthProvider></HashRouter></QueryClientProvider></StrictMode>,
)

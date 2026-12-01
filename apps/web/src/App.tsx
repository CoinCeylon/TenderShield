import { BrowserRouter, Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import { Home } from './pages/Home'
import { NotFound, Portal } from './pages/Portal'

export default function App() {
  return <BrowserRouter><Routes><Route element={<Layout />}><Route index element={<Home />} /><Route path="buyer" element={<Portal role="buyer" />} /><Route path="supplier" element={<Portal role="supplier" />} /><Route path="auditor" element={<Portal role="auditor" />} /><Route path="*" element={<NotFound />} /></Route></Routes></BrowserRouter>
}

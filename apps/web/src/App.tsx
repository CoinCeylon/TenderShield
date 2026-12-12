import { BrowserRouter, Route, Routes } from 'react-router'
import { Layout } from './components/Layout'
import { WalletProvider } from './components/WalletProvider'
import { AuditorOverview, AuditorTenders } from './pages/auditor'
import { BuyerHome, DraftTender } from './pages/buyer'
import { DemoPage } from './pages/demo'
import { LiveDemonstrationPage } from './pages/demonstration'
import { Home } from './pages/Home'
import { NotFound } from './pages/Portal'
import { SupplierHome, VaultPage } from './pages/supplier'
import { TenderDetailPage } from './pages/TenderDetailPage'
import { WalletPage } from './pages/wallet'

export default function App() {
  return <WalletProvider><BrowserRouter><Routes><Route element={<Layout />}>
    <Route index element={<Home />} />
    <Route path="auditor" element={<AuditorOverview />} />
    <Route path="auditor/tenders" element={<AuditorTenders />} />
    <Route path="auditor/tenders/:contract" element={<TenderDetailPage portal="auditor" />} />
    <Route path="buyer" element={<BuyerHome />} />
    <Route path="buyer/drafts/new" element={<DraftTender />} />
    <Route path="buyer/tenders/:contract" element={<TenderDetailPage portal="buyer" />} />
    <Route path="supplier" element={<SupplierHome />} />
    <Route path="supplier/vault" element={<VaultPage />} />
    <Route path="supplier/tenders/:contract" element={<TenderDetailPage portal="supplier" />} />
    <Route path="demo" element={<DemoPage />} />
    <Route path="demonstration" element={<LiveDemonstrationPage />} />
    <Route path="wallet" element={<WalletPage />} />
    <Route path="*" element={<NotFound />} />
  </Route></Routes></BrowserRouter></WalletProvider>
}

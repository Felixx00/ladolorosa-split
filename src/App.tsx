import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { MessageScreen } from './components/ui'
import { BillPage } from './pages/BillPage'
import { EditBill } from './pages/EditBill'
import { Home } from './pages/Home'
import { NewBill } from './pages/NewBill'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/new" element={<NewBill />} />
        <Route path="/b/:id" element={<BillPage />} />
        <Route path="/b/:id/edit" element={<EditBill />} />
        <Route path="*" element={<MessageScreen title="Página no encontrada" text="Aquí no hay nada." />} />
      </Routes>
    </BrowserRouter>
  )
}

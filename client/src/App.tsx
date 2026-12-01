import { createBrowserRouter, Navigate, RouterProvider } from "react-router"
import Layout from "./components/Layout"
import { AuthProvider, useAuth } from "./context/AuthContext"
import Overview from "./pages/Overview"
import RetrieverEssentials from "./pages/RetrieverEssentials"
import AccountPage from "./pages/AccountPage"
import AdminUsers from "./pages/AdminUsers"
import AuthPage from "./pages/AuthPage"
import Uploads from "./pages/Uploads"
import Events from "./pages/Events"
import StudentEngagement from "./pages/StudentEngagement"

function FullPageMessage({ text }: { text: string }) {
  return (
    <div className="grid min-h-screen place-items-center bg-[#f8f6f2] text-xs font-semibold text-black/45">
      {text}
    </div>
  )
}

function ProtectedLayout() {
  const { user, checking } = useAuth()
  if (checking) return <FullPageMessage text="Loading your dashboard…" />
  return user ? <Layout /> : <Navigate to="/" replace />
}

/** Login / sign-up pages: skip them if already signed in. */
function PublicOnly({ mode }: { mode: "login" | "create" }) {
  const { user, checking } = useAuth()
  if (checking) return <FullPageMessage text="Loading…" />
  return user ? <Navigate to="/dashboard" replace /> : <AuthPage mode={mode} />
}

function AdminRoute() {
  const { can } = useAuth()
  return can("users:manage") ? (
    <AdminUsers />
  ) : (
    <Navigate to="/dashboard" replace />
  )
}

const router = createBrowserRouter([
  { path: "/", element: <PublicOnly mode="login" /> },
  { path: "/create-account", element: <PublicOnly mode="create" /> },
  {
    Component: ProtectedLayout,
    children: [
      { path: "/dashboard", Component: Overview },
      { path: "/retriever-essentials", Component: RetrieverEssentials },
      { path: "/account/:section", Component: AccountPage },
      { path: "/uploads", Component: Uploads },
      { path: "/events", Component: Events },
      { path: "/student-engagement", Component: StudentEngagement },
      { path: "/admin/users", Component: AdminRoute },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
])

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  )
}

import { useEffect, useState } from 'react'

const font = "'Geist Variable', Geist, system-ui, sans-serif"

// Two modals on the same route, so the overlay's view-context scoping can be
// exercised by hand: pins and annotations made on the page underneath must not
// stay on screen once a modal opens, and each modal keeps its own marks.
function Modal({ label, onClose }: { label: string; onClose: () => void }) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.45)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 1000,
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        style={{ background: '#fff', padding: 24, borderRadius: 8, minWidth: 320, fontFamily: font }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ marginTop: 0 }}>{label}</h2>
        <p>Pin or annotate something in here, then close the modal.</p>
        <button data-testid="modal-action" style={{ padding: '8px 16px' }}>
          Confirm
        </button>
        <button onClick={onClose} style={{ padding: '8px 16px', marginLeft: 8 }}>
          Close
        </button>
      </div>
    </div>
  )
}

// A hand-rolled pushState router rather than a router dependency: the point is
// to exercise `watchRoute` (pushState / popstate), which any router funnels into
// the same two APIs.
function useSandboxRoute(): [string, (to: string) => void] {
  const [path, setPath] = useState(window.location.pathname)
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const go = (to: string) => {
    window.history.pushState({}, '', to)
    setPath(to)
  }
  return [path, go]
}

function OrdersRoute() {
  const [submitted, setSubmitted] = useState<string | null>(null)
  return (
    <section style={{ display: 'grid', gap: 12, maxWidth: 360 }}>
      <h2>Orders</h2>
      <label htmlFor="order-id">Order id</label>
      <input id="order-id" data-testid="order-id" style={{ padding: 8 }} />
      <label htmlFor="shipping">Shipping</label>
      <select id="shipping" data-testid="shipping" style={{ padding: 8 }}>
        <option value="std">Standard</option>
        <option value="exp">Express</option>
      </select>
      <button
        data-testid="find-order"
        style={{ padding: '8px 16px' }}
        onClick={() => setSubmitted(new Date().toISOString())}
      >
        Find order
      </button>
      {submitted && <p data-testid="order-result">No order found.</p>}
    </section>
  )
}

export default function App() {
  const [modal, setModal] = useState<string | null>(null)
  const [path, go] = useSandboxRoute()

  return (
    <main style={{ padding: 24, fontFamily: font }}>
      <h1>Sandbox App</h1>
      <nav style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button data-testid="nav-home" style={{ padding: '6px 12px' }} onClick={() => go('/')}>
          Home
        </button>
        <button data-testid="nav-orders" style={{ padding: '6px 12px' }} onClick={() => go('/orders')}>
          Orders
        </button>
      </nav>

      {path === '/orders' ? (
        <OrdersRoute />
      ) : (
        <section style={{ display: 'flex', gap: 8 }}>
          <button data-testid="buy" style={{ padding: '8px 16px' }}>Buy now</button>
          <button data-testid="open-edit" style={{ padding: '8px 16px' }} onClick={() => setModal('Edit profile')}>
            Edit profile
          </button>
          <button data-testid="open-delete" style={{ padding: '8px 16px' }} onClick={() => setModal('Delete account')}>
            Delete account
          </button>
        </section>
      )}

      {modal && <Modal label={modal} onClose={() => setModal(null)} />}
    </main>
  )
}

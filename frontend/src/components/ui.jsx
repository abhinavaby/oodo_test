import { useEffect } from "react";
import { X } from "lucide-react";

const statusNames = {
  confirmed: "Confirmed",
  checked_in: "In session",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
  pending: "Pending",
  paid: "Paid",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
  failed: "Failed",
  active: "Live",
  inactive: "Inactive",
  in_session: "In session",
  reserved: "Reserved",
  maintenance: "Maintenance",
  closed: "Closed",
  available: "Available",
  fully_booked: "No slots",
  offline: "Unavailable",
  scheduled: "Scheduled",
  succeeded: "Succeeded",
};

export function StatusBadge({ status }) {
  return <span className={`status-badge status-${String(status).replaceAll("_", "-")}`}>{statusNames[status] || status}</span>;
}

export function PageHeading({ eyebrow, title, description, actions }) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function MetricCard({ label, value, note, icon: Icon, tone = "green" }) {
  return (
    <article className="metric-card">
      <div className={`metric-icon tone-${tone}`}><Icon size={18} /></div>
      <p className="metric-label">{label}</p>
      <strong className="metric-value">{value}</strong>
      {note && <span className="metric-note">{note}</span>}
    </article>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="empty-state">
      {Icon && <span className="empty-icon"><Icon size={20} /></span>}
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function Modal({ title, description, onClose, children, wide = false }) {
  useEffect(() => {
    function onKeyDown(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`modal-panel${wide ? " modal-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <header className="modal-heading">
          <div>
            <h2 id="modal-title">{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={18} /></button>
        </header>
        {children}
      </section>
    </div>
  );
}

export function FormField({ label, children, hint }) {
  return (
    <label className="form-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function LoadingRows({ count = 4 }) {
  return <div className="loading-rows" aria-label="Loading">{Array.from({ length: count }, (_, index) => <span key={index} />)}</div>;
}

export function Pagination({ total, page, pageSize, onChange }) {
  const pages = Math.ceil(total / pageSize);
  if (pages <= 1) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return (
    <div className="pagination">
      <span>{first}–{last} of {total}</span>
      <div>
        <button className="button button-secondary button-small" disabled={page === 1} onClick={() => onChange(page - 1)}>Previous</button>
        <span className="pagination-page">{page} / {pages}</span>
        <button className="button button-secondary button-small" disabled={page === pages} onClick={() => onChange(page + 1)}>Next</button>
      </div>
    </div>
  );
}

import { useState } from "react";
import { Modal, Form, Button, Alert, Spinner } from "react-bootstrap";
import { FiAtSign, FiMail, FiCheckCircle } from "react-icons/fi";

// ════════════════════════════════════════════════════════════════
// ResetPasswordModal — Batch 7E (email-link flow)
// ════════════════════════════════════════════════════════════════
//
// Replaces the "direct" MVP flow (anyone with a username could change
// the password — the amber disclaimer that used to live here is no
// longer needed). This modal now only REQUESTS the link:
//
//   1. The user types their email or username.
//   2. POST /api/password-recovery → the backend sends an email with a
//      signed link (expires in 1 h) to the account's address.
//   3. The link opens /reset-password?token=… (the ResetPassword.jsx
//      page), where the new password is chosen.
//
// The backend ALWAYS answers 200 whether or not the account exists
// (anti user-enumeration), so the success message is neutral on purpose.
// ════════════════════════════════════════════════════════════════

const MODAL_CSS = `
.sq-reset-modal .modal-content {
	background: var(--sq-surface);
	color: var(--sq-text);
	border: 1px solid var(--sq-line);
	border-radius: 14px;
}
.sq-reset-modal .form-control,
.sq-reset-modal .form-control:focus {
	background-color: var(--sq-bg-2) !important;
	color: var(--sq-text) !important;
	border-color: var(--sq-line) !important;
	box-shadow: none;
}
.sq-reset-modal .form-control::placeholder { color: var(--sq-muted); }
.sq-reset-modal .form-label {
	color: var(--sq-text-2);
	font-size: 0.78rem;
	text-transform: uppercase;
	letter-spacing: 0.04em;
	margin-bottom: 0.35rem;
}
.sq-reset-submit {
	background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-indigo-strong));
	border: none;
	font-weight: 600;
}
.sq-reset-submit:hover,
.sq-reset-submit:focus {
	background: linear-gradient(135deg, var(--sq-indigo-strong), var(--sq-indigo-strong));
}
`;

export const ResetPasswordModal = ({ show, onHide }) => {
	const [identifier, setIdentifier] = useState("");
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState("");
	const [done, setDone] = useState(false);

	const resetState = () => {
		setIdentifier("");
		setError("");
		setDone(false);
		setLoading(false);
	};

	const close = () => {
		resetState();
		onHide();
	};

	const handleSubmit = async (e) => {
		e.preventDefault();
		setError("");
		setLoading(true);
		try {
			const res = await fetch(
				`${import.meta.env.VITE_BACKEND_URL}/api/password-recovery`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ identifier }),
				}
			);
			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				setError(data.msg || "Could not send the reset email.");
				return;
			}
			setDone(true);
		} catch (err) {
			console.error("Password recovery error:", err);
			setError("Server error. Please try again later.");
		} finally {
			setLoading(false);
		}
	};

	return (
		<>
			<style>{MODAL_CSS}</style>
			<Modal show={show} onHide={close} centered dialogClassName="sq-reset-modal">
				<Modal.Header closeButton closeVariant="white" className="border-secondary">
					<Modal.Title>Reset your password</Modal.Title>
				</Modal.Header>
				<Modal.Body>
					{done ? (
						<div className="text-center py-2">
							<FiCheckCircle size={44} color="var(--sq-success)" className="mb-3" />
							<h5 className="mb-2">Check your inbox</h5>
							<p className="text-secondary mb-3">
								If that account exists, we've sent a reset link to its email
								address. The link is valid for <strong>1 hour</strong> — check
								your spam folder too.
							</p>
							<Button className="sq-reset-submit w-100" onClick={close}>
								Close
							</Button>
						</div>
					) : (
						<>
							{error && (
								<Alert variant="danger" onClose={() => setError("")} dismissible>
									{error}
								</Alert>
							)}
							<p className="text-secondary small">
								<FiMail className="me-1" /> Tell us your email or username and
								we'll send you a link to choose a new password.
							</p>
							<Form onSubmit={handleSubmit}>
								<Form.Group className="mb-4">
									<Form.Label>
										<FiAtSign className="me-2" /> Email or username
									</Form.Label>
									<Form.Control
										type="text"
										value={identifier}
										onChange={(e) => setIdentifier(e.target.value)}
										placeholder="alex@example.com or alexchen"
										required
										autoComplete="username"
									/>
								</Form.Group>

								<Button
									type="submit"
									className="sq-reset-submit w-100 py-2"
									disabled={loading}
								>
									{loading ? (
										<>
											<Spinner size="sm" animation="border" /> Sending...
										</>
									) : (
										"Send reset link"
									)}
								</Button>
							</Form>
						</>
					)}
				</Modal.Body>
			</Modal>
		</>
	);
};

export default ResetPasswordModal;

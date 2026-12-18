import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
	Container,
	Card,
	Form,
	Button,
	Alert,
	Spinner,
} from "react-bootstrap";
import useGlobalReducer from "../hooks/useGlobalReducer";
import { FiAtSign, FiLock, FiLogIn } from "react-icons/fi";
import logoSideQuest from "../assets/img/logoSideQuest.png";
import { ResetPasswordModal } from "../components/ResetPasswordModal";
import { setSession } from "../services/auth";

// Style coherent avec Friends / Profile / EventModal (dark mode, accents indigo)
const AUTH_CSS = `
.sq-auth-wrap {
	min-height: 100vh;
	display: flex;
	align-items: center;
	justify-content: center;
	background: radial-gradient(circle at top, var(--sq-surface) 0%, var(--sq-bg) 70%);
	padding: 4rem 1rem 2rem;
}
.sq-auth-card {
	background: var(--sq-surface);
	color: var(--sq-text);
	border: 1px solid var(--sq-line);
	border-radius: 14px;
	max-width: 420px;
	width: 100%;
	box-shadow: 0 10px 40px rgba(0,0,0,0.4);
}
.sq-auth-card .form-control,
.sq-auth-card .form-control:focus {
	background-color: var(--sq-bg-2) !important;
	color: var(--sq-text) !important;
	border-color: var(--sq-line) !important;
	box-shadow: none;
}
.sq-auth-card .form-control::placeholder { color: var(--sq-muted); }
.sq-auth-card .form-label {
	color: var(--sq-text-2);
	font-size: 0.78rem;
	text-transform: uppercase;
	letter-spacing: 0.04em;
	margin-bottom: 0.35rem;
}
.sq-auth-title {
	font-weight: 700;
	background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-grad-a));
	-webkit-background-clip: text;
	-webkit-text-fill-color: transparent;
	background-clip: text;
}
.sq-auth-submit {
	background: linear-gradient(135deg, var(--sq-grad-b), var(--sq-indigo-strong));
	border: none;
	font-weight: 600;
}
.sq-auth-submit:hover,
.sq-auth-submit:focus {
	background: linear-gradient(135deg, var(--sq-indigo-strong), var(--sq-indigo-strong));
}
.sq-auth-link {
	color: var(--sq-indigo);
	text-decoration: none;
	font-weight: 600;
}
.sq-auth-link:hover { color: var(--sq-pink); }
`;

// Batch 7D — the JWT now arrives in an httpOnly cookie (the backend's
// Set-Cookie, managed by the browser): NO token is persisted here.
// setSession stores only the user (UI data) and the csrf_token
// (double-submit anti-CSRF, useless without the cookie). The `token`
// the backend still returns in the body is for Postman/API clients
// and is ignored on purpose.

export const Login = () => {
	const navigate = useNavigate();
	const { dispatch } = useGlobalReducer();

	// Batch 7E — the email verification link redirects here with
	// ?verified=1 (ok) or ?verified=0 (invalid/expired token).
	const [searchParams] = useSearchParams();
	const verified = searchParams.get("verified");

	const [identifier, setIdentifier] = useState("");
	const [showReset, setShowReset] = useState(false);
	const [password, setPassword] = useState("");
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState("");

	const handleLogin = async (e) => {
		e.preventDefault();
		setError("");
		setLoading(true);

		try {
			const response = await fetch(`${import.meta.env.VITE_BACKEND_URL}/api/login`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				// Backend accepts identifier|email|username — `identifier`
				// is the cleanest because it covers both cases.
				body: JSON.stringify({ identifier, password }),
			});

			const data = await response.json().catch(() => ({}));

			if (!response.ok) {
				setError(data.msg || "Login error");
				return;
			}

			// Guard: refuse to persist incomplete responses. Without this an
			// unexpected payload (e.g. backend hiccup) would write the literal
			// string "undefined" to localStorage and break the next boot.
			if (!data.user || typeof data.user !== "object") {
				setError("Invalid response from server (missing user)");
				return;
			}

			// Batch 7D — the browser has already stored the httpOnly
			// cookie (the patched fetch sends credentials: "include").
			setSession(data.user, data.csrf_token);
			dispatch({ type: "set_user", payload: data.user });
			navigate("/app");
		} catch (err) {
			console.error("Login error:", err);
			setError("Server error");
		} finally {
			setLoading(false);
		}
	};

	return (
		<>
			<style>{AUTH_CSS}</style>

			<div className="sq-auth-wrap">
				<Container className="d-flex justify-content-center">
					<Card className="sq-auth-card p-4">
						<h2 className="sq-auth-title text-center mb-1">
							<img
								src={logoSideQuest}
								alt="SideQuest"
								style={{ filter: "var(--sq-logo-filter)", height: "60px", width: "auto" }} />
						</h2>
						<p className="text-center text-secondary mb-4">Welcome back to your SideQuest!</p>

						{/* Batch 7E — result of clicking the email link */}
						{verified === "1" && (
							<Alert variant="success">
								Email confirmed! You can now log in.
							</Alert>
						)}
						{verified === "0" && (
							<Alert variant="warning">
								That verification link is invalid or has expired.
							</Alert>
						)}

						{error && (
							<Alert variant="danger" onClose={() => setError("")} dismissible>
								{error}
							</Alert>
						)}

						<Form onSubmit={handleLogin}>
							<Form.Group className="mb-3">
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

							<Form.Group className="mb-4">
								<Form.Label>
									<FiLock className="me-2" /> Password
								</Form.Label>
								<Form.Control
									type="password"
									value={password}
									onChange={(e) => setPassword(e.target.value)}
									placeholder="Enter password"
									required
								/>
							</Form.Group>

							<Button
								type="submit"
								className="sq-auth-submit w-100 py-2"
								disabled={loading}
							>
								{loading
									? <><Spinner size="sm" animation="border" /> Logging in...</>
									: <><FiLogIn className="me-2" /> Login</>
								}
							</Button>
						</Form>

						<div className="text-center mt-4 text-secondary small">
							<button
								type="button"
								className="sq-auth-link btn btn-link p-0"
								onClick={() => setShowReset(true)}
							>
								Forgot your password?
							</button>
						</div>

						<div className="text-center mt-2 text-secondary small">
							Don't have an account?{" "}
							<Link to="/register" className="sq-auth-link">
								Create account
							</Link>
						</div>
					</Card>
				</Container>
			</div>

			<ResetPasswordModal show={showReset} onHide={() => setShowReset(false)} />
		</>
	);
};

export default Login;
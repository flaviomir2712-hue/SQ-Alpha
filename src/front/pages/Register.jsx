import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
	Container,
	Card,
	Form,
	Button,
	Alert,
	Spinner,
} from "react-bootstrap";
import { FiMail, FiLock, FiUserPlus, FiAtSign, FiCheckCircle, FiStar, FiBriefcase, FiUser, FiMapPin, FiCalendar, FiUsers } from "react-icons/fi";
import logoSideQuest from "../assets/img/logoSideQuest.png";
import { ResetPasswordModal } from "../components/ResetPasswordModal";

const AUTH_CSS = `
.sq-auth-wrap {
	min-height: 100vh;
	display: flex;
	align-items: center;
	justify-content: center;
	background: radial-gradient(circle at top, var(--sq-surface) 0%, var(--sq-bg) 70%);
	padding: 2rem 1rem;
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

.sq-auth-card .form-check-input {
	background-color: var(--sq-bg-2);
	border: 1px solid var(--sq-line);
	width: 1.1rem;
	height: 1.1rem;
	margin-top: 0.2rem;
}
.sq-auth-card .form-check-input:checked {
	background-color: var(--sq-indigo-strong);
	border-color: var(--sq-indigo);
}
.sq-auth-card .form-check-input:focus {
	border-color: var(--sq-indigo);
	box-shadow: 0 0 0 0.15rem rgba(var(--sq-indigo-rgb), 0.25);
}
.sq-auth-card .form-check-label {
	cursor: pointer;
	padding-left: 0.4rem;
	line-height: 1.4;
}
.sq-auth-hint {
	color: var(--sq-muted);
	font-size: 0.72rem;
	margin-top: 0.25rem;
}

/* ── Account-type chooser ── */
.sq-acct-chooser { display: flex; gap: 0.5rem; }
.sq-acct-opt {
	position: relative;
	flex: 1;
	display: flex; flex-direction: column; align-items: center; gap: 0.25rem;
	background: var(--sq-bg-2); border: 1px solid var(--sq-line); border-radius: 12px;
	color: var(--sq-text-2); padding: 0.7rem 0.4rem 0.55rem;
	font-size: 0.78rem; font-weight: 600;
	transition: border-color 0.15s ease, color 0.15s ease, transform 0.1s ease;
}
.sq-acct-opt svg { font-size: 1.05rem; }
.sq-acct-opt:hover { border-color: var(--sq-indigo); color: var(--sq-text); }
.sq-acct-opt.active { border-color: var(--sq-indigo); color: var(--sq-text-strong); background: var(--sq-surface); }
.sq-acct-opt.sq-acct-pro.active { border-color: var(--sq-gold); }
.sq-pro-tag {
	position: absolute; top: -8px; right: -6px;
	display: inline-flex; align-items: center; gap: 2px;
	background: linear-gradient(135deg, var(--sq-gold), var(--sq-grad-a)); color: var(--sq-bg-2);
	font-size: 0.6rem; font-weight: 800; letter-spacing: 0.02em;
	padding: 0.05rem 0.35rem; border-radius: 999px;
}
.sq-pro-tag svg { font-size: 0.6rem !important; }
`;

export const Register = () => {
	const navigate = useNavigate();

	const [showReset, setShowReset] = useState(false);
	const [registered, setRegistered] = useState(false);
	const [emailSent, setEmailSent] = useState(false);
	const [email, setEmail] = useState("");
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [acceptedTerms, setAcceptedTerms] = useState(false);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState("");

	// Account type chooser (Pro ⭐ = professional accounts). Person is the
	// default; business / influencer can later subscribe to Pro for priced
	// events etc. (activated after registration).
	const [accountType, setAccountType] = useState("person");
	const [businessName, setBusinessName] = useState("");
	const [homebase, setHomebase] = useState("");
	const [professionalEmail, setProfessionalEmail] = useState("");
	// #6 — mandatory person identity fields.
	const [fullName, setFullName] = useState("");
	const [birthdate, setBirthdate] = useState("");
	const [gender, setGender] = useState("");          // male|female|non-binary|other
	const [genderOther, setGenderOther] = useState(""); // free text when gender==="other"

	const handleAcceptTermsChange = (checked) => {
		setAcceptedTerms(checked);
		if (checked && error && error.toLowerCase().includes("terms")) {
			setError("");
		}
	};

	const handleRegister = async (e) => {
		e.preventDefault();
		setError("");

		if (!acceptedTerms) {
			setError("Please accept the Terms of Service and Privacy Policy to register your account.");
			setTimeout(() => {
				const alertEl = document.querySelector(".sq-auth-card .alert");
				if (alertEl) alertEl.scrollIntoView({ behavior: "smooth", block: "center" });
			}, 50);
			return;
		}

		if ((password || "").length < 6) {
			setError("Password must be at least 6 characters.");
			return;
		}

		if (accountType === "business" && !businessName.trim()) {
			setError("Please enter your business name.");
			return;
		}

		// #6 — name, birthdate and gender are mandatory for a person sign-up.
		const resolvedGender = gender === "other" ? genderOther.trim() : gender;
		if (accountType === "person") {
			if (!fullName.trim()) { setError("Please enter your name."); return; }
			if (!birthdate) { setError("Please enter your date of birth."); return; }
			if (!gender) { setError("Please select your gender."); return; }
			if (gender === "other" && !genderOther.trim()) {
				setError("Please specify your gender."); return;
			}
		}

		setLoading(true);

		try {
			// Build the payload: person stays as the original 3-field body;
			// business / influencer add their extras (the backend ignores the
			// ones that don't apply to the chosen account_type).
			const payload = { email, username, password, account_type: accountType };
			if (accountType === "person") {
				payload.name = fullName.trim();
				payload.birthdate = birthdate;
				payload.gender = resolvedGender;
			}
			if (accountType === "business") {
				payload.business = { name: businessName.trim() };
			}
			if (accountType === "influencer") {
				if (homebase.trim()) payload.homebase = homebase.trim();
				if (professionalEmail.trim()) payload.professional_email = professionalEmail.trim();
			}

			const response = await fetch(
				`${import.meta.env.VITE_BACKEND_URL}/api/register`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(payload),
				}
			);

			const data = await response.json().catch(() => ({}));

			if (!response.ok) {
				setError(data.msg || "Error creating user");
				return;
			}

			setEmailSent(!!data.verification_email_sent);
			setRegistered(true);
		} catch (err) {
			console.error("Register error:", err);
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
								style={{ filter: "var(--sq-logo-filter)", height: "60px", width: "auto" }}
							/>
						</h2>
						<p className="text-center text-secondary mb-4">Your SideQuest waits for you!</p>

						{registered ? (
							<div className="text-center py-3">
								<FiCheckCircle size={44} color="var(--sq-success)" className="mb-3" />
								<h5 className="mb-2">Account created!</h5>
								{emailSent ? (
									<p className="text-secondary mb-3">
										We've sent a confirmation link to{" "}
										<strong className="text-light">{email}</strong>.
										Check your inbox (and spam folder) to verify your
										email — meanwhile you can already log in.
									</p>
								) : (
									<p className="text-secondary mb-3">
										You can now log in with your new account.
									</p>
								)}
								<Button
									className="sq-auth-submit w-100 py-2"
									onClick={() => navigate("/login")}
								>
									Go to login
								</Button>
							</div>
						) : (
						<>
						{error && (
							<Alert variant="danger" onClose={() => setError("")} dismissible>
								{error}
							</Alert>
						)}

						<Form onSubmit={handleRegister}>
							{/* ── Account type chooser ── Person is free; the two
							    professional accounts are marked Pro ⭐ (they can
							    subscribe to Pro after signing up). */}
							<div className="sq-acct-chooser mb-3">
								<button
									type="button"
									className={`sq-acct-opt ${accountType === "person" ? "active" : ""}`}
									onClick={() => setAccountType("person")}
								>
									<FiUser />
									<span>Person</span>
								</button>
								<button
									type="button"
									className={`sq-acct-opt sq-acct-pro ${accountType === "business" ? "active" : ""}`}
									onClick={() => setAccountType("business")}
								>
									<span className="sq-pro-tag"><FiStar /> Pro</span>
									<FiBriefcase />
									<span>Business</span>
								</button>
								<button
									type="button"
									className={`sq-acct-opt sq-acct-pro ${accountType === "influencer" ? "active" : ""}`}
									onClick={() => setAccountType("influencer")}
								>
									<span className="sq-pro-tag"><FiStar /> Pro</span>
									<FiStar />
									<span>Influencer</span>
								</button>
							</div>
							{accountType !== "person" && (
								<div className="sq-auth-hint mb-3">
									<FiStar style={{ verticalAlign: "-1px" }} /> Pro features (like priced
									events) are activated from your profile after you sign up.
								</div>
							)}

							<Form.Group className="mb-3">
								<Form.Label>
									<FiMail className="me-2" /> Email
								</Form.Label>
								<Form.Control
									type="email"
									value={email}
									onChange={(e) => setEmail(e.target.value)}
									placeholder="alex@example.com"
									required
									autoComplete="email"
								/>
							</Form.Group>

							<Form.Group className="mb-3">
								<Form.Label>
									<FiAtSign className="me-2" /> Username
								</Form.Label>
								<Form.Control
									type="text"
									value={username}
									onChange={(e) => setUsername(e.target.value)}
									placeholder="alexchen"
									required
									minLength={3}
									maxLength={30}
									pattern="[A-Za-z0-9._\-]{3,30}"
									autoComplete="username"
								/>
								<div className="sq-auth-hint">
									3-30 characters · letters, digits, . _ -
								</div>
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
									minLength={6}
									autoComplete="new-password"
								/>
							</Form.Group>

							{accountType === "business" && (
								<Form.Group className="mb-4">
									<Form.Label>
										<FiBriefcase className="me-2" /> Business name
									</Form.Label>
									<Form.Control
										type="text"
										value={businessName}
										onChange={(e) => setBusinessName(e.target.value)}
										placeholder="e.g. Café Central"
										required
									/>
								</Form.Group>
							)}

							{accountType === "person" && (
								<>
									<Form.Group className="mb-3">
										<Form.Label>
											<FiUser className="me-2" /> Full name
										</Form.Label>
										<Form.Control
											type="text"
											value={fullName}
											onChange={(e) => setFullName(e.target.value)}
											placeholder="Alex Chen"
											required
										/>
									</Form.Group>

									<Form.Group className="mb-3">
										<Form.Label>
											<FiCalendar className="me-2" /> Date of birth
										</Form.Label>
										<Form.Control
											type="date"
											value={birthdate}
											onChange={(e) => setBirthdate(e.target.value)}
											max={new Date().toISOString().slice(0, 10)}
											required
										/>
									</Form.Group>

									<Form.Group className="mb-4">
										<Form.Label>
											<FiUsers className="me-2" /> Gender
										</Form.Label>
										<div className="d-flex flex-wrap gap-3 mb-2">
											{[
												["male", "Male"],
												["female", "Female"],
												["non-binary", "Non-binary"],
												["other", "Other"],
											].map(([val, label]) => (
												<Form.Check
													key={val}
													type="radio"
													name="gender"
													id={`gender-${val}`}
													label={label}
													value={val}
													checked={gender === val}
													onChange={(e) => setGender(e.target.value)}
												/>
											))}
										</div>
										{gender === "other" && (
											<Form.Control
												type="text"
												value={genderOther}
												onChange={(e) => setGenderOther(e.target.value)}
												placeholder="Please specify"
												required
											/>
										)}
									</Form.Group>
								</>
							)}

							{accountType === "influencer" && (
								<>
									<Form.Group className="mb-3">
										<Form.Label>
											<FiMapPin className="me-2" /> Home base <span className="text-secondary">(optional)</span>
										</Form.Label>
										<Form.Control
											type="text"
											value={homebase}
											onChange={(e) => setHomebase(e.target.value)}
											placeholder="e.g. Luxembourg City"
										/>
									</Form.Group>
									<Form.Group className="mb-4">
										<Form.Label>
											<FiMail className="me-2" /> Professional email <span className="text-secondary">(optional)</span>
										</Form.Label>
										<Form.Control
											type="email"
											value={professionalEmail}
											onChange={(e) => setProfessionalEmail(e.target.value)}
											placeholder="booking@yourname.com"
										/>
									</Form.Group>
								</>
							)}

							<Form.Group className="mb-4">
								<Form.Check
									type="checkbox"
									id="register-accept-terms"
									checked={acceptedTerms}
									onChange={(e) => handleAcceptTermsChange(e.target.checked)}
									label={
										<span className="small text-secondary">
											I have read and accept the{" "}
											<Link to="/terms" target="_blank" rel="noreferrer" className="sq-auth-link">
												Terms of Service
											</Link>{" "}
											and the{" "}
											<Link to="/privacy" target="_blank" rel="noreferrer" className="sq-auth-link">
												Privacy Policy
											</Link>
											.
										</span>
									}
									aria-required="true"
								/>
							</Form.Group>

							<Button
								type="submit"
								className="sq-auth-submit w-100 py-2"
								disabled={loading}
							>
								{loading
									? <><Spinner size="sm" animation="border" /> Creating...</>
									: <><FiUserPlus className="me-2" /> Register</>
								}
							</Button>
						</Form>

						<div className="text-center mt-4 text-secondary small">
							Already have an account?{" "}
							<Link to="/login" className="sq-auth-link">
								Sign in
							</Link>
						</div>

						<div className="text-center mt-2 text-secondary small">
							<button
								type="button"
								className="sq-auth-link btn btn-link p-0"
								onClick={() => setShowReset(true)}
							>
								Forgot your password?
							</button>
						</div>
						</>
						)}
					</Card>
				</Container>
			</div>

			<ResetPasswordModal show={showReset} onHide={() => setShowReset(false)} />
		</>
	);
};

export default Register;

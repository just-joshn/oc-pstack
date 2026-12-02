# Security Rules

Scope: JavaScript and TypeScript projects. Apply controls to the actual trust boundaries, data, runtime, and deployment. Web and API controls apply to web and API functionality, not indiscriminately to libraries or local tools. For web applications and services, use the OWASP Application Security Verification Standard (ASVS) to identify applicable verification requirements.

## Secure design and input handling

- Identify sensitive assets, trust boundaries, abuse cases, and security requirements before significant changes. Reassess them when architecture or exposure changes.
- Validate untrusted input at the receiving trust boundary. Enforce syntactic and business constraints, use allowlists when practical, and reject malformed input. Client-side validation does not replace server-side validation.
- Use parameterized database queries for untrusted values. For identifiers that cannot be parameterized, use a restricted allowlist or redesign the query. Do not concatenate untrusted strings into queries or executable code.
- Prevent cross-site scripting (XSS) with context-appropriate output encoding, safe rendering APIs, and framework escaping. Sanitize untrusted HTML when rendering HTML is necessary. Avoid unsafe sinks and unnecessary bypasses of framework protections.
- Evaluate other applicable attack classes, including command injection, path traversal, server-side request forgery, unsafe file uploads, and resource exhaustion. Use the relevant OWASP guidance and ASVS requirements for the affected features.

Sources: [OWASP ASVS](https://asvs.owasp.org/), [OWASP threat modeling](https://cheatsheetseries.owasp.org/cheatsheets/Threat_Modeling_Cheat_Sheet.html), [OWASP input validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html), [OWASP SQL injection prevention](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html), [OWASP XSS prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html), [Node.js security best practices](https://nodejs.org/learn/getting-started/security-best-practices).

## Secrets and sensitive data

- Never embed real credentials, tokens, private keys, or other secrets in source code, tracked configuration, client bundles, test fixtures, container images, or logs.
- Prefer a managed secret store or a secure, access-restricted runtime injection mechanism. Avoid environment variables for secrets when safer feasible alternatives exist. When environment variables are necessary, restrict their exposure and do not commit files containing secret values.
- Limit access to secrets to authorized workloads and identities. Prefer narrowly scoped, short-lived credentials where supported. Rotate and revoke secrets according to policy and promptly after exposure.
- Protect sensitive data in transit and at rest according to its classification and applicable security requirements. Use established cryptographic implementations rather than inventing cryptographic algorithms or protocols.

Sources: [OWASP secrets management](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html), [OWASP transport layer security](https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html), [OWASP ASVS](https://asvs.owasp.org/).

## Authentication, authorization, and web controls

- Where authentication is required, use established authentication and session mechanisms. Apply multifactor authentication and reauthentication according to the threat model and account sensitivity.
- If the application stores passwords, use an approved adaptive password-hashing algorithm and current parameters from OWASP's password storage guidance. Never store plaintext passwords or use fast general-purpose hashes for password storage.
- Enforce authorization on the trusted server or service for each protected action and resource. Deny access by default, apply least privilege, and test object-level and cross-tenant access where relevant. Client-side checks are not an authorization boundary.
- For cookie-based sessions, apply appropriate `Secure`, `HttpOnly`, and `SameSite` settings; rotate session identifiers when privileges change and invalidate sessions as required.
- For browser requests susceptible to cross-site request forgery (CSRF), use the framework's built-in protection or another documented mitigation appropriate to the authentication mechanism. Do not rely on `SameSite` alone in most deployments. Do not use safe HTTP methods for state-changing operations.
- Use HTTPS for deployed web services. Restrict cross-origin access to the origins and operations required by the application. Cross-origin resource sharing (CORS) does not replace authentication or authorization.
- Protect exposed services against abuse with risk-appropriate request limits, input size limits, timeouts, and login throttling. Return HTTP 429 when rejecting requests for excessive rate where appropriate.

Sources: [OWASP authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [OWASP authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html), [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [OWASP CSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), [OWASP REST security](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html), [Node.js security best practices](https://nodejs.org/learn/getting-started/security-best-practices).

## Error reporting and logging

- Return safe, appropriate errors without exposing stack traces, secret values, database details, or unnecessary internal information to untrusted clients.
- Record useful diagnostic and security events in access-controlled logs. Redact credentials, tokens, and sensitive personal data; prevent log injection and follow retention requirements.

Sources: [OWASP error handling](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html), [OWASP logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).

## Dependency and delivery security

- Use supported runtimes and maintain security updates. For production Node.js applications, use a supported long-term support (LTS) release line.
- Review dependency necessity, package identity, source, versions, and lockfile changes. Commit the applicable project lockfile and use reproducible installations in CI. For npm projects with a lockfile, use `npm ci` in CI rather than updating dependency resolution with `npm install`.
- Run dependency vulnerability checks and applicable secret scanning and security analysis in CI. Evaluate findings by severity, exploitability, and exposure; remediate or document approved exceptions. Do not use disruptive automatic fixes without review.
- Minimize package installation privileges and lifecycle script execution. Restrict or disable scripts when practical; review required exceptions. Use package-manager security controls supported by the installed version.
- Restrict CI credentials and workflow permissions. For GitHub Actions, pin third-party actions to verified full commit hashes where feasible and do not execute untrusted pull request code in privileged contexts.

Sources: [Node.js security best practices](https://nodejs.org/learn/getting-started/security-best-practices), [Node.js release support](https://nodejs.org/en/about/previous-releases), [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/), [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use).

## Security review and response

- Review security-relevant changes against the applicable threat model and requirements. Add regression tests for relevant validation, authorization, and security failures. Use qualified review and configured scanning tools rather than assuming an AI review guarantees security.
- If a vulnerability or suspected compromise is found, assess its impact, notify the responsible maintainer or incident-response owner, and contain the exposure. Do not release known unacceptable security risks without an authorized exception.
- If a secret is exposed, revoke or rotate it promptly. Investigate its use and scope of exposure, remove it from the affected locations, and coordinate any necessary history cleanup. Deleting the latest copy does not revoke the credential.
- Fix the cause, examine related code for equivalent weaknesses, and verify the remediation with appropriate tests and review.

Sources: [OWASP ASVS](https://asvs.owasp.org/), [OWASP threat modeling](https://cheatsheetseries.owasp.org/cheatsheets/Threat_Modeling_Cheat_Sheet.html), [OWASP secrets management](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html), [GitHub removing sensitive data](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository).

## Completion checks

- [ ] Applicable input validation, injection defenses, authorization, and browser controls have been verified.
- [ ] No secrets or unnecessary sensitive information appear in code, artifacts, or logs.
- [ ] Applicable dependency and security checks have run; findings and exceptions are documented.
- [ ] Security tests and reviews required by the project have been completed or their status is reported accurately.

Project-specific settings: threat model, ASVS level where relevant, identity provider, authorization policy, data classification, secret store, incident response procedure, dependency update policy, and applicable legal or compliance obligations.

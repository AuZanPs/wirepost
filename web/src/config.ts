/** Build-time settings. Set them in web/.env (see README). All optional. */
export const config = {
  /** Shown on the Enterprise plan and legal pages when set, e.g. sales@yourcompany.com */
  contactEmail: (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || "",
  /** Public source repository, linked from the footer when set. */
  repoUrl: (import.meta.env.VITE_REPO_URL as string | undefined) || "",
  /** Legal entity that operates this deployment, used in the legal templates. */
  operatorName: (import.meta.env.VITE_OPERATOR_NAME as string | undefined) || "the operator of this Wirepost service",
  /** Example API base URL used in code samples. */
  apiBase: (import.meta.env.VITE_PUBLIC_API_URL as string | undefined) || "http://localhost:8080",
};

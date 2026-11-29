output "repository_url" {
  description = "Docker repository URL (REGION-docker.pkg.dev/PROJECT/REPO)."
  value       = local.repository_url
}

output "workload_identity_provider" {
  description = "Full provider resource name for google-github-actions/auth (vars.GCP_WIF_PROVIDER)."
  value       = google_iam_workload_identity_pool_provider.github.name
}

output "deployer_email" {
  description = "Deployer service account email (vars.GCP_DEPLOYER_SA)."
  value       = google_service_account.deployer.email
}

output "deployer_member" {
  description = "Deployer IAM member string."
  value       = google_service_account.deployer.member
}

output "planner_email" {
  description = "Planner service account email (vars.GCP_PLANNER_SA), if created."
  value       = var.create_planner ? google_service_account.planner[0].email : null
}

output "project_number" {
  description = "Project number."
  value       = data.google_project.this.number
}

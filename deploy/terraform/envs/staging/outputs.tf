output "api_url" {
  description = "Public URL of the API."
  value       = module.wirepost.api_url
}

output "dispatcher_url" {
  description = "Internal URL of the dispatcher."
  value       = module.wirepost.dispatcher_url
}

output "egress_ips" {
  description = "Static IPs webhooks are sent from."
  value       = module.wirepost.egress_ips
}

output "artifact_registry_repository" {
  description = "Docker repository for images."
  value       = module.wirepost.artifact_registry_repository
}

output "workload_identity_provider" {
  description = "GitHub variable GCP_WIF_PROVIDER."
  value       = module.wirepost.workload_identity_provider
}

output "deployer_service_account" {
  description = "GitHub variable GCP_DEPLOYER_SA."
  value       = module.wirepost.deployer_service_account
}

output "planner_service_account" {
  description = "GitHub variable GCP_PLANNER_SA (pull request plans)."
  value       = module.wirepost.planner_service_account
}

output "database_connection_name" {
  description = "Cloud SQL connection name."
  value       = module.wirepost.database_connection_name
}

output "secrets" {
  description = "Secret Manager secret IDs."
  value       = module.wirepost.secrets
}

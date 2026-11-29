output "api_url" {
  description = "Public URL of the API."
  value       = module.api.uri
}

output "public_url" {
  description = "Base URL the API renders in links (custom domain or Cloud Run URL)."
  value       = local.public_url
}

output "dispatcher_url" {
  description = "Internal URL of the dispatcher."
  value       = module.dispatcher.uri
}

output "egress_ips" {
  description = "Static IPs that webhooks are sent from. Publish these to customers."
  value       = module.network.egress_ips
}

output "artifact_registry_repository" {
  description = "Docker repository for images."
  value       = module.cicd.repository_url
}

output "workload_identity_provider" {
  description = "Value for the GCP_WIF_PROVIDER repository variable."
  value       = module.cicd.workload_identity_provider
}

output "deployer_service_account" {
  description = "Value for the GCP_DEPLOYER_SA repository variable."
  value       = module.cicd.deployer_email
}

output "planner_service_account" {
  description = "Value for the GCP_PLANNER_SA repository variable."
  value       = module.cicd.planner_email
}

output "database_connection_name" {
  description = "Cloud SQL connection name (for the Cloud SQL Auth Proxy)."
  value       = module.database.connection_name
}

output "migrate_job" {
  description = "Cloud Run job that applies migrations."
  value       = module.migrate.name
}

output "secrets" {
  description = "Secret Manager secret IDs."
  value = {
    database_url        = module.database.database_url_secret_id
    db_password         = module.database.password_secret_id
    token_secret        = google_secret_manager_secret.token_secret.secret_id
    otel_config         = google_secret_manager_secret.otel_config.secret_id
    dodo_api_key        = google_secret_manager_secret.dodo_api_key.secret_id
    dodo_webhook_secret = google_secret_manager_secret.dodo_webhook_secret.secret_id
  }
}

output "pubsub" {
  description = "Pub/Sub resources."
  value = {
    topic             = module.pubsub.topic_name
    push_subscription = module.pubsub.push_subscription_name
    dead_letter_topic = module.pubsub.dead_letter_topic_name
    dead_letter_sub   = module.pubsub.dead_letter_subscription_name
  }
}

output "dashboard_id" {
  description = "Cloud Monitoring dashboard."
  value       = module.observability.dashboard_id
}

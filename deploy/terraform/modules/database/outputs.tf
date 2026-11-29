output "instance_name" {
  description = "Cloud SQL instance name."
  value       = google_sql_database_instance.this.name
}

output "connection_name" {
  description = "Instance connection name (project:region:instance)."
  value       = google_sql_database_instance.this.connection_name
}

output "private_ip" {
  description = "Private IP of the instance."
  value       = google_sql_database_instance.this.private_ip_address
}

output "database_name" {
  description = "Application database name."
  value       = google_sql_database.app.name
}

output "user_name" {
  description = "Application database user."
  value       = google_sql_user.app.name
}

output "password_secret_id" {
  description = "Secret Manager secret holding the application user's password."
  value       = google_secret_manager_secret.password.secret_id
}

output "database_url_secret_id" {
  description = "Secret Manager secret holding DATABASE_URL."
  value       = google_secret_manager_secret.database_url.secret_id
}

output "database_url_secret_name" {
  description = "Full resource name of the DATABASE_URL secret."
  value       = google_secret_manager_secret.database_url.id
}

output "database_url_secret_version" {
  description = "Resource name of the current DATABASE_URL secret version. Referencing it makes dependents wait for the value to exist."
  value       = google_secret_manager_secret_version.database_url.name
}

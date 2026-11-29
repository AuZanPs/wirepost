output "name" {
  description = "Service name."
  value       = google_cloud_run_v2_service.this.name
}

output "id" {
  description = "Service resource ID."
  value       = google_cloud_run_v2_service.this.id
}

output "uri" {
  description = "Default HTTPS URL of the service."
  value       = google_cloud_run_v2_service.this.uri
}

output "location" {
  description = "Service region."
  value       = google_cloud_run_v2_service.this.location
}

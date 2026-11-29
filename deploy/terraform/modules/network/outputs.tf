output "network_id" {
  description = "VPC network ID."
  value       = google_compute_network.this.id
}

output "network_name" {
  description = "VPC network name."
  value       = google_compute_network.this.name
}

output "subnet_id" {
  description = "Subnet ID used for Cloud Run Direct VPC egress."
  value       = google_compute_subnetwork.run.id
}

output "subnet_name" {
  description = "Subnet name used for Cloud Run Direct VPC egress."
  value       = google_compute_subnetwork.run.name
}

output "egress_ips" {
  description = "Static IPs that outbound webhooks come from."
  value       = google_compute_address.egress[*].address
}

output "private_services_connection" {
  description = "Private services access connection. Depend on it before creating Cloud SQL."
  value       = google_service_networking_connection.private_services.id
}
